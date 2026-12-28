import { test } from "node:test";
import assert from "node:assert/strict";
import { snapDrawingPoint, TOUCH_MAGNET_RADIUS } from "../lib/drawing-magnet";

const bars = [
  { open: 80, high: 90, low: 60, close: 70 },
  { open: 75, high: 85, low: 55, close: 65 },
];
const project = (p: { logical: number; price: number }) => ({
  x: 100 + p.logical * 20,
  y: 100 - p.price,
});
const size = { width: 600, height: 100 };

test("magnet off preserves free coordinates; weak uses screen distance; strong snaps at any height", () => {
  const p = { logical: 0.1, price: 89 };
  assert.equal(snapDrawingPoint(p, "off", bars, project, size), p);
  assert.deepEqual(snapDrawingPoint(p, "weak", bars, project, size), {
    logical: 0,
    price: 90,
  });
  const far = { logical: 0, price: 30 };
  assert.equal(snapDrawingPoint(far, "weak", bars, project, size), far);
  assert.deepEqual(snapDrawingPoint(far, "strong", bars, project, size), {
    logical: 0,
    price: 60,
  });
  for (const price of [80, 90, 60, 70]) {
    assert.deepEqual(
      snapDrawingPoint(
        { logical: 0, price: price + 0.1 },
        "weak",
        bars,
        project,
        size,
      ),
      { logical: 0, price },
    );
  }
});

test("touch Weak magnet catches OHLC within a larger radius while Off remains free", () => {
  const point = { logical: 0, price: 44 };
  assert.equal(snapDrawingPoint(point, "weak", bars, project, size), point);
  assert.deepEqual(
    snapDrawingPoint(point, "weak", bars, project, size, TOUCH_MAGNET_RADIUS),
    { logical: 0, price: 60 },
  );
  assert.equal(
    snapDrawingPoint(point, "off", bars, project, size, TOUCH_MAGNET_RADIUS),
    point,
  );
});

test("magnet uses nearest candle and excludes missing, future, whitespace, and off-pane data", () => {
  assert.deepEqual(
    snapDrawingPoint(
      { logical: 0.8, price: 84 },
      "strong",
      bars,
      project,
      size,
    ),
    { logical: 1, price: 85 },
  );
  for (const logical of [-1, 2, 100]) {
    const p = { logical, price: 80 };
    assert.equal(snapDrawingPoint(p, "strong", bars, project, size), p);
  }
  const p = { logical: 0, price: 89 };
  assert.equal(snapDrawingPoint(p, "strong", [{ time: 1 }], project, size), p);
  assert.equal(
    snapDrawingPoint(p, "strong", bars, () => null, size),
    p,
  );
  assert.equal(
    snapDrawingPoint(p, "strong", bars, () => ({ x: 1, y: 101 }), size),
    p,
  );
});
