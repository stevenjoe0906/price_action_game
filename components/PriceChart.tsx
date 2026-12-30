"use client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import {
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  PriceScaleMode,
  TrackingModeExitMode,
  type TickMarkType,
  type AutoscaleInfo,
  type Time,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type UTCTimestamp,
} from "lightweight-charts";
import { chartPrice, chartTime, chartTimeTick } from "@/lib/chart-display";
import ChartDrawings from "./ChartDrawings";
import type { DrawingHistory } from "@/lib/drawings";
import ChartExecutionMarkers, {
  executionMarkerMetrics,
} from "./ChartExecutionMarkers";
import ChartCrosshair from "./ChartCrosshair";
import { createChartNavigation } from "@/lib/chart-navigation";
import { followsLatest, keepLatestPriceVisible } from "@/lib/chart-price-follow";
import { createOscillatorPanes } from "@/lib/chart-oscillators";
import { calculateEMA, nextEMA } from "@/lib/indicators";
import ChartOrderMenu from "./ChartOrderMenu";
import { captureChartSurface } from "@/lib/chart-screenshot";
import ChartLineControls from "./ChartLineControls";
import type { ChartOrderType } from "@/lib/order-ticket";
import type { Side } from "@/lib/engine";
import { CHART_THEMES, type Theme } from "@/lib/theme";
import type { Candle, Fill } from "@/lib/engine";
import { createLineDrag, type LinePreview } from "@/lib/line-drag";
import {
  draftProtectionLaunchPrice,
  hasChartLineControls,
  isVisibleChartLine,
  orderLineWidth,
  withPositionProtectionPreview,
  type ChartLine,
  type DraftProtectionKind,
} from "@/lib/chart-lines";
export type { ChartLine } from "@/lib/chart-lines";
type Props = {
  candles: Candle[];
  onCaptureReady?: (capture: (() => Promise<Blob>) | null) => void;
  initialDrawings?: DrawingHistory;
  onDrawingsChange?: (history: DrawingHistory) => void;
  revealFactor?: number | null;
  lines: ChartLine[];
  fills: Fill[];
  anchor: number;
  onCancelLine: (id: string) => void;
  onPlaceOrder: () => void;
  onAddProtection: (kind: "sl" | "tp") => void;
  onBeginPositionProtection: (kind: DraftProtectionKind) => (() => void) | null;
  onRevealDraftProtection: (kind: DraftProtectionKind) => (() => void) | null;
  onLine: (id: string, price: number) => void;
  onLinePreview: (id: string, price: number) => void;
  onDragStart: () => void;
  textScale: number;
  theme: Theme;
  canTrade: boolean;
  onPrepareOrder: (side: Side, type: ChartOrderType, price: number) => void;
};
export default function PriceChart({
  candles,
  onCaptureReady,
  initialDrawings,
  onDrawingsChange,
  revealFactor = null,
  lines,
  fills,
  anchor,
  onLine,
  onCancelLine,
  onPlaceOrder,
  onAddProtection,
  onBeginPositionProtection,
  onRevealDraftProtection,
  onLinePreview,
  onDragStart,
  textScale,
  theme,
  canTrade,
  onPrepareOrder,
}: Props) {
  const [context, setContext] = useState<{
    x: number;
    y: number;
    price: number;
  } | null>(null);
  const [showEMA20, setShowEMA20] = useState(true);
  const [showMACD, setShowMACD] = useState(false);
  const [showRSI, setShowRSI] = useState(false);
  const oscillators = useRef<ReturnType<typeof createOscillatorPanes> | null>(
    null,
  );
  const ema = useRef<ISeriesApi<"Line"> | null>(null);
  const emaValue = useRef<number | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const api = useRef<IChartApi | null>(null);
  const navigation = useRef<ReturnType<typeof createChartNavigation> | null>(
    null,
  );
  if (!navigation.current)
    navigation.current = createChartNavigation(() => api.current);
  const [drawingLocked, setDrawingLocked] = useState(false);
  const drawingNavigation = useCallback((locked: boolean) => {
    navigation.current?.lock("drawing", locked);
    setDrawingLocked(locked);
  }, []);
  const [revision, redraw] = useState(0);
  useEffect(() => {
    if (!onCaptureReady) return;
    onCaptureReady(() => {
      const native = container.current;
      const surface = native?.closest<HTMLElement>(".chart-surface");
      if (!api.current || !native || !surface)
        return Promise.reject(new Error("Chart unavailable"));
      return captureChartSurface(api.current, native, surface, () => {
        // React's normal animation-frame redraw may lag behind the chart's
        // synchronous screenshot draw. Commit the same live overlays now.
        flushSync(() => redraw((n) => n + 1));
      });
    });
    return () => onCaptureReady(null);
  }, [onCaptureReady]);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const priceLines = useRef(new Map<string, IPriceLine>());
  const dataRef = useRef(candles);
  dataRef.current = candles;
  const revealRef = useRef(revealFactor);
  revealRef.current = revealFactor;
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const callbacks = useRef({ onLine, onLinePreview, onDragStart });
  callbacks.current = { onLine, onLinePreview, onDragStart };
  const inspectNavigation = useCallback((locked: boolean) => {
    navigation.current?.lock("inspection", locked);
    if (locked) callbacks.current.onDragStart();
  }, []);
  const gestureNavigation = useCallback((active: boolean) => {
    navigation.current?.lock("gesture", active);
    if (active) callbacks.current.onDragStart();
  }, []);
  const scheduleChartRedraw = useRef<() => void>(() => {});
  const gestureViewportChanged = useCallback(
    () => scheduleChartRedraw.current(),
    [],
  );
  const [dragging, setDragging] = useState<LinePreview | null>(null);
  const renderedLines = useMemo(
    () => withPositionProtectionPreview(lines, dragging, CHART_THEMES[theme]),
    [lines, dragging, theme],
  );
  const drag = useRef<ReturnType<typeof createLineDrag> | null>(null);
  const protectionRollback = useRef<(() => void) | null>(null);
  const dragPointer = useRef<number | null>(null);
  const finishLineDrag = useCallback((cancel = false) => {
    const rollback = protectionRollback.current;
    const unplaced = drag.current?.active?.hasPreview === false;
    protectionRollback.current = null;
    dragPointer.current = null;
    try {
      drag.current?.end(cancel);
    } finally {
      if (cancel || unplaced) rollback?.();
    }
  }, []);
  if (!drag.current)
    drag.current = createLineDrag({
      toPrice: (y) => series.current?.coordinateToPrice(y) ?? null,
      start: () => {
        navigation.current?.lock("order", true);
        callbacks.current.onDragStart();
      },
      preview: (line) => {
        // Native price line and axis label update in the same pointer event.
        priceLines.current.get(line.id)?.applyOptions({ price: line.price });
        setDragging(line);
        callbacks.current.onLinePreview(line.id, line.price);
      },
      commit: (line) => callbacks.current.onLine(line.id, line.price),
      finish: () => {
        navigation.current?.lock("order", false);
        setDragging(null);
      },
    });
  useEffect(() => {
    const timeFormatter = (time: unknown) => {
      if (revealFactor) return chartTime(Number(time));
      const index = dataRef.current.findIndex((b) => b.time === Number(time));
      return `Bar ${index - anchorRef.current + 1}`;
    };
    api.current?.applyOptions({
      localization: {
        priceFormatter: (p: number) => chartPrice(p, revealFactor),
        timeFormatter,
      },
      timeScale: {
        tickMarkFormatter: (time: Time, type: TickMarkType) =>
          revealFactor
            ? chartTimeTick(Number(time), type)
            : timeFormatter(time).replace("Bar ", ""),
        tickMarkMaxCharacterLength: 8,
      },
    });
  }, [revealFactor]);
  const count = useRef(0);
  const firstTime = useRef(0);
  useEffect(() => {
    if (!container.current) return;
    const relativeTime = (time: unknown) => {
      if (revealRef.current) return chartTime(Number(time));
      const index = dataRef.current.findIndex((b) => b.time === Number(time));
      return `Bar ${index - anchorRef.current + 1}`;
    };
    const chart = createChart(container.current, {
      autoSize: true,
      // Do not let native inertial scrolling resume after a one-finger drag
      // transitions into a custom two-finger transform.
      kineticScroll: { touch: false, mouse: false },
      trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
      layout: {
        background: { type: ColorType.Solid, color: "#101619" },
        textColor: "#7d8b91",
        fontSize: 14,
        fontFamily: "ui-monospace, SFMono-Regular, monospace",
        attributionLogo: true,
      },
      grid: {
        vertLines: { color: "#1a2226" },
        horzLines: { color: "#1a2226" },
      },
      rightPriceScale: {
        mode: PriceScaleMode.Normal,
        borderColor: "#273136",
        scaleMargins: { top: 0.12, bottom: 0.14 },
      },
      timeScale: {
        borderColor: "#273136",
        rightOffset: 8,
        barSpacing: 7,
        uniformDistribution: true,
        allowBoldLabels: false,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (time: Time, type: TickMarkType) =>
          revealRef.current
            ? chartTimeTick(Number(time), type)
            : relativeTime(time).replace("Bar ", ""),
        tickMarkMaxCharacterLength: 8,
      },
      localization: {
        timeFormatter: relativeTime,
        priceFormatter: (p: number) => chartPrice(p, revealRef.current),
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        // Guides use a shared pointer capture layer so drawing overlays cannot hide them.
        vertLine: { visible: false, labelVisible: false },
        horzLine: { visible: false, labelVisible: false },
      },
    });
    const s = chart.addSeries(CandlestickSeries, {
      upColor: "#72d7b0",
      downColor: "#e98080",
      borderUpColor: "#72d7b0",
      borderDownColor: "#e98080",
      wickUpColor: "#72d7b0",
      wickDownColor: "#e98080",
      priceFormat: { type: "price", precision: 4, minMove: 0.0001 },
      priceLineColor: CHART_THEMES[theme].currentPrice,
      priceLineStyle: LineStyle.Dotted,
      priceLineWidth: 1,
    });
    api.current = chart;
    series.current = s;
    ema.current = chart.addSeries(LineSeries, {
      color: CHART_THEMES[theme].ema,
      lineWidth: 2,
      title: "EMA 20",
      priceLineVisible: true,
      priceLineColor: CHART_THEMES[theme].emaPriceLine,
      priceLineStyle: LineStyle.Dotted,
      priceLineWidth: 1,
      lastValueVisible: true,
      crosshairMarkerVisible: false,
      priceFormat: { type: "price", precision: 4, minMove: 0.0001 },
    });
    oscillators.current = createOscillatorPanes(chart, {
      line: LineSeries,
      histogram: HistogramSeries,
    });
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => redraw((n) => n + 1));
    };
    scheduleChartRedraw.current = update;
    const pan = (event: PointerEvent) => {
      if (event.buttons && !drag.current?.active) update();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(update);
    const observer = new ResizeObserver(update);
    observer.observe(container.current);
    const pricePane = chart.panes()[0]?.getHTMLElement();
    if (pricePane) observer.observe(pricePane);
    const node = container.current;
    const beginPan = (event: PointerEvent) => {
      if (event.button === 0) navigation.current?.beginPan();
    };
    node.addEventListener("pointerdown", beginPan, true);
    node.addEventListener("pointerup", update);
    node.addEventListener("wheel", update);
    node.addEventListener("pointermove", pan);
    return () => {
      cancelAnimationFrame(frame);
      scheduleChartRedraw.current = () => {};
      observer.disconnect();
      node.removeEventListener("pointerup", update);
      node.removeEventListener("wheel", update);
      node.removeEventListener("pointermove", pan);
      node.removeEventListener("pointerdown", beginPan, true);
      priceLines.current.clear();
      oscillators.current?.destroy();
      oscillators.current = null;
      chart.remove();
      api.current = null;
      series.current = null;
      ema.current = null;
      emaValue.current = null;
      count.current = 0;
      firstTime.current = 0;
    };
  }, []);
  useEffect(() => {
    if (!series.current || !api.current || !candles.length) return;
    const changed =
      firstTime.current !== candles[0].time || candles.length < count.current;
    const previousCount=count.current;
    const range=api.current.timeScale().getVisibleLogicalRange();
    const following=followsLatest(range,previousCount);
    if (changed || !count.current || candles.length > count.current + 1) {
      series.current.setData(
        candles.map((b) => ({ ...b, time: b.time as UTCTimestamp })),
      );
      const values = calculateEMA(candles, 20);
      ema.current?.setData(
        values.map((point) => ({ ...point, time: point.time as UTCTimestamp })),
      );
      emaValue.current = values.at(-1)?.value ?? null;
    } else if (candles.length > count.current) {
      const b = candles[candles.length - 1];
      series.current.update({ ...b, time: b.time as UTCTimestamp });
      const value =
        emaValue.current === null
          ? b.close
          : nextEMA(emaValue.current, b.close, 20);
      ema.current?.update({ time: b.time as UTCTimestamp, value });
      emaValue.current = value;
    }
    if (changed || !count.current) {
      api.current.timeScale().setVisibleLogicalRange({
        from: Math.max(0, candles.length - 110),
        to: candles.length + 7,
      });
      api.current.priceScale("right").applyOptions({autoScale:true});
    } else if (candles.length>previousCount && following) {
      // If the user was manually scaling the live chart, a breakout must
      // not leave newly revealed candles outside the visible price pane.
      keepLatestPriceVisible(api.current,series.current,candles.at(-1)!,true);
    }
    oscillators.current?.setCandles(candles);
    count.current = candles.length;
    firstTime.current = candles[0].time;
    redraw((n) => n + 1);
  }, [candles]);
  useEffect(() => {
    oscillators.current?.setEnabled({ macd: showMACD, rsi: showRSI });
    redraw((n) => n + 1);
  }, [showMACD, showRSI]);
  useEffect(() => {
    oscillators.current?.setAppearance(theme, revealFactor);
  }, [theme, revealFactor]);
  useEffect(() => {
    ema.current?.applyOptions({ visible: showEMA20 });
  }, [showEMA20]);
  useEffect(() => {
    const palette = CHART_THEMES[theme];
    api.current?.applyOptions({
      layout: {
        fontSize: Math.round(14 * textScale),
        background: { type: ColorType.Solid, color: palette.background },
        textColor: palette.text,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      rightPriceScale: { borderColor: palette.border },
      timeScale: { borderColor: palette.border },
      crosshair: {
        vertLine: {
          color: palette.crosshair,
          labelBackgroundColor: palette.label,
        },
        horzLine: {
          color: palette.crosshair,
          labelBackgroundColor: palette.label,
        },
      },
    });
    ema.current?.applyOptions({
      color: palette.ema,
      priceLineColor: palette.emaPriceLine,
    });
    series.current?.applyOptions({
      priceLineColor: palette.currentPrice,
      upColor: palette.up,
      downColor: palette.down,
      borderUpColor: palette.up,
      borderDownColor: palette.down,
      wickUpColor: palette.up,
      wickDownColor: palette.down,
    });
    redraw((n) => n + 1);
  }, [textScale, theme]);
  const hasSellExecution = fills.some((fill) => fill.side === "short");
  const hasBuyExecution = fills.some((fill) => fill.side === "long");
  useEffect(() => {
    // Keep execution badges clear of the pane edge in auto-fit mode. Manual
    // price-axis scaling remains under the user's control.
    const markerHeight = executionMarkerMetrics(textScale).height;
    series.current?.applyOptions({
      autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => {
        const info = base();
        if (!info || (!hasSellExecution && !hasBuyExecution)) return info;
        const height = api.current?.paneSize(0).height ?? 0;
        const padding = Math.min(height * 0.12, markerHeight);
        return {
          ...info,
          margins: {
            above: Math.max(
              info.margins?.above ?? 0,
              hasSellExecution ? padding : 0,
            ),
            below: Math.max(
              info.margins?.below ?? 0,
              hasBuyExecution ? padding : 0,
            ),
          },
        };
      },
    });
    redraw((n) => n + 1);
  }, [hasBuyExecution, hasSellExecution, textScale]);
  useEffect(() => {
    const s = series.current;
    if (!s) return;
    const valid = renderedLines.filter(isVisibleChartLine);
    const ids = new Set(valid.map((line) => line.id));
    for (const [id, native] of priceLines.current) {
      if (!ids.has(id)) {
        s.removePriceLine(native);
        priceLines.current.delete(id);
      }
    }
    for (const line of valid) {
      const options = {
        price:
          drag.current?.active?.id === line.id
            ? drag.current.active.price
            : line.price,
        color: line.color,
        lineWidth: orderLineWidth(line, dragging?.id),
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: hasChartLineControls(line) ? "" : line.title,
      };
      const native = priceLines.current.get(line.id);
      if (native) native.applyOptions(options);
      else priceLines.current.set(line.id, s.createPriceLine(options));
    }
    redraw((n) => n + 1);
  }, [renderedLines, dragging?.id]);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (
        !drag.current?.active ||
        !container.current ||
        event.pointerId !== dragPointer.current
      )
        return;
      event.preventDefault();
      drag.current.move(
        event.clientY - container.current.getBoundingClientRect().top,
      );
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId === dragPointer.current) finishLineDrag();
    };
    const cancel = () => finishLineDrag(true);
    const cancelPointer = (event: PointerEvent) => {
      if (event.pointerId === dragPointer.current) cancel();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current?.active) {
        event.preventDefault();
        cancel();
      }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancelPointer);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key);
    };
  }, [finishLineDrag]);
  void revision;
  const beginLineDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    line: ChartLine,
  ) => {
    if (
      event.button !== 0 ||
      !line.draggable ||
      !container.current ||
      drag.current?.active
    )
      return;
    const y = series.current?.priceToCoordinate(line.price);
    if (y == null || !Number.isFinite(y)) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragPointer.current = event.pointerId;
    drag.current?.begin(
      line.id,
      line.price,
      event.clientY - container.current.getBoundingClientRect().top,
      y,
    );
  };
  const adjustLinePrice = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    line: ChartLine,
  ) => {
    if (!line.draggable || !["ArrowUp", "ArrowDown"].includes(event.key))
      return;
    event.preventDefault();
    event.stopPropagation();
    const step =
      Math.max(0.0001, line.price * 0.00001) * (event.shiftKey ? 10 : 1);
    callbacks.current.onDragStart();
    callbacks.current.onLine(
      line.id,
      +(line.price + (event.key === "ArrowUp" ? step : -step)).toFixed(6),
    );
  };
  const draftTarget = (kind: DraftProtectionKind) => {
    if (!canTrade || drag.current?.active) return null;
    const line = lines.find((candidate) => candidate.id === `draft-${kind}`);
    if (!line) return null;
    const existing = draftProtectionLaunchPrice(line);
    const trigger = lines.find((candidate) => candidate.id === "draft-entry");
    const price = existing ?? trigger?.price;
    if (price == null || !Number.isFinite(price) || price <= 0) return null;
    return { ...line, price, unplaced: existing === null };
  };
  const focusDraftProtection = (kind: DraftProtectionKind) => {
    document
      .querySelector<HTMLInputElement>(
        `.order-panel input[aria-label="${kind === "sl" ? "Stop loss" : "Take profit"}"]`,
      )
      ?.focus();
  };
  const beginDraftProtectionDrag = (
    kind: DraftProtectionKind,
    event: ReactPointerEvent<HTMLButtonElement>,
    trigger: ChartLine,
  ) => {
    const line = draftTarget(kind);
    const y = series.current?.priceToCoordinate(trigger.price);
    if (
      !line ||
      y == null ||
      !Number.isFinite(y) ||
      !container.current ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const rollback = onRevealDraftProtection(kind);
    if (!rollback) return;
    protectionRollback.current = rollback;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragPointer.current = event.pointerId;
    // Use the entry/trigger coordinate (not the existing hidden exit) as
    // the grab origin. An unset exit stays unset until an actual move
    // supplies a valid price; a tap cannot create a protection order.
    drag.current?.begin(
      line.id,
      line.price,
      event.clientY - container.current.getBoundingClientRect().top,
      y,
      3,
      line.unplaced,
    );
  };
  const adjustDraftProtection = (
    kind: DraftProtectionKind,
    event: ReactKeyboardEvent<HTMLButtonElement>,
  ) => {
    if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
    const line = draftTarget(kind);
    if (line && onRevealDraftProtection(kind)) adjustLinePrice(event, line);
  };
  const beginPositionProtectionDrag = (
    kind: DraftProtectionKind,
    event: ReactPointerEvent<HTMLButtonElement>,
    avg: ChartLine,
  ) => {
    const y = series.current?.priceToCoordinate(avg.price);
    if (
      !canTrade ||
      drag.current?.active ||
      !avg.addProtection?.includes(kind) ||
      y == null ||
      !Number.isFinite(y) ||
      !container.current ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const rollback = onBeginPositionProtection(kind);
    if (!rollback) return;
    protectionRollback.current = rollback;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragPointer.current = event.pointerId;
    drag.current?.begin(
      `position-${kind}`,
      avg.price,
      event.clientY - container.current.getBoundingClientRect().top,
      y,
      3,
      true,
    );
  };
  const adjustPositionProtection = (
    kind: DraftProtectionKind,
    event: ReactKeyboardEvent<HTMLButtonElement>,
    avg: ChartLine,
  ) => {
    if (
      !canTrade ||
      drag.current?.active ||
      !avg.addProtection?.includes(kind) ||
      !["ArrowUp", "ArrowDown"].includes(event.key)
    )
      return;
    if (onBeginPositionProtection(kind))
      adjustLinePrice(event, {
        ...avg,
        id: `position-${kind}`,
        draggable: true,
      });
  };
  const paneTop = (index: number) => {
    const pane = api.current?.panes()[index]?.getHTMLElement();
    return pane && container.current
      ? pane.getBoundingClientRect().top -
          container.current.getBoundingClientRect().top
      : 0;
  };
  return (
    <div className="chart-workbench">
      <div
        className="chart-surface"
        onContextMenu={(event) => {
          if (
            !canTrade ||
            !series.current ||
            !api.current ||
            !container.current ||
            (event.target instanceof Element &&
              event.target.closest(".drawing-toolbar, .chart-indicators"))
          )
            return;
          const bounds = container.current.getBoundingClientRect();
          const x = event.clientX - bounds.left,
            y = event.clientY - bounds.top;
          if (y < 0 || y > api.current.paneSize().height) return;
          const clicked = series.current.coordinateToPrice(y);
          if (clicked === null || !Number.isFinite(clicked) || clicked <= 0)
            return;
          event.preventDefault();
          finishLineDrag(true);
          onDragStart();
          setContext({ x, y, price: +clicked.toFixed(6) });
        }}
      >
        <div ref={container} className="chart-canvas" />
        <details
          className="chart-indicators"
          style={{
            right: (api.current?.priceScale("right").width() ?? 80) + 12,
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.stopPropagation()}
        >
          <summary>Indicators</summary>
          <label>
            <input
              type="checkbox"
              checked={showEMA20}
              onChange={(event) => setShowEMA20(event.target.checked)}
            />
            EMA 20
          </label>
          <label>
            <input
              type="checkbox"
              checked={showMACD}
              onChange={(event) => setShowMACD(event.target.checked)}
            />
            MACD (12, 26, 9)
          </label>
          <label>
            <input
              type="checkbox"
              checked={showRSI}
              onChange={(event) => setShowRSI(event.target.checked)}
            />
            RSI (14)
          </label>
        </details>
        {(showMACD || showRSI) && (
          <div className="oscillator-labels" aria-hidden="true">
            {showMACD && (
              <span style={{ top: paneTop(1) + 8 }}>MACD (12, 26, 9)</span>
            )}
            {showRSI && (
              <span
                style={{
                  top: paneTop(showMACD ? 2 : 1) + 8,
                }}
              >
                RSI (14)
              </span>
            )}
          </div>
        )}
        <ChartDrawings
          initialHistory={initialDrawings}
          onHistoryChange={onDrawingsChange}
          theme={theme}
          candles={candles}
          chart={api.current}
          series={series.current}
          textScale={textScale}
          revealFactor={revealFactor}
          onInteract={onDragStart}
          contextOpen={canTrade && context !== null}
          onNavigationLock={drawingNavigation}
        />
        <ChartCrosshair
          chart={api.current}
          series={series.current}
          canvas={container.current}
          anchor={anchor}
          candles={candles}
          revealFactor={revealFactor}
          theme={theme}
          textScale={textScale}
          timeAxisTop={
            (showMACD || showRSI) && api.current && container.current
              ? container.current.clientHeight -
                api.current.timeScale().height()
              : undefined
          }
          blocked={drawingLocked || dragging !== null || context !== null}
          hidePriceGuide={dragging !== null}
          onInspectionChange={inspectNavigation}
          onTwoFingerChange={gestureNavigation}
          onTwoFingerViewportChange={gestureViewportChanged}
        />
        <div
          className="chart-watermark"
          style={{ top: (api.current?.paneSize(0).height ?? 0) * 0.44 }}
        >
          PRICE ACTION<span>READ THE MARKET. TRUST YOUR PROCESS.</span>
        </div>
        {renderedLines
          .filter((l) => l.draggable && isVisibleChartLine(l))
          .map((l) => {
            const y = series.current?.priceToCoordinate(
              dragging?.id === l.id ? dragging.price : l.price,
            );
            if (
              y === null ||
              y === undefined ||
              y < 0 ||
              y > (api.current?.paneSize(0).height ?? 0)
            )
              return null;
            return (
              <button
                key={l.id}
                className={`chart-line-target ${dragging?.id === l.id ? "is-dragging" : ""}`}
                style={{ top: y, color: l.color }}
                title={`Drag anywhere on ${l.title}. Escape cancels. Arrow keys fine-tune the price.`}
                aria-label={`Drag ${l.title}`}
                onPointerDown={(event) => beginLineDrag(event, l)}
                onKeyDown={(event) => adjustLinePrice(event, l)}
              >
                {!l.protection && !l.draftProtection && (
                  <span className="chart-line-label">
                    {l.title} <span>↕</span>
                    <strong>
                      {(dragging?.id === l.id
                        ? dragging.price
                        : l.price
                      ).toFixed(4)}
                    </strong>
                  </span>
                )}
              </button>
            );
          })}
        {canTrade &&
          renderedLines
            .filter(
              (line) => hasChartLineControls(line) && isVisibleChartLine(line),
            )
            .map((line) => (
              <ChartLineControls
                key={`controls-${line.id}`}
                line={line}
                preview={dragging}
                keepActiveDraftHandle={protectionRollback.current !== null}
                toCoordinate={(price) =>
                  series.current?.priceToCoordinate(price)
                }
                paneHeight={api.current?.paneSize().height ?? 0}
                axisWidth={api.current?.priceScale("right").width() ?? 80}
                onDragStart={(event) => beginLineDrag(event, line)}
                onPriceKeyDown={(event) => adjustLinePrice(event, line)}
                onConfirm={onPlaceOrder}
                onDraftProtectionDrag={(kind, event) =>
                  beginDraftProtectionDrag(kind, event, line)
                }
                onDraftProtectionClick={focusDraftProtection}
                onDraftProtectionKeyDown={adjustDraftProtection}
                onPositionProtectionDrag={(kind, event) =>
                  beginPositionProtectionDrag(kind, event, line)
                }
                onPositionProtectionKeyDown={(kind, event) =>
                  adjustPositionProtection(kind, event, line)
                }
                onCancel={() => {
                  finishLineDrag(true);
                  onCancelLine(line.id);
                }}
                onAdd={(kind) => {
                  finishLineDrag(true);
                  onAddProtection(kind);
                }}
              />
            ))}
        <ChartExecutionMarkers
          chart={api.current}
          series={series.current}
          candles={candles}
          fills={fills}
          revealFactor={revealFactor}
          textScale={textScale}
          theme={theme}
        />
        {canTrade && context && (
          <ChartOrderMenu
            key={`${context.x}-${context.y}`}
            {...context}
            last={candles.at(-1)!.close}
            onChoose={onPrepareOrder}
            onClose={() => setContext(null)}
          />
        )}
      </div>
    </div>
  );
}
