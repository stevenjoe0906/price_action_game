import type { IChartApi, ISeriesApi } from "lightweight-charts";

export type TouchPoint = { x: number; y: number };
type Range = { from: number; to: number };
type Size = { width: number; height: number };

const MIN_FINGER_DISTANCE = 8;
const midpoint = (a: TouchPoint, b: TouchPoint): TouchPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const distance = (a: TouchPoint, b: TouchPoint) =>
  Math.max(MIN_FINGER_DISTANCE, Math.hypot(a.x - b.x, a.y - b.y));
const finiteRange = (range: Range | null): range is Range =>
  !!range &&
  Number.isFinite(range.from) &&
  Number.isFinite(range.to) &&
  range.to > range.from;

export type TouchViewport = {
  pane: Size;
  time: Range;
  price: Range;
  /** Pixel y-coordinates of the actual price range bounds, including margins. */
  priceTop: number;
  priceBottom: number;
  minBarSpacing: number;
  maxBarSpacing: number;
};

/** A single immutable snapshot avoids incremental drift when the chart's time
 * scale applies changes on its next animation frame. Midpoint translation and
 * the distance ratio are an image-style similarity transform, without rotation.
 */
export function createTouchTransform(
  viewport: TouchViewport,
  first: TouchPoint,
  second: TouchPoint,
) {
  const { pane, time, price, priceTop, priceBottom } = viewport;
  if (
    !finiteRange(time) ||
    !finiteRange(price) ||
    !Number.isFinite(pane.width) ||
    pane.width <= 0 ||
    !Number.isFinite(priceTop) ||
    !Number.isFinite(priceBottom) ||
    priceBottom <= priceTop ||
    !Number.isFinite(pane.height) ||
    pane.height <= 0
  )
    return null;
  const center = midpoint(first, second);
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return null;
  const startDistance = distance(first, second);
  if (!Number.isFinite(startDistance)) return null;
  // Lightweight Charts' logical range is inclusive. Use continuous logical
  // coordinates (not coordinateToLogical, which rounds to a candle index).
  const startSpacing = pane.width / (time.to - time.from + 1);
  const anchorLogical =
    time.to + 0.5 - (pane.width - 1 - center.x) / startSpacing;
  const priceSpan = price.to - price.from;
  const pricePixels = priceBottom - priceTop;
  const anchorPrice =
    price.from + ((priceBottom - center.y) / pricePixels) * priceSpan;
  const minimum = viewport.minBarSpacing > 0 ? viewport.minBarSpacing : 0.5;
  const maximum =
    viewport.maxBarSpacing > 0 ? viewport.maxBarSpacing : pane.width / 2;
  // Respect native time scale limits with the very same factor on both axes.
  const minZoom = Math.min(1, minimum / startSpacing);
  const maxZoom = Math.max(1, maximum / startSpacing);

  return (a: TouchPoint, b: TouchPoint, width = pane.width) => {
    const current = midpoint(a, b);
    const requested = distance(a, b) / startDistance;
    if (
      ![current.x, current.y, requested, width].every(Number.isFinite) ||
      width <= 0
    )
      return null;
    const zoom = Math.max(minZoom, Math.min(maxZoom, requested));
    const spacing = startSpacing * zoom;
    const bars = width / spacing;
    const right = anchorLogical - 0.5 + (width - 1 - current.x) / spacing;
    const nextTime = { from: right - bars + 1, to: right };
    const nextSpan = priceSpan / zoom;
    const bottom =
      anchorPrice - ((priceBottom - current.y) / pricePixels) * nextSpan;
    const nextPrice = { from: bottom, to: bottom + nextSpan };
    if (!finiteRange(nextTime) || !finiteRange(nextPrice)) return null;
    return { time: nextTime, price: nextPrice, zoom };
  };
}

export function beginChartTouchTransform(
  chart: IChartApi,
  series: ISeriesApi<"Candlestick">,
  first: TouchPoint,
  second: TouchPoint,
) {
  const pane = chart.paneSize(0);
  const timeScale = chart.timeScale();
  const priceScale = chart.priceScale("right");
  const timeRange = timeScale.getVisibleLogicalRange();
  const priceRange = priceScale.getVisibleRange();
  if (!finiteRange(timeRange) || !finiteRange(priceRange)) return null;

  // getVisibleRange is the inner price range; projecting its bounds accounts
  // for scale margins (including dynamic execution-marker padding).
  const priceTop = series.priceToCoordinate(priceRange.to);
  const priceBottom = series.priceToCoordinate(priceRange.from);
  if (priceTop === null || priceBottom === null) return null;
  const { minBarSpacing, maxBarSpacing } = timeScale.options();
  const transform = createTouchTransform(
    {
      pane,
      time: timeRange,
      price: priceRange,
      priceTop,
      priceBottom,
      minBarSpacing,
      maxBarSpacing,
    },
    first,
    second,
  );
  if (!transform) return null;

  return (a: TouchPoint, b: TouchPoint) => {
    const size = chart.paneSize(0);
    // If orientation/pane height changes during a gesture, wait for a fresh
    // pair of fingers instead of applying stale price geometry.
    if (size.height !== pane.height) return false;
    const next = transform(a, b, size.width);
    if (!next) return false;
    timeScale.setVisibleLogicalRange(next.time);
    priceScale.setVisibleRange(next.price); // sets manual price scaling
    return true;
  };
}
