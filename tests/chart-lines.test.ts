import { test } from "node:test";
import assert from "node:assert/strict";
import {
  estimateProtectionPnl,
  orderLineWidth,
  workingChartLines,
  type ChartLine,
} from "../lib/chart-lines";
import { createLineDrag } from "../lib/line-drag";
import {
  advance,
  createGame,
  submitOrder,
  cancelOrder,
  modifyProtection,
  closePosition,
  finishChart,
  unrealized,
} from "../lib/engine";
import { CHART_THEMES } from "../lib/theme";
const palette = CHART_THEMES.dark;
const input = {
  side: "long" as const,
  type: "market" as const,
  entry: 100,
  sl: 95,
  tp: 110,
  risk: 1,
  leverage: 10,
};
test("every pending order has identified entry and bracket lines, including stop-limit prices", () => {
  let g = submitOrder(createGame(100, 1), {
    ...input,
    type: "limit",
    entry: 99,
    tp: 105,
  });
  g = submitOrder(g, {
    ...input,
    side: "short",
    type: "stop-limit",
    entry: 98,
    limit: 97.9999,
    sl: 102,
    tp: 90,
  });
  const lines = workingChartLines(g, palette);
  assert.equal(lines.length, 7);
  for (const order of g.orders) {
    const entry = lines.find((line) => line.id === `order-${order.id}-entry`)!;
    assert.equal(entry.price, order.entry);
    assert.ok(entry.cancelLabel!.includes(String(order.id)));
    assert.ok(entry.title.includes(order.qty.toFixed(3)));
    assert.equal(
      lines.find((line) => line.id === `order-${order.id}-sl`)!.price,
      order.sl,
    );
    assert.equal(
      lines.find((line) => line.id === `order-${order.id}-tp`)!.price,
      order.tp,
    );
  }
  const canceled = cancelOrder(g, g.orders[0].id);
  assert.equal(workingChartLines(canceled, palette).length, 4);
  assert.deepEqual(workingChartLines(finishChart(g), palette), []);
});
test("a position has one average-entry line; its removable protection follows the full remaining quantity", () => {
  let g = submitOrder(createGame(100, 1), input);
  g = submitOrder(g, { ...input, sl: 97, tp: 112 });
  g = closePosition(g, 0.25);
  let lines = workingChartLines(g, palette);
  assert.equal(lines.filter((line) => line.id === "position-entry").length, 1);
  assert.equal(lines[0].price, g.position!.entry);
  assert.match(lines[0].title, /POSITION LONG/);
  for (const line of lines.filter((line) => !line.protection))
    assert.ok(line.title.includes(g.position!.qty.toFixed(3)));
  assert.equal(lines[0].cancelLabel, "Close entire position");
  assert.equal(lines[0].unrealizedPnl, unrealized(g));
  assert.equal(
    lines.find((line) => line.id === "position-sl")!.title,
    "POSITION SL",
  );
  assert.equal(
    lines.find((line) => line.id === "position-tp")!.title,
    "POSITION TP",
  );
  assert.ok(lines.find((line) => line.id === "position-sl")!.cancelLabel);
  g = modifyProtection(g, null, 112);
  lines = workingChartLines(g, palette);
  assert.equal(
    lines.find((line) => line.id === "position-sl"),
    undefined,
  );
  assert.ok(lines.find((line) => line.id === "position-tp"));
  g = modifyProtection(g, 96, null);
  lines = workingChartLines(g, palette);
  assert.equal(lines.find((line) => line.id === "position-sl")!.price, 96);
  assert.equal(
    lines.find((line) => line.id === "position-tp"),
    undefined,
  );
  assert.deepEqual(workingChartLines(null, palette), []);
});

test("only the order line being dragged is thicker; release and cancel restore it", () => {
  const lines: ChartLine[] = [
    {
      id: "draft-entry",
      draggable: true,
      price: 100,
      title: "ENTRY",
      color: "blue",
    },
    {
      id: "draft-sl",
      draggable: true,
      price: 98,
      title: "ORDER SL",
      color: "red",
    },
    {
      id: "draft-tp",
      draggable: true,
      price: 104,
      title: "ORDER TP",
      color: "green",
    },
    ...workingChartLines(submitOrder(createGame(100, 1), input), palette),
  ];
  const drag = createLineDrag({
    toPrice: (y) => 200 - y,
    start: () => {},
    preview: () => {},
    commit: () => {},
    finish: () => {},
  });
  const widths = () =>
    lines.map((line) => orderLineWidth(line, drag.active?.id));
  const normal = lines.map(() => 1);
  assert.deepEqual(widths(), normal);
  for (const id of [
    "draft-entry",
    "draft-sl",
    "draft-tp",
    "position-sl",
    "position-tp",
  ]) {
    const line = lines.find((line) => line.id === id)!;
    for (const cancel of [false, true]) {
      drag.begin(id, line.price, 200 - line.price, 200 - line.price);
      const highlighted = lines.map((line) => (line.id === id ? 3 : 1));
      assert.deepEqual(widths(), highlighted);
      drag.move(200 - line.price + 5);
      assert.deepEqual(widths(), highlighted);
      drag.end(cancel);
      assert.deepEqual(widths(), normal);
    }
  }
  for (const line of lines.filter((line) => !line.draggable))
    assert.equal(orderLineWidth(line, line.id), 1);
});

for (const side of ["long", "short"] as const) {
  for (const kind of ["sl", "tp"] as const) {
    test(`position ${side} ${kind} estimate matches net trade P&L after a partial close`, () => {
      const d = side === "long" ? 1 : -1;
      let game = submitOrder(createGame(100, 1), {
        ...input,
        side,
        sl: 100 - d * 5,
        tp: 100 + d * 10,
      });
      game = closePosition({ ...game, last: 100 + d * 2 }, 0.25);
      const chartLines = workingChartLines(game, palette);
      const entry = chartLines.find((line) => line.id === "position-entry")!;
      const protection = chartLines.find(
        (line) => line.id === `position-${kind}`,
      )!;
      assert.equal(entry.unrealizedPnl, unrealized(game));
      assert.equal(protection.title, `POSITION ${kind.toUpperCase()}`);
      assert.equal(protection.protection!.position.qty, game.position!.qty);
      const estimate = estimateProtectionPnl(
        protection.protection!.position,
        kind,
        protection.price,
      );
      const closed = advance(game, {
        time: 2,
        open: game.last,
        high: Math.max(game.last, protection.price),
        low: Math.min(game.last, protection.price),
        close: protection.price,
      });
      assert.equal(closed.position, null);
      assert.equal(
        closed.trades[0].reason,
        kind === "sl" ? "Stop loss" : "Take profit",
      );
      assert.ok(Math.abs(estimate - closed.trades[0].net) < 1e-8);
      assert.equal(
        workingChartLines(closed, palette).some((line) =>
          line.id.startsWith("position-"),
        ),
        false,
      );
    });
  }
}
