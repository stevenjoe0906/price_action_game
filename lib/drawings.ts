export type DrawingKind =
  | "trend"
  | "ray"
  | "horizontal"
  | "vertical"
  | "rectangle"
  | "highlight-rectangle"
  | "measure"
  | "fib"
  | "fib-extension"
  | "gann-box"
  | "text"
  | "arrow-up"
  | "arrow-down";
export type DrawingColor =
  "blue" | "accent" | "green" | "red" | "black" | "amber";
export type DrawingPoint = { logical: number; price: number };
export type Drawing = {
  id: string;
  kind: DrawingKind;
  from: DrawingPoint;
  to: DrawingPoint;
  /** Pullback anchor C for a trend-based extension; absent while placing A–B. */
  third?: DrawingPoint;
  text?: string;
  color: DrawingColor;
};
export const GANN_BOX_HANDLES = [
  "from",
  "to",
  "from-x-to-y",
  "to-x-from-y",
] as const;
export type DrawingHandle = (typeof GANN_BOX_HANDLES)[number] | "third";

/** Mixed corners share one time coordinate and one price coordinate with the
 * diagonal placement anchors; editing one leaves the opposite corner fixed.
 */
export function drawingHandlePoint(drawing: Drawing, handle: DrawingHandle) {
  if (handle === "from-x-to-y")
    return { logical: drawing.from.logical, price: drawing.to.price };
  if (handle === "to-x-from-y")
    return { logical: drawing.to.logical, price: drawing.from.price };
  return drawing[handle];
}
export function resizeDrawingHandle(
  drawing: Drawing,
  handle: DrawingHandle,
  target: DrawingPoint,
): Drawing {
  if (handle === "from-x-to-y")
    return {
      ...drawing,
      from: { ...drawing.from, logical: target.logical },
      to: { ...drawing.to, price: target.price },
    };
  if (handle === "to-x-from-y")
    return {
      ...drawing,
      from: { ...drawing.from, price: target.price },
      to: { ...drawing.to, logical: target.logical },
    };
  return { ...drawing, [handle]: target };
}
export type DrawingHistory = {
  past: Drawing[][];
  present: Drawing[];
  future: Drawing[][];
};
export const emptyDrawings: DrawingHistory = {
  past: [],
  present: [],
  future: [],
};
export type DrawingAction =
  | { type: "add" | "update"; drawing: Drawing }
  | { type: "remove"; id: string }
  | { type: "clear" | "undo" | "redo" };
export function drawingHistory(
  state: DrawingHistory,
  action: DrawingAction,
): DrawingHistory {
  if (action.type === "undo") {
    if (!state.past.length) return state;
    return {
      past: state.past.slice(0, -1),
      present: state.past.at(-1)!,
      future: [state.present, ...state.future],
    };
  }
  if (action.type === "redo") {
    if (!state.future.length) return state;
    return {
      past: [...state.past, state.present],
      present: state.future[0],
      future: state.future.slice(1),
    };
  }
  let next: Drawing[];
  if (action.type === "add") next = [...state.present, action.drawing];
  else if (action.type === "update")
    next = state.present.map((d) =>
      d.id === action.drawing.id ? action.drawing : d,
    );
  else if (action.type === "remove")
    next = state.present.filter((d) => d.id !== action.id);
  else next = [];
  if (
    next.length === state.present.length &&
    next.every((d, i) => d === state.present[i])
  )
    return state;
  return {
    past: [...state.past.slice(-49), state.present],
    present: next,
    future: [],
  };
}
export function measure(from: DrawingPoint, to: DrawingPoint) {
  return {
    change: to.price - from.price,
    percent: ((to.price - from.price) / from.price) * 100,
    bars: Math.round(Math.abs(to.logical - from.logical)),
  };
}
export function moveDrawing(
  drawing: Drawing,
  from: DrawingPoint,
  to: DrawingPoint,
): Drawing {
  const deltaX = to.logical - from.logical,
    deltaY = to.price - from.price;
  return {
    ...drawing,
    from: {
      logical: drawing.from.logical + deltaX,
      price: drawing.from.price + deltaY,
    },
    to: {
      logical: drawing.to.logical + deltaX,
      price: drawing.to.price + deltaY,
    },
    ...(drawing.third
      ? {
          third: {
            logical: drawing.third.logical + deltaX,
            price: drawing.third.price + deltaY,
          },
        }
      : {}),
  };
}
export function rayEnd(
  a: { x: number; y: number },
  b: { x: number; y: number },
  width: number,
  height: number,
) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const candidates = [
    dx > 0 ? (width - a.x) / dx : dx < 0 ? -a.x / dx : Infinity,
    dy > 0 ? (height - a.y) / dy : dy < 0 ? -a.y / dy : Infinity,
  ].filter((n) => Number.isFinite(n) && n >= 0);
  const factor = candidates.length ? Math.min(...candidates) : 1;
  return { x: a.x + dx * factor, y: a.y + dy * factor };
}

export const FIBONACCI_LEVELS = [0, 0.5, 1, 1.5, 2] as const;
/** Measure from the first anchor (0%) through the second (100%) and beyond. */
export function fibonacciLevels(from: DrawingPoint, to: DrawingPoint) {
  return FIBONACCI_LEVELS.map((level) => ({
    level,
    price: from.price + (to.price - from.price) * level,
  }));
}

/** Project the signed first leg A–B from pullback anchor C. */
export function fibonacciExtensionLevels(
  from: DrawingPoint,
  to: DrawingPoint,
  third: DrawingPoint,
) {
  return [0, 1].map((level) => ({
    level,
    price: third.price + (to.price - from.price) * level,
  }));
}

export const GANN_BOX_LEVELS = [0, 0.25, 0.5, 0.75, 1] as const;
/** Divide the signed swing into quarters, independently of its time span. */
export function gannBoxLevels(from: DrawingPoint, to: DrawingPoint) {
  return GANN_BOX_LEVELS.map((level) => ({
    level,
    price: from.price + (to.price - from.price) * level,
  }));
}
