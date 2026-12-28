import type { Drawing, DrawingHandle, DrawingPoint } from "./drawings";
import { drawingHandlePoint } from "./drawings";

type Pixel = { x: number; y: number };
type Size = { width: number; height: number };
type Candle = { open: number; high: number; low: number; close: number };

export const MAGNIFIER_ZOOM = 3;
const MAX_SIZE = 148;
const MARGIN = 8;
const GAP = 24;

/** Prefer above the finger, then below, then a side on short panes. */
export function magnifierPlacement(pane: Size, finger: Pixel) {
  const size = Math.min(
    MAX_SIZE,
    pane.width - MARGIN * 2,
    pane.height - MARGIN * 2,
  );
  if (size < 64) return null;
  const clampX = (x: number) =>
    Math.max(MARGIN, Math.min(pane.width - size - MARGIN, x));
  const clampY = (y: number) =>
    Math.max(MARGIN, Math.min(pane.height - size - MARGIN, y));
  const x = Math.max(0, Math.min(pane.width, finger.x));
  const y = Math.max(0, Math.min(pane.height, finger.y));
  const centeredX = clampX(x - size / 2);
  const centeredY = clampY(y - size / 2);
  const above = y - GAP - size;
  const below = y + GAP;
  if (above >= MARGIN) return { left: centeredX, top: above, size };
  if (below + size <= pane.height - MARGIN)
    return { left: centeredX, top: below, size };
  if (x + GAP + size <= pane.width - MARGIN)
    return { left: x + GAP, top: centeredY, size };
  if (x - GAP - size >= MARGIN)
    return { left: x - GAP - size, top: centeredY, size };
  // Very small panes may lack room for the preferred gap. Stay on-screen.
  return {
    left: centeredX,
    top: y >= pane.height / 2 ? MARGIN : pane.height - size - MARGIN,
    size,
  };
}

/** Follow the true moved endpoint, including snap and grab offset. For a whole
 * drawing, follow the translated grab point instead of a potentially distant
 * endpoint. Infinite horizontal/vertical lines are focused at the grab location.
 */
export function magnifierEditPoint(
  original: Drawing,
  preview: Drawing,
  handle: DrawingHandle | "move",
  grab: DrawingPoint,
  pointer: DrawingPoint,
): DrawingPoint {
  if (preview.kind === "horizontal")
    return { logical: pointer.logical, price: preview.from.price };
  if (preview.kind === "vertical")
    return { logical: preview.from.logical, price: pointer.price };
  if (handle !== "move")
    return drawingHandlePoint(preview, handle) ?? preview.from;
  if (["text", "arrow-up", "arrow-down"].includes(preview.kind))
    return preview.from;
  return {
    logical: grab.logical + (preview.from.logical - original.from.logical),
    price: grab.price + (preview.from.price - original.from.price),
  };
}

/** Project only revealed candles intersecting the small source region, using
 * the chart's own coordinate transforms (no separate price/time scale).
 */
export function magnifierCandles(
  candles: readonly Candle[],
  focus: Pixel,
  size: number,
  logicalAt: (x: number) => number | null,
  screen: (point: DrawingPoint) => Pixel | null,
) {
  const radius = size / (2 * MAGNIFIER_ZOOM);
  const left = logicalAt(focus.x - radius);
  const right = logicalAt(focus.x + radius);
  if (
    left === null ||
    right === null ||
    !Number.isFinite(left) ||
    !Number.isFinite(right)
  )
    return [];
  const first = Math.max(0, Math.floor(Math.min(left, right)) - 1);
  const last = Math.min(
    candles.length - 1,
    Math.ceil(Math.max(left, right)) + 1,
  );
  const spacing =
    Math.abs(right - left) > 0 ? (radius * 2) / Math.abs(right - left) : 1;
  const width = Math.max(1, Math.min(spacing - 1, spacing * 0.8));
  const projected = [];
  for (let i = first; i <= last; i++) {
    const candle = candles[i];
    const open = screen({ logical: i, price: candle.open });
    const close = screen({ logical: i, price: candle.close });
    const high = screen({ logical: i, price: candle.high });
    const low = screen({ logical: i, price: candle.low });
    if (!open || !close || !high || !low) continue;
    projected.push({
      index: i,
      x: open.x,
      high: high.y,
      low: low.y,
      bodyTop: Math.min(open.y, close.y),
      bodyHeight: Math.max(1, Math.abs(open.y - close.y)),
      width,
      rising: candle.close >= candle.open,
    });
  }
  return projected;
}
