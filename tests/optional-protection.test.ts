import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import ChartLineControls from "../components/ChartLineControls";
import {
  draftChartLines,
  estimateDraftProtectionPnl,
  hiddenDraftProtection,
  isVisibleChartLine,
  workingChartLines,
} from "../lib/chart-lines";
import {
  advance,
  closePosition,
  createGame,
  liquidationPrice,
  modifyProtection,
  slip,
  submitOrder,
  type OrderInput,
} from "../lib/engine";
import { canSubmitDraftProtection } from "../lib/order-ticket";
import { CHART_THEMES } from "../lib/theme";

const palette = CHART_THEMES.dark;
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

for (const side of ["long", "short"] as const) {
  for (const type of ["market", "limit", "stop", "stop-limit"] as const) {
    test(`${side} ${type}: optional SL submits from both ticket and chart with explicit margin sizing and no fake protection`, () => {
      const d = side === "long" ? 1 : -1;
      const entry =
        type === "market" ? 100 : type === "limit" ? 100 - d : 100 + d;
      const limit = type === "stop-limit" ? entry + d * 0.1 : undefined;
      const plannedEntry =
        type === "market" ? slip(100, side) : (limit ?? entry);
      const input: OrderInput = {
        side,
        type,
        entry,
        limit,
        sl: null,
        tp: null,
        risk: 1,
        leverage: 5,
        marginPercent: 2,
      };
      const balance = 10000;
      const marginNotional = 1000;
      const qty = marginNotional / plannedEntry;
      const setup = {
        side,
        type,
        entry,
        plannedEntry,
        stopLoss: null,
        takeProfit: null,
        riskAmount: 100,
        marginNotional,
        visible: hiddenDraftProtection,
      };
      const lines = draftChartLines(setup, palette);
      const draft = lines[0];
      assert.deepEqual(
        lines.filter(isVisibleChartLine).map((l) => l.id),
        ["draft-entry"],
      );
      assert.equal(draft.submitDisabled, false);
      assert.equal(draft.plannedRatio, null);
      const dom = new JSDOM(
        renderToStaticMarkup(
          createElement(ChartLineControls, {
            line: draft,
            preview: null,
            toCoordinate: () => 100,
            paneHeight: 300,
            axisWidth: 80,
            onCancel: () => {},
            onAdd: () => {},
            onConfirm: () => {},
            onDraftProtectionDrag: () => {},
          }),
        ),
      );
      try {
        assert.equal(
          dom.window.document.querySelector<HTMLButtonElement>(
            ".chart-order-confirm",
          )!.disabled,
          false,
        );
        assert.equal(
          dom.window.document.querySelector(".chart-control-ratio"),
          null,
        );
      } finally {
        dom.window.close();
      }
      let game = submitOrder(createGame(100, 1, balance), input);
      const placed = type === "market" ? game.position! : game.orders[0];
      assert.equal(placed.sl, null);
      assert.equal(placed.tp, null);
      assert.equal(placed.plannedRatio, null);
      near(placed.qty, qty);
      assert.ok(
        !workingChartLines(game, palette).some(
          (l) => l.id.endsWith("-sl") || l.id.endsWith("-tp"),
        ),
      );
      if (type !== "market") {
        game = advance(game, {
          time: 2,
          open: 100,
          high: 102,
          low: 98,
          close: 100,
        });
        assert.ok(game.position);
        assert.equal(game.orders.length, 0);
      }
      assert.equal(game.position!.sl, null);
      assert.equal(game.position!.tp, null);
      assert.deepEqual(
        workingChartLines(game, palette).find((l) => l.id === "position-entry")!
          .addProtection,
        ["tp", "sl"],
      );
      game = modifyProtection(game, 100 - d * 3, null);
      assert.equal(game.position!.sl, 100 - d * 3);
      near(game.position!.qty, qty);
      assert.equal(closePosition(game).trades.length, 1);

      const target = plannedEntry + d * 5;
      const tpLine = draftChartLines(
        { ...setup, takeProfit: target, visible: { sl: false, tp: true } },
        palette,
      ).find((l) => l.id === "draft-tp")!;
      const estimate = estimateDraftProtectionPnl(
        tpLine.draftProtection!,
        target,
      )!;
      assert.ok(estimate > 0);
      assert.equal(
        canSubmitDraftProtection(side, plannedEntry, null, target),
        true,
      );
      assert.equal(
        canSubmitDraftProtection(side, plannedEntry, null, plannedEntry - d),
        false,
      );
      const tpGame = submitOrder(createGame(100, 1, balance), {
        ...input,
        tp: target,
      });
      const done = advance(tpGame, {
        time: 2,
        open: limit ?? 100,
        high: Math.max(102, target + 0.1),
        low: Math.min(98, target - 0.1),
        close: 100,
      });
      assert.equal(done.trades[0].reason, "Take profit");
      near(done.trades[0].net, estimate);
    });
  }
}

test("no-stop margin allocation is validated; valid stops still use risk sizing", () => {
  const initial = createGame(100, 1);
  const input = {
    side: "long",
    type: "market",
    entry: 100,
    sl: null,
    tp: null,
    risk: 1,
    leverage: 5,
  } as const;
  const defaultSized = submitOrder(initial, input).position!;
  near((defaultSized.qty * defaultSized.entry) / 5, 100);
  for (const marginPercent of [0, -1, 101, NaN, Infinity])
    assert.throws(
      () => submitOrder(initial, { ...input, marginPercent }),
      /margin allocation/,
    );
  assert.throws(
    () => submitOrder(initial, { ...input, marginPercent: 100 }),
    /margin/,
  );
  assert.throws(() => submitOrder(initial, { ...input, sl: 0 }));
  assert.throws(() => submitOrder(initial, { ...input, sl: 101 }));
  assert.throws(() => submitOrder(initial, { ...input, tp: 99 }));
  const stopped = submitOrder(initial, {
    ...input,
    sl: 95,
    marginPercent: 10,
  }).position!;
  near(stopped.qty * (stopped.entry - 95), 100);
  const open = submitOrder(initial, { ...input, marginPercent: 60 });
  assert.equal(open.position!.sl, null);
  const liq = liquidationPrice(open)!;
  assert.ok(liq > 0);
  const done = advance(open, {
    time: 2,
    open: 100,
    high: 101,
    low: liq - 1,
    close: liq,
  });
  assert.equal(done.liquidated, true);
  assert.equal(done.trades[0].reason, "Liquidation");
  assert.equal(initial.position, null);
});
