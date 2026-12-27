import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import ChartLineControls from "../components/ChartLineControls";
import {
  estimateDraftProtectionPnl,
  formatChartPnl,
  hasChartLineControls,
  type ChartLine,
  type DraftProtection,
} from "../lib/chart-lines";
import { estimateOrderCosts } from "../lib/order-ticket";
import { advance, createGame, slip, submitOrder } from "../lib/engine";
import type { LinePreview } from "../lib/line-drag";

const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

for (const side of ["long", "short"] as const) {
  for (const type of ["market", "limit", "stop", "stop-limit"] as const) {
    for (const kind of ["sl", "tp"] as const) {
      test(`draft ${side} ${type} ${kind} estimate equals standalone net trade at the modeled prices`, () => {
        const d = side === "long" ? 1 : -1;
        const entry =
          type === "market" ? 100 : type === "limit" ? 100 - d : 100 + d;
        const limit = type === "stop-limit" ? entry + d * 0.1 : undefined;
        const plannedEntry =
          type === "market" ? slip(entry, side) : (limit ?? entry);
        const sl = plannedEntry - d * 3;
        const tp = plannedEntry + d * 6;
        const riskAmount = 100;
        const draft = {
          kind,
          side,
          type,
          plannedEntry,
          stopLoss: sl,
          riskAmount,
        };
        const target = kind === "sl" ? sl : tp;
        const estimate = estimateDraftProtectionPnl(draft, target)!;
        assert.ok(Number.isFinite(estimate));
        if (kind === "sl")
          near(
            estimate,
            -estimateOrderCosts(
              side,
              type,
              plannedEntry,
              sl,
              riskAmount / Math.abs(plannedEntry - sl),
            )!.loss,
          );
        let game = submitOrder(createGame(100, 1), {
          side,
          type,
          entry,
          limit,
          sl,
          tp,
          risk: 1,
          leverage: 10,
        });
        if (type !== "market") {
          // For stop-limit, test the conservative modeled fill at the limit.
          const open = limit ?? entry;
          game = advance(game, {
            time: 2,
            open,
            high: open,
            low: open,
            close: open,
          });
        }
        assert.ok(game.position);
        game = advance(game, {
          time: game.time + 1,
          open: game.last,
          high: Math.max(game.last, target),
          low: Math.min(game.last, target),
          close: target,
        });
        assert.equal(
          game.trades[0].reason,
          kind === "sl" ? "Stop loss" : "Take profit",
        );
        near(estimate, game.trades[0].net);
      });
    }
  }
}

test("draft labels are draggable right-side controls and update from live SL/TP previews, risk and entry changes", () => {
  const base = {
    side: "long" as const,
    type: "limit" as const,
    plannedEntry: 100,
    stopLoss: 99,
    riskAmount: 50,
  };
  const makeLine = (
    kind: "sl" | "tp",
    changes: Partial<DraftProtection> = {},
  ): ChartLine => ({
    id: `draft-${kind}`,
    title: `ORDER ${kind.toUpperCase()}`,
    price: kind === "sl" ? 99 : 102,
    color: kind === "sl" ? "red" : "green",
    draggable: true,
    draftProtection: { ...base, kind, ...changes },
  });
  const label = (line: ChartLine, preview: LinePreview | null = null) => {
    assert.equal(
      hasChartLineControls(line),
      true,
      "use the right-side overlay rather than the native line title",
    );
    const markup = renderToStaticMarkup(
      createElement(ChartLineControls, {
        line,
        preview,
        toCoordinate: (p) => 200 - p,
        paneHeight: 300,
        axisWidth: 80,
        onCancel: () => {},
        onAdd: () => {},
        onDragStart: () => {},
      }),
    );
    const dom = new JSDOM(markup);
    try {
      const button = dom.window.document.querySelector(
        "button.chart-control-drag",
      )!;
      assert.equal(
        button.getAttribute("aria-label"),
        `Drag ${line.title} label`,
      );
      assert.equal(
        dom.window.document.querySelector(".chart-line-cancel"),
        null,
      );
      return button.textContent;
    } finally {
      dom.window.close();
    }
  };
  const sl = makeLine("sl");
  const tp = makeLine("tp");
  assert.match(label(tp)!, /^TP \+\$[\d,.]+$/);
  assert.match(label(sl)!, /^SL −\$[\d,.]+$/);
  const tpPreview = { id: "draft-tp", price: 103 };
  assert.equal(
    label(tp, tpPreview),
    `TP ${formatChartPnl(estimateDraftProtectionPnl(tp.draftProtection!, 103)!)}`,
  );
  assert.notEqual(label(tp, tpPreview), label(tp));
  const slPreview = { id: "draft-sl", price: 99.5 };
  assert.equal(
    label(sl, slPreview),
    `SL ${formatChartPnl(estimateDraftProtectionPnl(sl.draftProtection!, 99.5)!)}`,
  );
  assert.equal(
    label(tp, slPreview),
    `TP ${formatChartPnl(estimateDraftProtectionPnl(tp.draftProtection!, 102, 99.5)!)}`,
  );
  assert.notEqual(
    label(tp, slPreview),
    label(tp),
    "moving SL also changes TP estimate",
  );
  assert.notEqual(label(sl, slPreview), label(sl));
  assert.notEqual(label(makeLine("tp", { riskAmount: 100 })), label(tp));
  assert.notEqual(label(makeLine("tp", { plannedEntry: 100.5 })), label(tp));
  assert.equal(label(tp, { id: "draft-sl", price: 100 }), "TP —");
  assert.equal(label(sl, { id: "draft-sl", price: 101 }), "SL —");
  assert.equal(label(tp, { id: "draft-tp", price: 99 }), "TP —");
  assert.equal(label(makeLine("tp", { stopLoss: 0 })), "TP —");
  assert.equal(label(makeLine("tp", { riskAmount: 0 })), "TP —");
  assert.equal(
    hasChartLineControls({ ...tp, draftProtection: undefined }),
    false,
  );
});
