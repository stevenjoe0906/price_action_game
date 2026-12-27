import { test } from "node:test";
import assert from "node:assert/strict";
import {
  drawingHistory,
  emptyDrawings,
  measure,
  moveDrawing,
  rayEnd,
  type Drawing,
} from "../lib/drawings";
const drawing: Drawing = {
  id: "1",
  kind: "trend",
  color: "blue",
  from: { logical: 10, price: 100 },
  to: { logical: 20, price: 110 },
};
test("percentage measurements preserve market meaning after price normalization", () => {
  const real = measure(
    { logical: 10, price: 50000 },
    { logical: 22, price: 52500 },
  );
  const normalized = measure(
    { logical: 10, price: 100 },
    { logical: 22, price: 105 },
  );
  assert.equal(real.percent, 5);
  assert.equal(normalized.percent, real.percent);
  assert.equal(normalized.bars, 12);
  assert.equal(measure(drawing.to, drawing.from).percent.toFixed(2), "-9.09");
});
test("moving annotations preserves their price range and duration", () => {
  const moved = moveDrawing(
    drawing,
    { logical: 0, price: 100 },
    { logical: 7, price: 105 },
  );
  assert.deepEqual(moved.from, { logical: 17, price: 105 });
  assert.deepEqual(moved.to, { logical: 27, price: 115 });
  assert.equal(drawing.from.price, 100);
});
test("undo and redo cover creation, edits, deletion, and clearing without changing saved snapshots", () => {
  const added = drawingHistory(emptyDrawings, { type: "add", drawing });
  const moved = { ...drawing, to: { logical: 30, price: 120 } };
  const edited = drawingHistory(added, { type: "update", drawing: moved });
  const undone = drawingHistory(edited, { type: "undo" });
  assert.deepEqual(undone.present, [drawing]);
  assert.deepEqual(drawingHistory(undone, { type: "redo" }).present, [moved]);
  const removed = drawingHistory(edited, { type: "remove", id: "1" });
  assert.equal(removed.present.length, 0);
  assert.deepEqual(drawingHistory(removed, { type: "undo" }).present, [moved]);
  const cleared = drawingHistory(edited, { type: "clear" });
  assert.deepEqual(drawingHistory(cleared, { type: "undo" }).present, [moved]);
  assert.deepEqual(added.present, [drawing]);
});
test("a fresh annotation after undo clears redo history", () => {
  let state = drawingHistory(emptyDrawings, { type: "add", drawing });
  state = drawingHistory(state, { type: "undo" });
  state = drawingHistory(state, {
    type: "add",
    drawing: { ...drawing, id: "2" },
  });
  assert.equal(state.future.length, 0);
  assert.equal(drawingHistory(state, { type: "redo" }), state);
});
test("rays extend to viewport edges in both directions without changing their anchors", () => {
  assert.deepEqual(rayEnd({ x: 10, y: 10 }, { x: 20, y: 20 }, 100, 60), {
    x: 60,
    y: 60,
  });
  assert.deepEqual(rayEnd({ x: 50, y: 30 }, { x: 30, y: 30 }, 100, 60), {
    x: 0,
    y: 30,
  });
  assert.deepEqual(rayEnd({ x: 20, y: 10 }, { x: 20, y: 10 }, 100, 60), {
    x: 20,
    y: 10,
  });
});

test("Fibonacci retracement follows both anchor directions and moves/scales with the drawing", async () => {
  const { fibonacciLevels } = await import("../lib/drawings");
  const a = { logical: 10, price: 100 },
    b = { logical: 20, price: 120 };
  const levels = fibonacciLevels(a, b);
  assert.deepEqual(
    levels.map((l) => l.level),
    [0, 0.5, 1, 1.5, 2],
  );
  assert.deepEqual(
    levels.map((l) => l.price),
    [100, 110, 120, 130, 140],
  );
  const reversed = fibonacciLevels(b, a);
  assert.deepEqual(
    reversed.map((l) => l.price),
    [120, 110, 100, 90, 80],
  );
  const moved = moveDrawing({ ...drawing, kind: "fib", from: a, to: b }, a, {
    logical: 15,
    price: 110,
  });
  fibonacciLevels(moved.from, moved.to).forEach((level, i) =>
    assert.equal(level.price, levels[i].price + 10),
  );
  const scaled = fibonacciLevels(
    { ...a, price: a.price / 2 },
    { ...b, price: b.price / 2 },
  );
  scaled.forEach((level, i) => assert.equal(level.price, levels[i].price / 2));
});

test("trend-based extension projects equal bullish and bearish legs from C and translates all anchors", async () => {
  const { fibonacciExtensionLevels } = await import("../lib/drawings");
  const a = { logical: 10, price: 100 },
    b = { logical: 20, price: 120 },
    c = { logical: 30, price: 110 };
  assert.deepEqual(fibonacciExtensionLevels(a, b, c), [
    { level: 0, price: 110 },
    { level: 1, price: 130 },
  ]);
  assert.deepEqual(fibonacciExtensionLevels(b, a, c), [
    { level: 0, price: 110 },
    { level: 1, price: 90 },
  ]);
  assert.deepEqual(
    fibonacciExtensionLevels(a, a, c).map((l) => l.price),
    [110, 110],
  );
  const extension: Drawing = {
    ...drawing,
    kind: "fib-extension",
    from: a,
    to: b,
    third: c,
  };
  const moved = moveDrawing(extension, a, { logical: 15, price: 105 });
  assert.deepEqual(moved.third, { logical: 35, price: 115 });
  assert.deepEqual(extension.third, c);
  assert.deepEqual(
    fibonacciExtensionLevels(moved.from, moved.to, moved.third!).map(
      (l) => l.price,
    ),
    [115, 135],
  );
  assert.deepEqual(
    fibonacciExtensionLevels(
      { ...a, price: a.price * 2 },
      { ...b, price: b.price * 2 },
      { ...c, price: c.price * 2 },
    ).map((l) => l.price),
    [220, 260],
  );
});

test("Gann Box levels divide the signed price swing into four equal intervals", async () => {
  const { gannBoxLevels, GANN_BOX_LEVELS } = await import("../lib/drawings");
  const a = { logical: 10, price: 120 };
  const b = { logical: 25, price: 100 };
  assert.deepEqual(GANN_BOX_LEVELS, [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(
    gannBoxLevels(a, b).map((level) => level.price),
    [120, 115, 110, 105, 100],
  );
  assert.deepEqual(
    gannBoxLevels(b, a).map((level) => level.price),
    [100, 105, 110, 115, 120],
  );
  assert.deepEqual(
    gannBoxLevels(a, { ...b, logical: -5 }),
    gannBoxLevels(a, b),
  );
  const box: Drawing = { ...drawing, kind: "gann-box", from: a, to: b };
  const moved = moveDrawing(box, a, { logical: 15, price: 125 });
  assert.deepEqual(
    gannBoxLevels(moved.from, moved.to).map((level) => level.price),
    [125, 120, 115, 110, 105],
  );
  assert.deepEqual(
    gannBoxLevels({ ...a, price: 60 }, { ...b, price: 50 }).map(
      (level) => level.price,
    ),
    [60, 57.5, 55, 52.5, 50],
  );
});

test("each Gann Box corner can resize independently while the diagonal opposite corner is fixed", async () => {
  const { GANN_BOX_HANDLES, drawingHandlePoint, resizeDrawingHandle } =
    await import("../lib/drawings");
  const box: Drawing = {
    ...drawing,
    kind: "gann-box",
    from: { logical: 10, price: 110 },
    to: { logical: 20, price: 90 },
  };
  const opposite = ["to", "from", "to-x-from-y", "from-x-to-y"] as const;
  const target = { logical: 32, price: 80 };
  for (const [i, handle] of GANN_BOX_HANDLES.entries()) {
    const resized = resizeDrawingHandle(box, handle, target);
    assert.deepEqual(drawingHandlePoint(resized, handle), target);
    assert.deepEqual(
      drawingHandlePoint(resized, opposite[i]),
      drawingHandlePoint(box, opposite[i]),
    );
  }
  assert.deepEqual(box.from, { logical: 10, price: 110 });
  assert.deepEqual(box.to, { logical: 20, price: 90 });
});
