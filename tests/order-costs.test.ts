import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  breakevenPrice,
  closePosition,
  createGame,
  FEE,
  slip,
  submitOrder,
  type OrderType,
  type Side,
} from "../lib/engine";
import { estimateOrderCosts } from "../lib/order-ticket";
import { workingChartLines } from "../lib/chart-lines";
import { CHART_THEMES } from "../lib/theme";

const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

for (const side of ["long", "short"] as const) {
  test(`cost estimate for a ${side} market entry matches the actual no-gap stop exit`, () => {
    const sl = side === "long" ? 99.5 : 100.5;
    const g = submitOrder(createGame(100, 1), {
      side,
      type: "market",
      entry: 100,
      sl,
      tp: null,
      risk: 1,
      leverage: 10,
    });
    const p = g.position!;
    const costs = estimateOrderCosts(side, "market", p.entry, sl, p.qty)!;
    const stopped = advance(g, {
      time: 2,
      open: 100,
      high: Math.max(100, sl),
      low: Math.min(100, sl),
      close: sl,
    });
    const trade = stopped.trades[0];
    assert.equal(trade.reason, "Stop loss");
    near(costs.fee, trade.fees);
    near(costs.loss, -trade.net);
    near(p.qty * Math.abs(p.entry - sl), 100);
    assert.ok(costs.loss > 100);
  });

  test(`stop market cost estimate for ${side} includes entry and exit slippage`, () => {
    const entry = side === "long" ? 101 : 99;
    const sl = side === "long" ? 100.5 : 99.5;
    const qty = 100 / Math.abs(entry - sl);
    const g = submitOrder(createGame(100, 1), {
      side,
      type: "stop",
      entry,
      sl,
      tp: null,
      risk: 1,
      leverage: 10,
    });
    const costs = estimateOrderCosts(side, "stop", entry, sl, qty)!;
    const stopped = advance(g, {
      time: 2,
      open: 100,
      high: Math.max(100, entry),
      low: Math.min(100, entry),
      close: entry,
    });
    const trade = stopped.trades[0];
    assert.equal(trade.reason, "Stop loss");
    near(costs.fee, trade.fees);
    near(costs.loss, -trade.net);
  });

  test(`gray ${side} breakeven line tracks the remaining trade and disappears when flat`, () => {
    const d = side === "long" ? 1 : -1;
    const input = {
      side,
      type: "market" as const,
      entry: 100,
      sl: 100 - d * 5,
      tp: null,
      risk: 1,
      leverage: 10,
    };
    let g = submitOrder(createGame(100, 1), input);
    const first = breakevenPrice(g.position!)!;
    assert.ok((first - g.position!.entry) * d > 0);
    const atFirst = closePosition({ ...g, last: first });
    near(atFirst.trades[0].net, 0);
    // Add to the position at a new price, then take a profitable partial exit.
    g = submitOrder({ ...g, last: 100 + d }, input);
    const added = breakevenPrice(g.position!)!;
    assert.notEqual(added, first);
    g = closePosition({ ...g, last: 100 + d * 2 }, 0.25);
    const updated = breakevenPrice(g.position!)!;
    assert.ok((updated - added) * d < 0);
    for (const palette of Object.values(CHART_THEMES)) {
      const line = workingChartLines(g, palette).find(
        (l) => l.id === "position-breakeven",
      )!;
      assert.equal(line.price, updated);
      assert.equal(line.color, palette.breakeven);
      assert.match(line.title, /BREAKEVEN/);
      assert.equal(line.draggable, undefined);
      assert.equal(line.cancelLabel, undefined);
    }
    const closed = closePosition({ ...g, last: updated });
    near(closed.trades[0].net, 0);
    assert.equal(
      workingChartLines(closed, CHART_THEMES.dark).find(
        (l) => l.id === "position-breakeven",
      ),
      undefined,
    );
  });
}

test("limit and stop-limit estimates use their sizing price without entry slippage", () => {
  for (const type of ["limit", "stop-limit"] as const) {
    for (const side of ["long", "short"] as const) {
      const sl = side === "long" ? 99 : 101;
      const costs = estimateOrderCosts(side, type, 100, sl, 50)!;
      const exit = slip(sl, side === "long" ? "short" : "long");
      near(costs.fee, 50 * (100 + exit) * FEE);
      near(costs.loss, 50 * Math.abs(100 - exit) + costs.fee);
    }
  }
});

test("incomplete or wrong-side order data has no cost estimate", () => {
  const cases: [Side, OrderType, number, number, number][] = [
    ["long", "market", 100, 0, 10],
    ["short", "stop", 100, 99, 10],
    ["long", "limit", 0, 98, 10],
    ["long", "stop-limit", 100, 101, 10],
    ["long", "market", 100, 99, 0],
    ["long", "market", NaN, 99, 10],
    ["long", "market", 100, 99, Infinity],
  ];
  for (const args of cases) assert.equal(estimateOrderCosts(...args), null);
  const g = submitOrder(createGame(100, 1), {
    side: "long",
    type: "market",
    entry: 100,
    sl: 95,
    tp: null,
    risk: 1,
    leverage: 10,
  });
  assert.equal(breakevenPrice({ ...g.position!, qty: 0 }), null);
});

test("tightening the stop increases fees and estimated total loss at constant price risk", () => {
  const risk = 50;
  const price = 100;
  const wide = estimateOrderCosts("long", "limit", price, 99, risk / 1)!;
  const tight = estimateOrderCosts("long", "limit", price, 99.9, risk / 0.1)!;
  assert.ok(tight.fee > wide.fee);
  assert.ok(tight.loss > wide.loss);
});
