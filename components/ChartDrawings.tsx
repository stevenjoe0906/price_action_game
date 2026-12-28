"use client";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { IChartApi, ISeriesApi, Logical } from "lightweight-charts";
import {
  drawingHistory,
  emptyDrawings,
  measure,
  fibonacciLevels,
  fibonacciExtensionLevels,
  gannBoxLevels,
  GANN_BOX_HANDLES,
  drawingHandlePoint,
  resizeDrawingHandle,
  moveDrawing,
  rayEnd,
  type Drawing,
  type DrawingHistory,
  type DrawingColor,
  type DrawingKind,
  type DrawingHandle,
  type DrawingPoint,
} from "@/lib/drawings";

import {
  snapDrawingPoint,
  TOUCH_MAGNET_RADIUS,
  WEAK_MAGNET_RADIUS,
  type MagnetMode,
} from "@/lib/drawing-magnet";
import FloatingDrawingToolbar from "./FloatingDrawingToolbar";
import ChartTextAnnotation from "./ChartTextAnnotation";
import DrawingMagnetMenu from "./DrawingMagnetMenu";
import { chartPrice } from "@/lib/chart-display";
import { magnifierEditPoint } from "@/lib/drawing-magnifier";
import type { Theme } from "@/lib/theme";
import DrawingMagnifier from "./DrawingMagnifier";

type Props = {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  textScale: number;
  theme?: Theme;
  candles?: readonly {
    open: number;
    high: number;
    low: number;
    close: number;
  }[];
  revealFactor?: number | null;
  onInteract: () => void;
  contextOpen?: boolean;
  onNavigationLock?: (locked: boolean) => void;
  initialHistory?: DrawingHistory;
  onHistoryChange?: (history: DrawingHistory) => void;
};
type Tool = "cursor" | DrawingKind;
const TOUCH_SWIPE_DISTANCE = 8;
const TOUCH_MENU_GUARD_MS = 1000;
const TEXT_DOUBLE_TAP_MS = 500;
const isAxisLine = (kind: Tool | undefined): kind is "trend" | "ray" =>
  kind === "trend" || kind === "ray";
const singleAnchor = (kind: Tool) =>
  ["horizontal", "vertical", "text", "arrow-up", "arrow-down"].includes(kind);
const defaultDrawingColor = (kind: DrawingKind): DrawingColor => {
  switch (kind) {
    case "text":
      return "black";
    case "arrow-up":
      return "green";
    case "arrow-down":
      return "red";
    case "highlight-rectangle":
      return "amber";
    default:
      return "blue";
  }
};

function placementPreview(drawing: Drawing, p: DrawingPoint): Drawing {
  if (singleAnchor(drawing.kind)) return { ...drawing, from: p, to: p };
  if (drawing.kind === "fib-extension" && drawing.third)
    return { ...drawing, third: p };
  return { ...drawing, to: p };
}
type PointerPosition = Pick<
  ReactPointerEvent<SVGElement>,
  "clientX" | "clientY" | "ctrlKey" | "metaKey" | "shiftKey"
> & { pointerType?: string };
type Edit = {
  original: Drawing;
  start: DrawingPoint;
  handle: "move" | DrawingHandle;
  preview: Drawing;
};
const tools: { id: Tool; name: string; path: string }[] = [
  { id: "cursor", name: "Cursor / select", path: "m5 3 13 10-7 1-3 7Z" },
  {
    id: "trend",
    name: "Trendline",
    path: "M4 19 20 5M4 17v4m-2-2h4M20 3v4m-2-2h4",
  },
  { id: "ray", name: "Ray", path: "M4 18 20 6m-5 0h5v5M4 16v4m-2-2h4" },
  { id: "horizontal", name: "Horizontal line", path: "M2 12h20M6 10v4" },
  { id: "vertical", name: "Vertical line", path: "M12 2v20M10 6h4" },
  { id: "rectangle", name: "Rectangle", path: "M4 5h16v14H4Z" },
  {
    id: "highlight-rectangle",
    name: "Filled rectangle",
    path: "M4 5h16v14H4Z",
  },
  {
    id: "fib",
    name: "Fibonacci retracement",
    path: "M3 4h18M3 8h18M3 12h18M3 17h18M3 21h18M5 21 19 4",
  },
  {
    id: "fib-extension",
    name: "Trend-Based Fib Extension",
    path: "M3 19 9 10 14 15 21 4M14 4h8M14 15h8",
  },
  {
    id: "gann-box",
    name: "Gann Box",
    path: "M4 4h16M4 8h16M4 12h16M4 16h16M4 20h16M4 4v16M20 4v16",
  },
  { id: "text", name: "Text", path: "M4 5h16M12 5v16M8 21h8M4 5v3m16-3v3" },
  { id: "arrow-up", name: "Arrow Up", path: "m12 3-9 10h6v8h6v-8h6Z" },
  { id: "arrow-down", name: "Arrow Down", path: "m12 21-9-10h6V3h6v8h6Z" },
  {
    id: "measure",
    name: "Price range / percentage ruler",
    path: "M6 3v18m-3-3 3 3 3-3M3 6l3-3 3 3m4 0h8M13 18h8M17 6v12m-2-9h4m-4 3h4m-4 3h4",
  },
];
function Glyph({ path, filled = false }: { path: string; filled?: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d={path}
        fill={filled ? "currentColor" : "none"}
        stroke={filled ? "none" : undefined}
      />
    </svg>
  );
}
export default function ChartDrawings({
  chart,
  series,
  textScale,
  theme = "dark",
  candles = [],
  revealFactor = null,
  onInteract,
  contextOpen = false,
  onNavigationLock,
  initialHistory = emptyDrawings,
  onHistoryChange,
}: Props) {
  const [history, dispatch] = useReducer(drawingHistory, initialHistory);
  // Capture completed annotations and undo/redo history before the next paint.
  // Uncommitted placement and text-entry drafts are intentionally excluded.
  useLayoutEffect(() => onHistoryChange?.(history), [history, onHistoryChange]);
  const [tool, setTool] = useState<Tool>("cursor");
  const [selected, setSelected] = useState<string | null>(null);
  const [horizontalLock, setHorizontalLock] = useState(false);
  const horizontalLockRef = useRef(false);
  const [magnet, setMagnet] = useState<MagnetMode>("off");
  const currentMagnet = useRef<MagnetMode>("off");
  const magnetChosen = useRef(false);
  const changeMagnet = (value: MagnetMode) => {
    magnetChosen.current = true;
    currentMagnet.current = value;
    setMagnet(value);
    setSnapTarget(null);
  };
  const prepareTouchMagnet = (event: PointerPosition) => {
    // Opt into forgiving touch snapping until the user explicitly picks a mode.
    if (event.pointerType === "touch" && !magnetChosen.current)
      changeMagnet("weak");
  };
  const [snapTarget, setSnapTarget] = useState<DrawingPoint | null>(null);
  const [hidden, setHidden] = useState(false);
  const [toolColors, setToolColors] = useState<
    Partial<Record<DrawingKind, DrawingColor>>
  >({});
  const colorFor = (kind: DrawingKind) =>
    toolColors[kind] ?? defaultDrawingColor(kind);
  const rememberColor = (kind: DrawingKind, value: DrawingColor) =>
    setToolColors((current) => ({ ...current, [kind]: value }));
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [textEditor, setTextEditor] = useState<{
    drawing: Drawing;
    isNew: boolean;
    value: string;
  } | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [dragging, setDragging] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const down = useRef<{
    x: number;
    y: number;
    pointer: number;
    touch: boolean;
    placement?: "first" | "next";
    textTap?: { startedAt: number; moved: boolean };
  } | null>(null);
  const lastTextTap = useRef<{
    id: string;
    x: number;
    y: number;
    time: number;
    pointerType: string;
  } | null>(null);
  const touchMenuUntil = useRef(0);
  const [magnifier, setMagnifier] = useState<{
    finger: { x: number; y: number };
    point: DrawingPoint;
  } | null>(null);
  const showMagnifier = (event: PointerPosition, target: DrawingPoint) => {
    if (!down.current?.touch || !svg.current) return;
    const bounds = svg.current.getBoundingClientRect();
    setMagnifier({
      finger: { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
      point: target,
    });
  };
  const nextId = useRef(0);
  if (!nextId.current) {
    let highest = 0;
    for (const list of [
      ...initialHistory.past,
      initialHistory.present,
      ...initialHistory.future,
    ]) {
      for (const drawing of list) {
        const number = Number(drawing.id.match(/^drawing-(\d+)$/)?.[1]);
        if (Number.isSafeInteger(number)) highest = Math.max(highest, number);
      }
    }
    nextId.current = highest + 1;
  }
  const lastPointer = useRef<PointerPosition | null>(null);
  const refreshShift = useRef<(event: KeyboardEvent) => void>(() => {});
  const live = useRef({ tool, selected, draft, edit, history });
  live.current = { tool, selected, draft, edit, history };
  const callbacks = useRef(onInteract);
  callbacks.current = onInteract;
  const rememberPointer = (event: PointerPosition) => {
    lastPointer.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      pointerType: event.pointerType,
    };
  };
  const size = chart?.paneSize() ?? { width: 0, height: 0 };
  const point = (event: PointerPosition, snap = true): DrawingPoint | null => {
    if (!svg.current || !chart || !series) return null;
    const bounds = svg.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(size.width, event.clientX - bounds.left));
    const y = Math.max(0, Math.min(size.height, event.clientY - bounds.top));
    const logical = chart.timeScale().coordinateToLogical(x),
      price = series.coordinateToPrice(y);
    if (
      logical === null ||
      price === null ||
      !Number.isFinite(price) ||
      price <= 0
    )
      return null;
    const raw = { logical, price };
    if (!snap) return raw;
    return draft && isAxisLine(draft.kind)
      ? linePoint(draft.kind, draft.from, raw, event)
      : snapped(raw, event);
  };
  const snapped = (raw: DrawingPoint, event: PointerPosition) => {
    const configured = currentMagnet.current;
    const mode =
      event.ctrlKey || event.metaKey
        ? configured === "off"
          ? "strong"
          : "off"
        : configured;
    const result = snapDrawingPoint(
      raw,
      mode,
      mode === "off" ? [] : candles,
      screen,
      size,
      down.current?.touch || event.pointerType === "touch"
        ? TOUCH_MAGNET_RADIUS
        : WEAK_MAGNET_RADIUS,
    );
    setSnapTarget(result === raw ? null : result);
    return result;
  };
  const screen = (p: DrawingPoint) => {
    const x = chart?.timeScale().logicalToCoordinate(p.logical as Logical),
      y = series?.priceToCoordinate(p.price);
    return x == null || y == null ? null : { x, y };
  };
  const linePoint = (
    kind: "trend" | "ray",
    anchor: DrawingPoint,
    raw: DrawingPoint,
    event: PointerPosition,
  ) => {
    const target = snapped(raw, event);
    const horizontal =
      horizontalLockRef.current || (kind === "ray" && event.shiftKey);
    if (!horizontal && !event.shiftKey) return target;
    let constrained: DrawingPoint;
    if (horizontal) {
      // The toolbar lock and Shift on a ray always fix the price, even for
      // near-vertical finger movement. The direction of the ray stays free.
      constrained = { ...target, price: anchor.price };
    } else {
      const a = screen(anchor),
        b = screen(raw);
      if (!a || !b) return target;
      // Preserve the existing closest-axis Shift behavior for trendlines.
      constrained =
        Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
          ? { ...target, price: anchor.price }
          : { ...target, logical: anchor.logical };
    }
    // Axis locking takes precedence over OHLC attraction; keep the ring truthful.
    if (
      constrained.logical !== target.logical ||
      constrained.price !== target.price
    )
      setSnapTarget(null);
    return constrained;
  };
  const cancel = () => {
    lastTextTap.current = null;
    lastPointer.current = null;
    releasePointer();
    setSnapTarget(null);
    setDragging(false);
    setDraft(null);
    setTextEditor(null);
    setEdit(null);
    down.current = null;
    setTool("cursor");
  };
  const releasePointer = () => {
    const pointer = down.current?.pointer;
    if (down.current?.touch)
      touchMenuUntil.current = Date.now() + TOUCH_MENU_GUARD_MS;
    down.current = null;
    setMagnifier(null);
    if (pointer !== undefined && svg.current?.hasPointerCapture?.(pointer))
      svg.current.releasePointerCapture(pointer);
  };
  useEffect(() => {
    const surface = svg.current?.parentElement;
    if (!surface || (tool === "cursor" && !selected && !edit)) return;
    // Set on the HTML ancestor before a touch starts, not only on SVG shapes.
    const previous = surface.style.touchAction;
    surface.style.touchAction = "none";
    return () => {
      surface.style.touchAction = previous;
    };
  }, [tool, selected, !!edit]);
  useEffect(() => {
    const surface = svg.current?.parentElement;
    if (!surface) return;
    const resetGuard = (event: PointerEvent) => {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest('.drawing-shape[data-kind="text"]')
      )
        lastTextTap.current = null;
      // A fresh gesture (e.g. a deliberate long press on empty chart space)
      // must not inherit suppression from the previous drawing gesture.
      if (!down.current) touchMenuUntil.current = 0;
    };
    const drawingTarget = (event: Event) =>
      event.target instanceof Element &&
      !!event.target.closest(".drawing-overlay") &&
      (live.current.tool !== "cursor" ||
        !!event.target.closest(".drawing-shape, .drawing-handle"));
    const suppressContext = (event: MouseEvent) => {
      if (
        down.current?.touch ||
        touchMenuUntil.current > Date.now() ||
        ((event as PointerEvent).pointerType === "touch" &&
          drawingTarget(event))
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // iOS can synthesize a contextmenu without pointerType, or after capture is
    // lost. Prevent its native touch callout and the app's trading context menu.
    const suppressTouchCallout = (event: TouchEvent) => {
      if (event.cancelable && drawingTarget(event)) event.preventDefault();
    };
    surface.addEventListener("pointerdown", resetGuard, true);
    surface.addEventListener("contextmenu", suppressContext, true);
    surface.addEventListener("touchstart", suppressTouchCallout, {
      capture: true,
      passive: false,
    });
    return () => {
      surface.removeEventListener("pointerdown", resetGuard, true);
      surface.removeEventListener("contextmenu", suppressContext, true);
      surface.removeEventListener("touchstart", suppressTouchCallout, true);
    };
  }, []);
  useEffect(() => {
    if (!dragging) return;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousSelect = body.style.userSelect;
    body.style.overflow = "hidden";
    body.style.userSelect = "none";
    const preventScroll = (event: TouchEvent) => event.preventDefault();
    window.addEventListener("touchmove", preventScroll, { passive: false });
    return () => {
      body.style.overflow = previousOverflow;
      body.style.userSelect = previousSelect;
      window.removeEventListener("touchmove", preventScroll);
    };
  }, [dragging]);
  useEffect(() => {
    if (contextOpen) {
      cancel();
      setSelected(null);
    }
  }, [contextOpen]);
  const choose = (value: Tool) => {
    cancel();
    setTool(value);
    setHidden(false);
    if (value !== "cursor") {
      setSelected(null);
      onInteract();
    }
  };
  useEffect(() => {
    const locked = tool !== "cursor" || !!edit || !!textEditor;
    if (onNavigationLock) {
      onNavigationLock(locked);
      return () => onNavigationLock(false);
    }
    chart?.applyOptions({ handleScroll: !locked, handleScale: !locked });
  }, [chart, tool, !!edit, !!textEditor, onNavigationLock]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        document.querySelector('[role="dialog"]') ||
        (event.target instanceof HTMLElement &&
          (["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName) ||
            event.target.isContentEditable))
      )
        return;
      const current = live.current;
      if (event.key === "Shift") refreshShift.current(event);
      if (
        event.key === "Escape" &&
        (current.tool !== "cursor" ||
          current.draft ||
          current.edit ||
          current.selected)
      ) {
        event.preventDefault();
        cancel();
        setSelected(null);
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        current.selected
      ) {
        event.preventDefault();
        dispatch({ type: "remove", id: current.selected });
        setSelected(null);
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "z"
      ) {
        event.preventDefault();
        cancel();
        setSelected(null);
        dispatch({ type: event.shiftKey ? "redo" : "undo" });
      }
    };
    const blur = () => {
      if (live.current.edit || live.current.draft) cancel();
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.key === "Shift") refreshShift.current(event);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
    };
  }, []);
  useEffect(() => {
    const surface = svg.current?.parentElement;
    const deselect = (event: PointerEvent) => {
      if (
        live.current.tool === "cursor" &&
        event.target instanceof Element &&
        event.target.closest(".chart-canvas")
      )
        setSelected(null);
    };
    surface?.addEventListener("pointerdown", deselect);
    return () => surface?.removeEventListener("pointerdown", deselect);
  }, []);
  const finish = (drawing: Drawing) => {
    lastPointer.current = null;
    releasePointer();
    setSnapTarget(null);
    setDragging(false);
    dispatch({ type: "add", drawing });
    setDraft(null);
    setTool("cursor");
    setSelected(drawing.id);
    down.current = null;
  };
  const start = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || tool === "cursor" || down.current) return;
    rememberPointer(event);
    prepareTouchMagnet(event);
    const p = point(event);
    if (!p) return;
    event.preventDefault();
    event.stopPropagation();
    callbacks.current();
    if (event.pointerType === "touch") {
      const drawing: Drawing = draft
        ? placementPreview(draft, p)
        : {
            id: `drawing-${nextId.current++}`,
            kind: tool,
            from: p,
            to: p,
            color: colorFor(tool),
          };
      down.current = {
        x: event.clientX,
        y: event.clientY,
        pointer: event.pointerId,
        touch: true,
        placement: draft ? "next" : "first",
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
      setDraft(drawing);
      showMagnifier(event, p);
      return;
    }
    if (draft) {
      if (draft.kind === "fib-extension") {
        if (draft.third) finish({ ...draft, third: p });
        else setDraft({ ...draft, to: p, third: p });
        return;
      }
      finish({ ...draft, to: p });
      return;
    }
    const drawing: Drawing = {
      id: `drawing-${nextId.current++}`,
      kind: tool,
      from: p,
      to: p,
      color: colorFor(tool),
    };
    if (tool === "text") {
      setTextEditor({ drawing, isNew: true, value: "" });
      setTool("cursor");
      setSnapTarget(null);
      return;
    }
    if (["horizontal", "vertical", "arrow-up", "arrow-down"].includes(tool)) {
      finish(drawing);
      return;
    }
    down.current = {
      x: event.clientX,
      y: event.clientY,
      pointer: event.pointerId,
      touch: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    setDraft(drawing);
    showMagnifier(event, p);
  };
  const editAt = (
    current: Edit,
    p: DrawingPoint,
    event: PointerPosition,
  ): Drawing => {
    const handle = current.handle === "move" ? "from" : current.handle;
    const original = drawingHandlePoint(current.original, handle);
    if (!original) return current.original;
    const raw = {
      logical: original.logical + (p.logical - current.start.logical),
      price: original.price + (p.price - current.start.price),
    };
    const target =
      isAxisLine(current.original.kind) && current.handle !== "move"
        ? linePoint(
            current.original.kind,
            current.original[handle === "from" ? "to" : "from"],
            raw,
            event,
          )
        : snapped(raw, event);
    if (current.handle === "move")
      return moveDrawing(current.original, original, target);
    if (["text", "arrow-up", "arrow-down"].includes(current.original.kind))
      return { ...current.original, from: target, to: target };
    return resizeDrawingHandle(current.original, handle, target);
  };
  const validAnchors = (drawing: Drawing) =>
    drawing.from.price > 0 &&
    drawing.to.price > 0 &&
    (!drawing.third || drawing.third.price > 0);
  const updatePreview = (event: PointerPosition) => {
    const p = point(event, !edit);
    if (!p) return;
    if (edit) {
      const moved = editAt(edit, p, event);
      if (validAnchors(moved)) {
        setEdit({ ...edit, preview: moved });
        showMagnifier(
          event,
          magnifierEditPoint(edit.original, moved, edit.handle, edit.start, p),
        );
      }
    } else if (draft) {
      setDraft(placementPreview(draft, p));
      showMagnifier(event, p);
    }
  };
  const axisPreviewActive = () =>
    isAxisLine(draft?.kind) ||
    (!!edit && isAxisLine(edit.original.kind) && edit.handle !== "move");
  const toggleHorizontalLock = () => {
    const next = !horizontalLockRef.current;
    horizontalLockRef.current = next;
    setHorizontalLock(next);
    if (lastPointer.current && axisPreviewActive())
      updatePreview(lastPointer.current);
  };
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (tool === "cursor" && !edit) return;
    if (event.pointerType === "touch" && !down.current) return;
    if (down.current && event.pointerId !== down.current.pointer) return;
    if (down.current) {
      event.preventDefault();
      const gesture = down.current;
      if (
        gesture.textTap &&
        Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >=
          (gesture.touch ? TOUCH_SWIPE_DISTANCE : 4)
      )
        gesture.textTap.moved = true;
    }
    rememberPointer(event);
    updatePreview(event);
  };
  refreshShift.current = (event) => {
    if (!lastPointer.current || document.querySelector('[role="dialog"]'))
      return;
    if (
      event.target instanceof HTMLElement &&
      (["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName) ||
        event.target.isContentEditable)
    )
      return;
    if (!axisPreviewActive()) return;
    const next = {
      ...lastPointer.current,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.type === "keydown",
    };
    lastPointer.current = next;
    updatePreview(next);
  };
  const up = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!down.current || event.pointerId !== down.current.pointer) return;
    const gesture = down.current;
    const distance = Math.hypot(
      event.clientX - gesture.x,
      event.clientY - gesture.y,
    );
    const moved =
      distance >= (gesture.touch && gesture.textTap ? TOUCH_SWIPE_DISTANCE : 4);
    releasePointer();
    down.current = null;
    setDragging(false);
    if (edit) {
      const p = point(event, false);
      const result = p ? editAt(edit, p, event) : edit.preview;
      if (moved && validAnchors(result))
        dispatch({ type: "update", drawing: result });
      // Pointer capture sends pointerup/click to the overlay SVG instead of the
      // annotation. Detect two completed stationary taps on the same text
      // object rather than relying on a native dblclick on its SVG group.
      const tap = gesture.textTap;
      const previous = lastTextTap.current;
      lastTextTap.current = null;
      if (
        tap &&
        !tap.moved &&
        !moved &&
        event.timeStamp - tap.startedAt <= TEXT_DOUBLE_TAP_MS
      ) {
        if (
          previous?.id === edit.original.id &&
          previous.pointerType === event.pointerType &&
          event.timeStamp - previous.time <= TEXT_DOUBLE_TAP_MS &&
          Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <=
            (gesture.touch ? 24 : 12)
        ) {
          openText(edit.original);
          return;
        }
        lastTextTap.current = {
          id: edit.original.id,
          x: event.clientX,
          y: event.clientY,
          time: event.timeStamp,
          pointerType: event.pointerType,
        };
      }
      setEdit(null);
      lastPointer.current = null;
      setSnapTarget(null);
    } else if (draft && gesture.touch && gesture.placement) {
      // Touch: a swipe confirms the visible two-anchor segment on release;
      // a tap confirms just one anchor. The next held tap can be refined.
      const p = point(event);
      if (!p) {
        cancel();
        return;
      }
      const result = placementPreview(draft, p);
      setSnapTarget(null);
      lastPointer.current = null;
      if (draft.kind === "text") {
        setDraft(null);
        setTextEditor({ drawing: result, isNew: true, value: "" });
        setTool("cursor");
      } else if (singleAnchor(draft.kind)) {
        finish(result);
      } else if (
        gesture.placement === "first" &&
        (distance < TOUCH_SWIPE_DISTANCE ||
          (result.from.logical === result.to.logical &&
            result.from.price === result.to.price))
      ) {
        setDraft({ ...draft, from: p, to: p });
      } else if (draft.kind === "fib-extension" && !draft.third) {
        // A swipe or the second tap commits A–B; C is still required.
        setDraft({ ...result, third: p });
      } else {
        finish(result);
      }
    } else if (draft) updatePreview(event);
    // Mouse/pen creation remains click-based; release never commits an anchor.
  };
  const beginEdit = (
    event: ReactPointerEvent<SVGElement>,
    drawing: Drawing,
    handle: Edit["handle"],
  ) => {
    if (tool !== "cursor" || textEditor || event.button !== 0 || down.current)
      return;
    rememberPointer(event);
    prepareTouchMagnet(event);
    const p = point(event, false);
    if (!p || !svg.current) return;
    if (
      (handle !== "move" || event.pointerType === "touch") &&
      !["horizontal", "vertical", "text", "arrow-up", "arrow-down"].includes(
        drawing.kind,
      )
    ) {
      // Enlarged targets may overlap on short lines: choose the nearest endpoint.
      const bounds = svg.current.getBoundingClientRect();
      const x = event.clientX - bounds.left,
        y = event.clientY - bounds.top;
      // Touching the stroke near an endpoint also works before selection.
      let distance =
        handle === "move" ? Math.max(22, 12 * textScale) : Infinity;
      const candidates =
        drawing.kind === "gann-box"
          ? GANN_BOX_HANDLES
          : (["from", "to", "third"] as const);
      for (const candidate of candidates) {
        const anchor = drawingHandlePoint(drawing, candidate);
        const pixel = anchor && screen(anchor);
        if (!pixel) continue;
        const next = Math.hypot(x - pixel.x, y - pixel.y);
        if (next < distance) {
          distance = next;
          handle = candidate;
        }
      }
    }
    event.stopPropagation();
    event.preventDefault();
    callbacks.current();
    svg.current.setPointerCapture(event.pointerId);
    down.current = {
      x: event.clientX,
      y: event.clientY,
      pointer: event.pointerId,
      touch: event.pointerType === "touch",
      textTap:
        drawing.kind === "text"
          ? { startedAt: event.timeStamp, moved: false }
          : undefined,
    };
    setDragging(true);
    setSelected(drawing.id);
    setEdit({ original: drawing, start: p, preview: drawing, handle });
    showMagnifier(event, magnifierEditPoint(drawing, drawing, handle, p, p));
  };
  const openText = (drawing: Drawing) => {
    cancel();
    setSelected(drawing.id);
    setTextEditor({ drawing, isNew: false, value: drawing.text ?? "" });
    onInteract();
  };
  const saveText = () => {
    if (!textEditor || !textEditor.value.trim()) return;
    const drawing = { ...textEditor.drawing, text: textEditor.value.trim() };
    const original = history.present.find((d) => d.id === drawing.id);
    if (
      textEditor.isNew ||
      (original &&
        (original.text !== drawing.text || original.color !== drawing.color))
    )
      dispatch({ type: textEditor.isNew ? "add" : "update", drawing });
    // Editing the wording of an older note must not change the Text tool's
    // preference. Remember a color chosen in the editor only when saved.
    if (textEditor.isNew || (original && original.color !== drawing.color))
      rememberColor(drawing.kind, drawing.color);
    setSelected(drawing.id);
    setTextEditor(null);
    setTool("cursor");
  };
  const selectedDrawing = history.present.find((d) => d.id === selected);
  const selectedText =
    selectedDrawing?.kind === "text" ? selectedDrawing : null;
  const activeColor =
    textEditor?.drawing.color ??
    (tool !== "cursor"
      ? (draft?.color ?? colorFor(tool))
      : (selectedDrawing?.color ?? null));
  const changeColor = (value: DrawingColor) => {
    if (textEditor) {
      setTextEditor({
        ...textEditor,
        drawing: { ...textEditor.drawing, color: value },
      });
    } else if (tool !== "cursor") {
      rememberColor(tool, value);
      if (draft) setDraft({ ...draft, color: value });
    } else if (selectedDrawing) {
      rememberColor(selectedDrawing.kind, value);
      if (selectedDrawing.color !== value)
        dispatch({
          type: "update",
          drawing: { ...selectedDrawing, color: value },
        });
    }
  };
  const editorPoint = textEditor && screen(textEditor.drawing.from);
  const all = [
    ...history.present.map((d) =>
      edit?.original.id === d.id ? edit.preview : d,
    ),
    ...(draft ? [draft] : []),
  ];
  const renderDrawing = (drawing: Drawing) => {
    const a = screen(drawing.from),
      b = screen(drawing.to);
    const c = drawing.third ? screen(drawing.third) : null;
    if (!a || !b || (drawing.third && !c)) return null;
    const isFib = drawing.kind === "fib" || drawing.kind === "fib-extension";
    const isGann = drawing.kind === "gann-box";
    const levels =
      drawing.kind === "fib-extension"
        ? drawing.third
          ? fibonacciExtensionLevels(drawing.from, drawing.to, drawing.third)
          : []
        : drawing.kind === "fib"
          ? fibonacciLevels(drawing.from, drawing.to)
          : [];
    const active = selected === drawing.id || draft?.id === drawing.id;
    const stroke = `var(--drawing-${drawing.color})`;
    const metric = measure(drawing.from, drawing.to);
    const positive = metric.change >= 0;
    const end =
      drawing.kind === "ray" ? rayEnd(a, b, size.width, size.height) : b;
    const from =
      drawing.kind === "horizontal"
        ? { x: 0, y: a.y }
        : drawing.kind === "vertical"
          ? { x: a.x, y: 0 }
          : a;
    const to =
      drawing.kind === "horizontal"
        ? { x: size.width, y: a.y }
        : drawing.kind === "vertical"
          ? { x: a.x, y: size.height }
          : end;
    const highlight = drawing.kind === "highlight-rectangle";
    const box =
      highlight || drawing.kind === "rectangle" || drawing.kind === "measure";
    const x = Math.min(a.x, b.x),
      y = Math.min(a.y, b.y),
      width = Math.abs(b.x - a.x),
      height = Math.abs(b.y - a.y);
    const label = `${metric.percent >= 0 ? "+" : ""}${metric.percent.toFixed(2)}%  ·  ${metric.change >= 0 ? "+" : ""}${metric.change.toFixed(4)}  ·  ${metric.bars} bars`;
    const labelWidth = Math.min(
      size.width - 12,
      Math.max(130, label.length * 7.2 * textScale),
    );
    const labelX = Math.max(
      labelWidth / 2 + 4,
      Math.min(size.width - labelWidth / 2 - 4, (a.x + b.x) / 2),
    );
    const labelY = Math.max(
      18 * textScale,
      Math.min(size.height - 18 * textScale, y - 17 * textScale),
    );
    return (
      <g
        key={drawing.id}
        className={`drawing-shape ${active ? "selected" : ""}`}
        data-kind={drawing.kind}
        onPointerDown={(event) => beginEdit(event, drawing, "move")}
        style={{ color: stroke }}
      >
        {drawing.kind === "text" ? (
          <g transform={`translate(${a.x}, ${a.y})`}>
            <title>Double-click or double-tap to edit text</title>
            <ChartTextAnnotation
              text={drawing.text ?? ""}
              color={stroke}
              fontSize={24 * textScale}
              selected={active}
            />
          </g>
        ) : drawing.kind === "arrow-up" || drawing.kind === "arrow-down" ? (
          <path
            d="M0 0 -12 12 -5 12 -5 28 5 28 5 12 12 12Z"
            transform={`translate(${a.x}, ${a.y}) scale(${textScale}, ${drawing.kind === "arrow-up" ? textScale : -textScale})`}
            stroke={stroke}
            strokeWidth={2}
            fill={stroke}
            pointerEvents="all"
          />
        ) : isGann ? (
          <>
            {gannBoxLevels(drawing.from, drawing.to).map(({ level, price }) => {
              const levelY = series?.priceToCoordinate(price);
              if (levelY == null) return null;
              return (
                <g key={level} data-level={level}>
                  <line
                    x1={x}
                    y1={levelY}
                    x2={x + width}
                    y2={levelY}
                    stroke={stroke}
                    strokeWidth={active ? 1.5 : 1}
                    pointerEvents="none"
                  />
                  <line
                    x1={x}
                    y1={levelY}
                    x2={x + width}
                    y2={levelY}
                    stroke="transparent"
                    strokeWidth="14"
                    pointerEvents="stroke"
                  />
                  {width >= 55 * textScale && height >= 64 * textScale && (
                    <text
                      x={x + width - 9 * textScale}
                      y={levelY - 4 * textScale}
                      textAnchor="end"
                      fontSize={11 * textScale}
                      fontFamily="monospace"
                      fill={stroke}
                      pointerEvents="none"
                    >
                      {level * 100}%
                    </text>
                  )}
                </g>
              );
            })}
          </>
        ) : isFib ? (
          <>
            <polyline
              points={`${a.x},${a.y} ${b.x},${b.y}${c ? ` ${c.x},${c.y}` : ""}`}
              fill="none"
              stroke="transparent"
              strokeWidth="14"
              pointerEvents="stroke"
            />
            <line
              className="drawing-leg"
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={stroke}
              strokeDasharray="4 4"
              pointerEvents="none"
            />
            {c && (
              <line
                x1={b.x}
                y1={b.y}
                x2={c.x}
                y2={c.y}
                stroke={stroke}
                strokeDasharray="4 4"
                pointerEvents="none"
              />
            )}
            {levels.map(({ level, price }) => {
              const levelY = series?.priceToCoordinate(price);
              if (levelY == null) return null;
              const left =
                  drawing.kind === "fib-extension" && c
                    ? c.x
                    : Math.min(a.x, b.x),
                right = size.width - 2;
              return (
                <g key={level} data-level={level}>
                  <line
                    x1={left}
                    y1={levelY}
                    x2={right}
                    y2={levelY}
                    stroke={stroke}
                    strokeWidth={active ? 1.5 : 1}
                    pointerEvents="none"
                  />
                  <line
                    x1={left}
                    y1={levelY}
                    x2={right}
                    y2={levelY}
                    stroke="transparent"
                    strokeWidth="14"
                    pointerEvents="stroke"
                  />
                  <text
                    x={Math.max(4, left + 5)}
                    y={levelY - 4}
                    fontSize={12 * textScale}
                    fontFamily="monospace"
                    fill={stroke}
                    pointerEvents="none"
                  >
                    {+(level * 100).toFixed(1)}% ·{" "}
                    {chartPrice(price, revealFactor)}
                  </text>
                </g>
              );
            })}
          </>
        ) : box ? (
          <>
            <rect
              x={x}
              y={y}
              width={Math.max(1, width)}
              height={Math.max(1, height)}
              fill={
                drawing.kind === "measure"
                  ? positive
                    ? "var(--green)"
                    : "var(--red)"
                  : stroke
              }
              fillOpacity={highlight ? 0.18 : 0.08}
              stroke={highlight ? "none" : stroke}
              strokeWidth={highlight ? 0 : active ? 2 : 1.5}
              strokeDasharray={drawing.kind === "measure" ? "5 4" : undefined}
              pointerEvents="all"
            />
            {!highlight && (
              <rect
                x={x}
                y={y}
                width={Math.max(1, width)}
                height={Math.max(1, height)}
                fill="none"
                stroke="transparent"
                strokeWidth="14"
                pointerEvents="stroke"
              />
            )}
          </>
        ) : (
          <>
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={stroke}
              strokeWidth={active ? 2.5 : 1.5}
              pointerEvents="none"
            />
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke="transparent"
              strokeWidth="14"
              pointerEvents="stroke"
            />
          </>
        )}
        {drawing.kind === "measure" && (
          <g transform={`translate(${labelX}, ${labelY})`}>
            <rect
              x={-labelWidth / 2}
              y={-13 * textScale}
              width={labelWidth}
              height={26 * textScale}
              rx="4"
              fill="var(--panel-raised)"
              stroke="var(--border-strong)"
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fill={positive ? "var(--green)" : "var(--red)"}
              fontSize={12 * textScale}
              fontFamily="monospace"
            >
              {label}
            </text>
          </g>
        )}
        {active &&
          !draft &&
          (
            [
              ["from", a],
              ...([
                "horizontal",
                "vertical",
                "text",
                "arrow-up",
                "arrow-down",
              ].includes(drawing.kind)
                ? []
                : [["to", b]]),
              ...(c ? [["third", c]] : []),
              ...(isGann
                ? [
                    ["from-x-to-y", { x: a.x, y: b.y }],
                    ["to-x-from-y", { x: b.x, y: a.y }],
                  ]
                : []),
            ] as [DrawingHandle, { x: number; y: number }][]
          ).map(([handle, p]) => (
            <g key={handle} className="drawing-endpoint">
              <circle
                cx={p.x}
                cy={p.y}
                r={Math.max(22, 12 * textScale)}
                fill="transparent"
                pointerEvents="all"
                className="drawing-handle"
                data-handle={handle}
                aria-label={`Resize ${handle === "from" ? "start" : handle === "third" ? "pullback" : handle === "from-x-to-y" ? "start-time/end-price corner" : handle === "to-x-from-y" ? "end-time/start-price corner" : "end"} of ${drawing.kind}`}
                onPointerDown={(event) => beginEdit(event, drawing, handle)}
              />
              <circle
                cx={p.x}
                cy={p.y}
                r={Math.max(6, 5 * textScale)}
                fill="var(--panel)"
                stroke={stroke}
                strokeWidth="2"
                pointerEvents="none"
              />
            </g>
          ))}
      </g>
    );
  };
  return (
    <>
      <FloatingDrawingToolbar
        width={size.width}
        height={size.height}
        onInteract={onInteract}
      >
        {tools.map((t) => (
          <Fragment key={t.id}>
            <button
              className={tool === t.id ? "active" : ""}
              aria-pressed={tool === t.id}
              aria-label={t.name}
              title={t.name}
              onClick={() => choose(t.id)}
            >
              <Glyph path={t.path} filled={t.id === "highlight-rectangle"} />
            </button>
            {t.id === "ray" && (
              <button
                type="button"
                className={`drawing-horizontal-lock${horizontalLock ? " active" : ""}`}
                aria-label="Horizontal lock"
                aria-pressed={horizontalLock}
                title={
                  horizontalLock
                    ? "Unlock horizontal drawing"
                    : "Lock trendlines and rays horizontally"
                }
                onClick={toggleHorizontalLock}
              >
                <span>H</span>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3.5" y="7" width="9" height="7" rx="1.2" />
                  <path
                    d={
                      horizontalLock
                        ? "M5.5 7V4.5a2.5 2.5 0 0 1 5 0V7"
                        : "M5.5 7V4.5a2.5 2.5 0 0 1 5 0"
                    }
                  />
                </svg>
              </button>
            )}
          </Fragment>
        ))}
        <DrawingMagnetMenu mode={magnet} onChange={changeMagnet} />
        <div className="drawing-divider" />
        <button
          aria-label="Undo drawing"
          title="Undo drawing (Ctrl+Z)"
          disabled={!history.past.length}
          onClick={() => {
            cancel();
            setSelected(null);
            dispatch({ type: "undo" });
          }}
        >
          <Glyph path="M4 10h9a6 6 0 0 1 0 12M4 10l5-5M4 10l5 5" />
        </button>
        <button
          aria-label="Redo drawing"
          title="Redo drawing (Ctrl+Shift+Z)"
          disabled={!history.future.length}
          onClick={() => {
            cancel();
            setSelected(null);
            dispatch({ type: "redo" });
          }}
        >
          <Glyph path="M20 10h-9a6 6 0 0 0 0 12m9-12-5-5m5 5-5 5" />
        </button>
        <button
          aria-label={hidden ? "Show drawings" : "Hide drawings"}
          title={hidden ? "Show drawings" : "Hide drawings"}
          aria-pressed={hidden}
          onClick={() => {
            cancel();
            setSelected(null);
            setHidden((v) => !v);
          }}
        >
          <Glyph
            path={
              hidden
                ? "m3 3 18 18M10 5h2c6 0 10 7 10 7s-2 3-5 5M6 6c-3 2-4 6-4 6s4 7 10 7h2"
                : "M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Zm7 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0"
            }
          />
        </button>
        <button
          aria-label={selected ? "Delete selected drawing" : "Clear drawings"}
          title={
            selected
              ? "Delete selected drawing"
              : "Clear all drawings (undo available)"
          }
          disabled={!history.present.length}
          onClick={() => {
            cancel();
            dispatch(
              selected ? { type: "remove", id: selected } : { type: "clear" },
            );
            setSelected(null);
          }}
        >
          <Glyph path="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
        </button>
        {selectedText && (
          <button
            aria-label="Edit text"
            title="Edit selected text"
            onClick={() => openText(selectedText)}
          >
            <Glyph path="m4 16 12-12 4 4L8 20H4Z" />
          </button>
        )}
        <div className="drawing-divider" />
        <div className="drawing-colors" aria-label="Drawing color">
          {(
            [
              "blue",
              "accent",
              "green",
              "red",
              "black",
              "amber",
            ] as DrawingColor[]
          ).map((value) => (
            <button
              key={value}
              aria-label={`${value} drawing color`}
              title={`${value} drawing color`}
              aria-pressed={activeColor === value}
              disabled={activeColor === null}
              style={{ background: `var(--drawing-${value})` }}
              onClick={() => changeColor(value)}
            />
          ))}
        </div>
        <div className="drawing-divider" />
        <button
          aria-label="Reset chart view"
          title="Reset chart view"
          onClick={() => {
            series?.priceScale().applyOptions({ autoScale: true });
            const data = series?.data();
            if (data?.length)
              chart?.timeScale().setVisibleLogicalRange({
                from: Math.max(0, data.length - 110),
                to: data.length + 7,
              });
          }}
        >
          <Glyph path="M3 10a9 9 0 1 1 2 8M3 3v7h7" />
        </button>
      </FloatingDrawingToolbar>
      <svg
        ref={svg}
        className={`drawing-overlay ${tool !== "cursor" ? "is-placing" : ""} ${selected || edit ? "is-editing" : ""}`}
        width={size.width}
        height={size.height}
        role="group"
        aria-label="Chart annotations"
        onPointerDown={start}
        onPointerMove={move}
        onPointerLeave={() => {
          if (!down.current) setSnapTarget(null);
        }}
        onPointerUp={up}
        onPointerCancel={(event) => {
          if (down.current?.pointer === event.pointerId) cancel();
        }}
        onLostPointerCapture={(event) => {
          if (down.current?.pointer === event.pointerId) cancel();
        }}
      >
        {snapTarget &&
          (tool !== "cursor" || edit) &&
          (() => {
            const pixel = screen(snapTarget);
            return (
              pixel && (
                <circle
                  className="drawing-snap-target"
                  cx={pixel.x}
                  cy={pixel.y}
                  r={7}
                  fill="none"
                  stroke="var(--drawing-blue)"
                  strokeWidth="2"
                  pointerEvents="none"
                />
              )
            );
          })()}
        {!hidden &&
          [...all]
            .sort(
              (a, b) => Number(a.id === selected) - Number(b.id === selected),
            )
            .map(renderDrawing)}
      </svg>
      {magnifier && chart && (
        <DrawingMagnifier
          pane={size}
          finger={magnifier.finger}
          point={magnifier.point}
          candles={candles}
          screen={screen}
          logicalAt={(x) => chart.timeScale().coordinateToLogical(x)}
          theme={theme}
          revealFactor={revealFactor}
        />
      )}
      {textEditor && editorPoint && (
        <form
          className="drawing-text-editor"
          role="dialog"
          aria-label="Text annotation"
          style={{
            left: Math.max(0, Math.min(editorPoint.x, size.width - 290)),
            top: Math.max(0, Math.min(editorPoint.y, size.height - 230)),
            maxWidth: size.width || undefined,
            maxHeight: size.height || undefined,
          }}
          onSubmit={(event) => {
            event.preventDefault();
            saveText();
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") {
              event.preventDefault();
              setTextEditor(null);
            } else if (
              event.key === "Enter" &&
              (event.ctrlKey || event.metaKey)
            ) {
              event.preventDefault();
              saveText();
            }
          }}
        >
          <label htmlFor="drawing-text">Chart text</label>
          <textarea
            id="drawing-text"
            aria-label="Annotation text"
            autoFocus
            maxLength={500}
            rows={3}
            value={textEditor.value}
            onChange={(event) =>
              setTextEditor({ ...textEditor, value: event.target.value })
            }
          />
          <div>
            <button type="submit" disabled={!textEditor.value.trim()}>
              Save text
            </button>
            <button type="button" onClick={() => setTextEditor(null)}>
              Cancel text
            </button>
          </div>
          <small>
            Enter for a new line · Ctrl/⌘+Enter to save · Esc to cancel
          </small>
        </form>
      )}
      {tool !== "cursor" && (
        <div className="drawing-instruction" role="status">
          {tools.find((t) => t.id === tool)?.name}:{" "}
          {[
            "horizontal",
            "vertical",
            "text",
            "arrow-up",
            "arrow-down",
          ].includes(tool)
            ? "click to place"
            : tool === "fib-extension"
              ? !draft
                ? "click the start of Leg 1 (A)"
                : draft.third
                  ? "click the end of the pullback (C)"
                  : "click the end of Leg 1 (B)"
              : draft
                ? "click or tap the endpoint"
                : "click or tap the first point (swipe on touch)"}{" "}
          <span>
            {isAxisLine(tool)
              ? horizontalLock
                ? "H lock on · "
                : tool === "trend"
                  ? "Hold Shift: horizontal / vertical · H: horizontal · "
                  : "Hold Shift or tap H: horizontal · "
              : ""}
            Esc to cancel
          </span>
        </div>
      )}
    </>
  );
}
