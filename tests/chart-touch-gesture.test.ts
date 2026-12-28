import { test } from "node:test";
import assert from "node:assert/strict";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import {
  beginChartTouchTransform,
  createTouchTransform,
  type TouchViewport,
} from "../lib/chart-touch-gesture";

const viewport: TouchViewport = {
  pane: { width: 600, height: 400 },
  time: { from: 40, to: 99 },
  price: { from: 80, to: 120 },
  priceTop: 40,
  priceBottom: 340,
  minBarSpacing: 0.5,
  maxBarSpacing: 0,
};
const a = { x: 200, y: 150 };
const b = { x: 400, y: 250 };
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);
const bars = (r: { from: number; to: number }) => r.to - r.from + 1;
const span = (r: { from: number; to: number }) => r.to - r.from;
const timeAt = (r: typeof viewport.time, x: number, width = 600) =>
  r.to + 0.5 - ((width - 1 - x) * bars(r)) / width;
const priceAt = (r: typeof viewport.price, y: number) =>
  r.from +
  ((viewport.priceBottom - y) * span(r)) /
    (viewport.priceBottom - viewport.priceTop);

test("two-finger distance uniformly scales both axes around the midpoint", () => {
  const transform = createTouchTransform(viewport, a, b)!;
  const same = transform(a, b)!;
  close(same.time.from, viewport.time.from);
  close(same.price.from, viewport.price.from);
  for (const [first, second, zoom] of [
    [{ x: 100, y: 100 }, { x: 500, y: 300 }, 2],
    [{ x: 250, y: 175 }, { x: 350, y: 225 }, 0.5],
  ] as const) {
    const next = transform(first, second)!;
    close(next.zoom, zoom);
    close(bars(next.time), 60 / zoom);
    close(span(next.price), 40 / zoom);
    close(timeAt(next.time, 300), timeAt(viewport.time, 300));
    close(priceAt(next.price, 200), priceAt(viewport.price, 200));
  }
});

test("parallel translation pans both axes, including diagonal zoom plus pan", () => {
  const transform = createTouchTransform(viewport, a, b)!;
  const next = transform({ x: 260, y: 195 }, { x: 460, y: 295 })!;
  close(next.zoom, 1);
  close(next.time.from, 34);
  close(next.price.from, 86);
  const combined = transform({ x: 160, y: 145 }, { x: 560, y: 345 })!;
  close(combined.zoom, 2);
  close(timeAt(combined.time, 360), timeAt(viewport.time, 300));
  close(priceAt(combined.price, 245), priceAt(viewport.price, 200));
  // Rotating the finger pair without changing its distance doesn't zoom or rotate the chart.
  const rotated = transform({ x: 350, y: 100 }, { x: 250, y: 300 })!;
  close(rotated.zoom, 1);
  close(rotated.time.from, viewport.time.from);
  close(rotated.price.from, viewport.price.from);
  // A changing axis-label width does not break the anchored transform.
  const resized = transform(a, b, 620)!;
  close(timeAt(resized.time, 300, 620), timeAt(viewport.time, 300));
  close(bars(resized.time), 62);
});

test("both axes share zoom limits; invalid geometry is rejected", () => {
  const transform = createTouchTransform(
    { ...viewport, minBarSpacing: 5, maxBarSpacing: 20 },
    a,
    b,
  )!;
  const out = transform({ x: 299, y: 200 }, { x: 301, y: 200 })!;
  close(out.zoom, 0.5);
  close(bars(out.time), 120);
  close(span(out.price), 80);
  const inside = transform({ x: -700, y: 200 }, { x: 1300, y: 200 })!;
  close(inside.zoom, 2);
  close(bars(inside.time), 30);
  close(span(inside.price), 20);
  assert.equal(transform({ x: NaN, y: 0 }, b), null);
  assert.equal(
    createTouchTransform({ ...viewport, priceTop: 340 }, a, b),
    null,
  );
});

test("chart adapter applies native logical and manual price ranges, using actual price margins", () => {
  let size = viewport.pane;
  let time = viewport.time;
  let price = viewport.price;
  const chart = {
    paneSize: () => size,
    timeScale: () => ({
      options: () => ({ minBarSpacing: 0.5, maxBarSpacing: 0 }),
      getVisibleLogicalRange: () => time,
      setVisibleLogicalRange: (r: typeof time) => {
        time = r;
      },
    }),
    priceScale: (id: string) => {
      assert.equal(id, "right");
      return {
        getVisibleRange: () => price,
        setVisibleRange: (r: typeof price) => {
          price = r;
        },
      };
    },
  } as unknown as IChartApi;
  const series = {
    priceToCoordinate: (p: number) => 340 - ((p - 80) * 300) / 40,
  } as unknown as ISeriesApi<"Candlestick">;
  const apply = beginChartTouchTransform(chart, series, a, b)!;
  assert.ok(apply({ x: 160, y: 145 }, { x: 560, y: 345 }));
  close(bars(time), 30);
  close(span(price), 20);
  close(timeAt(time, 360), timeAt(viewport.time, 300));
  close(priceAt(price, 245), priceAt(viewport.price, 200));
  const previous = { time, price };
  size = { width: 400, height: 600 };
  assert.equal(apply(a, b), false);
  assert.deepEqual({ time, price }, previous);
});
