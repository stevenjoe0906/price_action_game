"use client";
import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, Logical } from "lightweight-charts";
import { chartBar, chartPrice } from "@/lib/chart-display";
import type { Candle } from "@/lib/engine";
import { CHART_THEMES, type Theme } from "@/lib/theme";
import {
  beginChartTouchTransform,
  type TouchPoint,
} from "@/lib/chart-touch-gesture";

type Props = {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  canvas: HTMLDivElement | null;
  anchor: number;
  candles?: Candle[];
  revealFactor?: number | null;
  theme: Theme;
  textScale: number;
  timeAxisTop?: number;
  blocked?: boolean;
  hidePriceGuide?: boolean;
  onInspectionChange?: (active: boolean) => void;
  onTwoFingerChange?: (active: boolean) => void;
  onTwoFingerViewportChange?: () => void;
};

export default function ChartCrosshair({
  chart,
  series,
  canvas,
  anchor,
  candles = [],
  revealFactor = null,
  theme,
  textScale,
  timeAxisTop,
  blocked = false,
  hidePriceGuide = false,
  onInspectionChange,
  onTwoFingerChange,
  onTwoFingerViewportChange,
}: Props) {
  const [pointer, setPointer] = useState<{
    x: number;
    y: number;
    overOrderDragger: boolean;
  } | null>(null);
  const [touchPending, setTouchPending] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const inspectionCallback = useRef(onInspectionChange);
  inspectionCallback.current = onInspectionChange;
  const twoFingerCallback = useRef(onTwoFingerChange);
  twoFingerCallback.current = onTwoFingerChange;
  const viewportCallback = useRef(onTwoFingerViewportChange);
  viewportCallback.current = onTwoFingerViewportChange;
  useEffect(() => {
    const surface = canvas?.parentElement;
    if (!surface || !canvas || !chart) return;
    let mode = false;
    let gesture: {
      id: number;
      x: number;
      y: number;
      moved: boolean;
      multi: boolean;
      current: TouchPoint;
    } | null = null;
    let pinch: {
      ids: [number, number];
      contacts: Map<number, TouchPoint>;
      apply: ReturnType<typeof beginChartTouchTransform>;
    } | null = null;
    let suppressMenuUntil = 0;
    const grab = (id: number) => {
      // A touch can have implicit capture on a native chart canvas. Transfer
      // it to the surface so both contacts continue tracking outside the pane.
      try {
        surface.setPointerCapture?.(id);
      } catch {
        /* pointer already ended */
      }
    };
    const ungrab = (id: number) => {
      if (surface.hasPointerCapture?.(id)) surface.releasePointerCapture(id);
    };
    const releasePinch = () => {
      if (!pinch) return;
      const contacts = pinch.contacts;
      pinch = null;
      suppressMenuUntil = Date.now() + 1000;
      for (const id of contacts.keys()) ungrab(id);
      twoFingerCallback.current?.(false);
    };
    const localPoint = (event: PointerEvent): TouchPoint => {
      const bounds = canvas.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const consume = (event: Event) => {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    const applyPinch = () => {
      if (!pinch?.apply) return;
      const a = pinch.contacts.get(pinch.ids[0]);
      const b = pinch.contacts.get(pinch.ids[1]);
      if (a && b && pinch.apply(a, b)) viewportCallback.current?.();
    };
    const finishContact = (id: number) => {
      if (!pinch?.contacts.has(id)) return;
      // Once either of the original fingers leaves, freeze the viewport until
      // all contacts lift. The remaining finger cannot trigger a pan or tap.
      if (pinch.ids.includes(id)) pinch.apply = null;
      pinch.contacts.delete(id);
      ungrab(id);
      if (!pinch.contacts.size) releasePinch();
    };
    const notify = (active: boolean) => {
      if (inspectionCallback.current) inspectionCallback.current(active);
      else chart.applyOptions({ handleScroll: !active, handleScale: !active });
    };
    const setMode = (active: boolean) => {
      mode = active;
      setInspecting(active);
      notify(active);
    };
    const release = () => {
      const id = gesture?.id;
      gesture = null;
      if (id !== undefined) ungrab(id);
    };
    const reset = () => {
      releasePinch();
      release();
      if (mode) setMode(false);
      setPointer(null);
      setTouchPending(false);
    };
    const position = (event: PointerEvent, clamp = false) => {
      const pane = chart.paneSize();
      let { x, y } = localPoint(event);
      if (clamp) {
        x = Math.max(0, Math.min(pane.width - 1, x));
        y = Math.max(0, Math.min(pane.height - 1, y));
      }
      return x >= 0 && x < pane.width && y >= 0 && y < pane.height
        ? {
            x,
            y,
            overOrderDragger:
              event.target instanceof Element &&
              !!event.target.closest(
                ".chart-line-target, .chart-control-drag, .chart-draft-protection, .chart-position-protection",
              ),
          }
        : null;
    };
    const excluded = (event: PointerEvent) =>
      event.target instanceof Element &&
      !!event.target.closest(
        ".drawing-toolbar, .drawing-text-editor, .chart-indicators, .chart-order-menu",
      );
    const down = (event: PointerEvent) => {
      if (!pinch) suppressMenuUntil = 0;
      if (event.pointerType !== "touch") return;
      if (pinch) {
        pinch.contacts.set(event.pointerId, localPoint(event));
        grab(event.pointerId);
        consume(event);
        return;
      }
      const eligible =
        !blocked &&
        !excluded(event) &&
        event.target instanceof Element &&
        !!event.target.closest(".chart-canvas, .touch-crosshair-target");
      const p = eligible ? position(event) : null;
      if (gesture) {
        const alreadyMulti = gesture.multi;
        gesture.multi = true; // never convert a multi-touch into inspection
        if (
          alreadyMulti ||
          !p ||
          gesture.id === event.pointerId ||
          !series ||
          !twoFingerCallback.current
        )
          return;
        const apply = beginChartTouchTransform(
          chart,
          series,
          gesture.current,
          p,
        );
        if (!apply) return;
        const first = gesture.id;
        pinch = {
          ids: [first, event.pointerId],
          contacts: new Map([
            [first, gesture.current],
            [event.pointerId, p],
          ]),
          apply,
        };
        // Lock native navigation first, then exit single-touch inspection.
        // Transfer rather than release its pointer capture.
        gesture = null;
        twoFingerCallback.current(true);
        if (mode) setMode(false);
        setPointer(null);
        setTouchPending(false);
        grab(first);
        grab(event.pointerId);
        consume(event);
        return;
      }
      if (!p) {
        reset();
        return;
      }
      gesture = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        current: p,
        moved: false,
        multi: false,
      };
      if (mode) {
        event.preventDefault();
        grab(event.pointerId);
        setTouchPending(true);
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        if (pinch?.contacts.has(event.pointerId)) {
          pinch.contacts.set(event.pointerId, localPoint(event));
          if (pinch.ids.includes(event.pointerId)) applyPinch();
          consume(event);
          return;
        }
        if (gesture?.id === event.pointerId) {
          gesture.current = localPoint(event);
          gesture.moved ||=
            Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >
            8;
          if (mode && !gesture.multi && gesture.moved) {
            event.preventDefault();
            setTouchPending(false);
            setPointer(position(event, true));
          }
        }
        if (!mode) setPointer(null);
        return;
      }
      if (pinch) return;
      if (mode) reset();
      setPointer(excluded(event) ? null : position(event));
    };
    const up = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      if (pinch?.contacts.has(event.pointerId)) {
        const previous = pinch.contacts.get(event.pointerId)!;
        const next = localPoint(event);
        if (
          pinch.apply &&
          pinch.ids.includes(event.pointerId) &&
          (next.x !== previous.x || next.y !== previous.y)
        ) {
          pinch.contacts.set(event.pointerId, next);
          applyPinch();
        }
        finishContact(event.pointerId);
        consume(event);
        return;
      }
      if (gesture?.id !== event.pointerId) return;
      const tap =
        !gesture.multi &&
        !gesture.moved &&
        Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) <= 8;
      release();
      setTouchPending(false);
      if (tap) {
        const p = position(event);
        if (!p) return;
        setMode(!mode);
        setPointer(mode ? p : null);
      } else if (mode) setPointer(position(event, true));
    };
    const leave = () => {
      if (!mode) setPointer(null);
    };
    const cancel = (event: PointerEvent) => {
      if (pinch) {
        finishContact(event.pointerId);
        return;
      }
      if (!gesture || gesture.id === event.pointerId) reset();
    };
    const lost = (event: PointerEvent) => {
      if (pinch) {
        // Transferring implicit capture from a canvas also emits lostcapture;
        // it does not mean the surface lost its new capture.
        if (
          event.target === surface &&
          !surface.hasPointerCapture?.(event.pointerId)
        )
          finishContact(event.pointerId);
        return;
      }
      if (gesture?.id === event.pointerId) reset();
    };
    const nativeTouch = (event: TouchEvent) => {
      if (pinch && event.cancelable) event.preventDefault();
    };
    const contextMenu = (event: MouseEvent) => {
      if (pinch || suppressMenuUntil > Date.now()) consume(event);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") reset();
    };
    setPointer(null);
    setInspecting(false);
    surface.addEventListener("pointerdown", down, true);
    surface.addEventListener("touchstart", nativeTouch, {
      capture: true,
      passive: false,
    });
    surface.addEventListener("touchmove", nativeTouch, {
      capture: true,
      passive: false,
    });
    surface.addEventListener("contextmenu", contextMenu, true);
    surface.addEventListener("pointermove", move, {
      capture: true,
      passive: false,
    });
    surface.addEventListener("pointerup", up, true);
    surface.addEventListener("pointerleave", leave);
    surface.addEventListener("pointercancel", cancel);
    surface.addEventListener("lostpointercapture", lost);
    window.addEventListener("blur", reset);
    window.addEventListener("keydown", key);
    return () => {
      releasePinch();
      release();
      if (mode) notify(false);
      surface.removeEventListener("pointerdown", down, true);
      surface.removeEventListener("touchstart", nativeTouch, true);
      surface.removeEventListener("touchmove", nativeTouch, true);
      surface.removeEventListener("contextmenu", contextMenu, true);
      surface.removeEventListener("pointermove", move, true);
      surface.removeEventListener("pointerup", up, true);
      surface.removeEventListener("pointerleave", leave);
      surface.removeEventListener("pointercancel", cancel);
      surface.removeEventListener("lostpointercapture", lost);
      window.removeEventListener("blur", reset);
      window.removeEventListener("keydown", key);
    };
  }, [canvas, chart, series, blocked]);
  if (!pointer || !chart || !series) return null;
  const pane = chart.paneSize();
  if (pointer.x >= pane.width || pointer.y >= pane.height) return null;
  const logical = chart.timeScale().coordinateToLogical(pointer.x);
  const price = series.coordinateToPrice(pointer.y);
  if (logical === null || price === null || !Number.isFinite(price))
    return null;
  const barIndex = Math.round(logical);
  const barX = chart.timeScale().logicalToCoordinate(barIndex as Logical);
  if (barX === null) return null;
  const x = Math.max(0, Math.min(pane.width - 1, barX));
  const palette = CHART_THEMES[theme];
  const fontSize = Math.round(14 * textScale);
  const showPriceGuide = !hidePriceGuide && !pointer.overOrderDragger;
  return (
    <>
      {inspecting && (
        <div
          className="touch-crosshair-target"
          style={{ width: pane.width, height: pane.height }}
          aria-label="Crosshair inspection: drag to inspect, tap to resume chart panning"
        />
      )}
      {!touchPending && (
        <div className="chart-crosshair" aria-hidden="true">
          <svg width={pane.width} height={timeAxisTop ?? pane.height}>
            <path
              d={`${showPriceGuide ? `M0 ${pointer.y}H${pane.width} ` : ""}M${x} 0V${timeAxisTop ?? pane.height}`}
              fill="none"
              stroke={palette.crosshair}
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          </svg>
          {showPriceGuide && (
            <span
              className="crosshair-price"
              style={{
                left: pane.width,
                top: Math.max(
                  fontSize,
                  Math.min(pane.height - fontSize, pointer.y),
                ),
                background: palette.label,
                color: palette.labelText,
                fontSize,
              }}
            >
              {chartPrice(price, revealFactor)}
            </span>
          )}
          <span
            className="crosshair-bar"
            style={{
              left: x,
              top: timeAxisTop ?? pane.height,
              maxWidth: pane.width,
              background: palette.label,
              color: palette.labelText,
              fontSize,
              transform:
                x < 60 * textScale
                  ? "none"
                  : x > pane.width - 60 * textScale
                    ? "translateX(-100%)"
                    : "translateX(-50%)",
            }}
          >
            {chartBar(barIndex, anchor, candles, revealFactor !== null)}
          </span>
        </div>
      )}
    </>
  );
}
