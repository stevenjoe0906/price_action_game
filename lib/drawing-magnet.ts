import type { DrawingPoint } from "./drawings";

export type MagnetMode = "off" | "weak" | "strong";
export const WEAK_MAGNET_RADIUS = 12;
export const TOUCH_MAGNET_RADIUS = 22;
type Bar = { open: number; high: number; low: number; close: number };

/** Use only the candle series' revealed data, in the price pane's coordinates. */
export function snapDrawingPoint(
  point: DrawingPoint,
  mode: MagnetMode,
  bars: readonly (Bar | { time: unknown })[],
  project: (point: DrawingPoint) => { x: number; y: number } | null,
  size: { width: number; height: number },
  weakRadius = WEAK_MAGNET_RADIUS,
): DrawingPoint {
  if (mode === "off") return point;
  const index = Math.round(point.logical);
  const bar = bars[index];
  if (!bar || !("open" in bar)) return point;
  const cursor = project(point);
  if (!cursor) return point;
  let best = point;
  let distance = mode === "weak" ? weakRadius : Infinity;
  for (const price of [bar.open, bar.high, bar.low, bar.close]) {
    if (!Number.isFinite(price) || price <= 0) continue;
    const candidate = { logical: index, price };
    const pixel = project(candidate);
    if (
      !pixel ||
      pixel.x < 0 ||
      pixel.x > size.width ||
      pixel.y < 0 ||
      pixel.y > size.height
    )
      continue;
    const next = Math.hypot(pixel.x - cursor.x, pixel.y - cursor.y);
    if (next <= distance) {
      best = candidate;
      distance = next;
    }
  }
  return best;
}
