import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chartOrderChoices,
  orderDraft,
  reverseDraftOrder,
} from "../lib/order-ticket";
import { createGame, submitOrder } from "../lib/engine";
test("above-market context actions match sell limit, buy stop, and buy stop-limit", () => {
  assert.deepEqual(
    chartOrderChoices(101, 100).map(({ side, type }) => ({ side, type })),
    [
      { side: "short", type: "limit" },
      { side: "long", type: "stop" },
      { side: "long", type: "stop-limit" },
    ],
  );
});
test("below-market context actions invert direction and prepare valid tickets without submitting", () => {
  const game = createGame(100, 1);
  const choices = chartOrderChoices(99, 100);
  assert.deepEqual(
    choices.map(({ side, type }) => ({ side, type })),
    [
      { side: "long", type: "limit" },
      { side: "short", type: "stop" },
      { side: "short", type: "stop-limit" },
    ],
  );
  for (const choice of choices) {
    const draft = orderDraft(choice.side, choice.type, 99);
    assert.equal(draft.entry, 99);
    assert.equal(draft.sl, null);
    assert.equal(draft.tp, null);
    assert.throws(() =>
      submitOrder(game, { ...draft, sl: 0, risk: 1, leverage: 10 }),
    );
    assert.doesNotThrow(() =>
      submitOrder(game, {
        ...draft,
        sl: choice.side === "long" ? 98.505 : 99.495,
        risk: 1,
        leverage: 10,
      }),
    );
  }
  assert.equal(game.orders.length, 0);
  assert.equal(game.trades.length, 0);
  assert.equal(game.position, null);
});
test("context drafts retain the precise clicked level and risk sizing uses their executable limit", () => {
  const draft = orderDraft("long", "stop-limit", 101.123456);
  assert.equal(draft.entry, 101.123456);
  assert.equal(draft.limit, 101.123556);
  const sl = 100.5;
  const placed = submitOrder(createGame(100, 1), {
    ...draft,
    sl,
    risk: 1,
    leverage: 10,
  });
  assert.ok(Math.abs(placed.orders[0].qty * (draft.limit! - sl) - 100) < 1e-7);
});
test("stops are disabled at the current price while the limit ticket remains valid", () => {
  const choices = chartOrderChoices(100, 100);
  assert.equal(choices[1].disabled, true);
  assert.equal(choices[2].disabled, true);
  assert.doesNotThrow(() =>
    submitOrder(createGame(100, 1), {
      ...orderDraft(choices[0].side, "limit", 100),
      sl: choices[0].side === "long" ? 99 : 101,
      risk: 1,
      leverage: 10,
    }),
  );
});

test("fully crossed protection reverses both sides at the same entry into an executable order type", () => {
  for (const [side, type, entry, expected] of [
    ["long", "stop", 101, "limit"],
    ["long", "stop-limit", 101, "limit"],
    ["long", "limit", 99, "stop"],
    ["short", "stop", 99, "limit"],
    ["short", "stop-limit", 99, "limit"],
    ["short", "limit", 101, "stop"],
    ["long", "limit", 100, "limit"],
    ["short", "limit", 100, "limit"],
    ["long", "market", 100, "market"],
    ["short", "market", 100, "market"],
  ] as const) {
    const d = side === "long" ? 1 : -1;
    const draft = {
      side,
      type,
      entry,
      last: 100,
      sl: entry + 2 * d,
      tp: entry - 4 * d,
      visible: { sl: true, tp: true },
    };
    const next = reverseDraftOrder(draft)!;
    assert.deepEqual(next, {
      side: side === "long" ? "short" : "long",
      type: expected,
    });
    const game = createGame(100, 1);
    const placed = submitOrder(game, {
      ...draft,
      ...next,
      risk: 0.5,
      leverage: 10,
    });
    assert.equal(
      game.orders.length,
      0,
      "preparing or testing a draft never submits the original game",
    );
    const result = expected === "market" ? placed.position! : placed.orders[0];
    assert.equal(result.side, next.side);
    assert.equal(result.sl, draft.sl);
    assert.equal(result.tp, draft.tp);
    if (expected !== "market") assert.equal(result.entry, entry);
  }
});

test("incomplete, invalid, same-direction and too-tight market brackets never reverse", () => {
  const draft = {
    side: "long" as const,
    type: "stop" as const,
    entry: 101,
    last: 100,
    sl: 103,
    tp: 99,
    visible: { sl: true, tp: true },
  };
  for (const override of [
    { visible: { sl: true, tp: false } },
    { visible: { sl: false, tp: true } },
    { sl: 99 },
    { tp: 103 },
    { sl: 101 },
    { tp: 101 },
    { sl: 99, tp: 103 },
    { tp: null },
    { tp: 0 },
    { sl: NaN },
    { last: NaN },
  ])
    assert.equal(reverseDraftOrder({ ...draft, ...override }), null);
  assert.equal(
    reverseDraftOrder({
      ...draft,
      type: "market",
      entry: 100,
      sl: 100.01,
      tp: 99.999,
    }),
    null,
  );
});
