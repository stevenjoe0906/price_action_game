import { test } from "node:test";
import assert from "node:assert/strict";
import {
  magnifierPlacement,
  magnifierCandles,
  magnifierEditPoint,
  MAGNIFIER_ZOOM,
} from "../lib/drawing-magnifier";
import type { Drawing } from "../lib/drawings";

test("touch magnifier fits the pane, avoids the finger and flips near its edges", () => {
  const pane = { width: 600, height: 400 };
  assert.deepEqual(magnifierPlacement(pane, { x: 300, y: 300 }), {
    left: 226,
    top: 128,
    size: 148,
  });
  assert.deepEqual(magnifierPlacement(pane, { x: 10, y: 20 }), {
    left: 8,
    top: 44,
    size: 148,
  });
  assert.deepEqual(magnifierPlacement(pane, { x: 590, y: 390 }), {
    left: 444,
    top: 218,
    size: 148,
  });
  assert.deepEqual(
    magnifierPlacement({ width: 600, height: 140 }, { x: 300, y: 70 }),
    {
      left: 324,
      top: 8,
      size: 124,
    },
  );
  assert.equal(
    magnifierPlacement({ width: 60, height: 50 }, { x: 20, y: 20 }),
    null,
  );
});

test("3× candle projection preserves exact wick coordinates and excludes unrevealed bars", () => {
  const candles = [
    { open: 100, high: 102, low: 98, close: 101 },
    { open: 101, high: 105, low: 100, close: 102 },
    { open: 102, high: 103, low: 99, close: 100 },
  ];
  const logicalAt = (x: number) => x / 10;
  const screen = ({ logical, price }: { logical: number; price: number }) => ({
    x: logical * 10,
    y: (110 - price) * 10,
  });
  const result = magnifierCandles(
    candles,
    { x: 20, y: 70 },
    148,
    logicalAt,
    screen,
  );
  assert.equal(MAGNIFIER_ZOOM, 3);
  assert.equal(result.length, 3);
  assert.deepEqual(result[2], {
    index: 2,
    x: 20,
    high: 70,
    low: 110,
    bodyTop: 80,
    bodyHeight: 20,
    width: 8,
    rising: false,
  });
  assert.deepEqual(
    magnifierCandles(candles, { x: 100, y: 70 }, 148, logicalAt, screen),
    [],
  );
});

test("magnifier follows Gann mixed corners and translated grab points", () => {
  const original: Drawing = {
    id: "1",
    kind: "gann-box",
    from: { logical: 10, price: 90 },
    to: { logical: 20, price: 100 },
    color: "blue",
  };
  const resized = {
    ...original,
    from: { logical: 12, price: 90 },
    to: { logical: 20, price: 105 },
  };
  const grab = { logical: 15, price: 95 };
  const pointer = { logical: 16, price: 97 };
  assert.deepEqual(
    magnifierEditPoint(original, resized, "from-x-to-y", grab, pointer),
    { logical: 12, price: 105 },
  );
  const moved = {
    ...original,
    from: { logical: 12, price: 93 },
    to: { logical: 22, price: 103 },
  };
  assert.deepEqual(magnifierEditPoint(original, moved, "move", grab, pointer), {
    logical: 17,
    price: 98,
  });
  assert.deepEqual(
    magnifierEditPoint(
      original,
      { ...moved, kind: "horizontal" },
      "move",
      grab,
      pointer,
    ),
    { logical: 16, price: 93 },
  );
  assert.deepEqual(
    magnifierEditPoint(
      original,
      { ...moved, kind: "vertical" },
      "move",
      grab,
      pointer,
    ),
    { logical: 12, price: 97 },
  );
});
