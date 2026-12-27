import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import ChartLineControls from "../components/ChartLineControls";
import {
  estimateProtectionPnl,
  formatChartPnl,
  workingChartLines,
  type ChartLine,
} from "../lib/chart-lines";
import {
  closePosition,
  createGame,
  submitOrder,
  unrealized,
  type Game,
  type Side,
} from "../lib/engine";
import { CHART_THEMES } from "../lib/theme";
import type { LinePreview } from "../lib/line-drag";

test("chart actions confirm the selected side, show live P&L and close the entire position independently of dragging", () => {
  const dom = new JSDOM('<div id="app"></div>');
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  const doc = dom.window.document;
  const root = createRoot(doc.getElementById("app")!);
  let latest: Game;
  let dragStarts = 0;
  let submitted = 0;
  let canceled = 0;

  function Harness({
    side,
    mark,
    preview,
  }: {
    side: Side;
    mark: number;
    preview: LinePreview | null;
  }) {
    const [game, setGame] = useState(() => createGame(100, 1));
    const [ticket, setTicket] = useState(true);
    latest = { ...game, last: mark };
    const lines = workingChartLines(latest, CHART_THEMES.dark);
    if (ticket) {
      lines.push({
        id: "draft-entry",
        title: "TRIGGER",
        price: 100,
        color: "blue",
        draggable: true,
        cancelLabel: "Cancel order ticket",
        submitSide: side,
      });
    }
    const confirm = () => {
      submitted++;
      setGame(
        submitOrder(latest, {
          side,
          type: "market",
          entry: mark,
          sl: side === "long" ? 95 : 105,
          tp: side === "long" ? 110 : 90,
          risk: 1,
          leverage: 10,
        }),
      );
      setTicket(false);
    };
    const cancel = (line: ChartLine) => {
      if (line.id === "position-entry") {
        setGame(closePosition(latest));
      } else {
        canceled++;
        setTicket(false);
      }
    };
    return createElement(
      "div",
      {},
      ...lines
        .filter((line) => line.cancelLabel || line.addProtection?.length)
        .map((line) =>
          createElement(ChartLineControls, {
            key: line.id,
            line,
            preview,
            toCoordinate: (p) => 200 - p,
            paneHeight: 300,
            axisWidth: 80,
            onCancel: () => cancel(line),
            onConfirm: confirm,
            onAdd: () => {},
            onDragStart: () => {
              dragStarts++;
            },
          }),
        ),
    );
  }
  const render = (side: Side, mark = 100, preview: LinePreview | null = null) =>
    act(() =>
      root.render(createElement(Harness, { key: side, side, mark, preview })),
    );
  const button = (label: string) =>
    doc.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const click = (label: string) =>
    act(() => {
      const b = button(label);
      assert.ok(b, label);
      b.dispatchEvent(
        new dom.window.MouseEvent("pointerdown", { bubbles: true, button: 0 }),
      );
      b.click();
    });

  try {
    for (const side of ["long", "short"] as const) {
      const action = side === "long" ? "buy" : "sell";
      render(side);
      assert.equal(
        button(`Confirm ${action} order`).textContent,
        side === "long" ? "Buy" : "Sell",
      );
      assert.equal(doc.querySelector(".chart-control-pnl"), null);
      render(side, 100, { id: "draft-entry", price: 101 });
      assert.equal(button(`Confirm ${action} order`).disabled, true);
      render(side);
      click(`Confirm ${action} order`);
      assert.equal(latest!.position!.side, side);
      assert.equal(doc.querySelector(".chart-order-confirm"), null);
      assert.ok(
        button("Close entire position"),
        "Close is present even with both protections set",
      );
      const d = side === "long" ? 1 : -1;
      render(side, 100 + d * 2);
      const pnl = doc.querySelector(".chart-control-pnl")!;
      assert.equal(pnl.textContent, formatChartPnl(unrealized(latest!)));
      assert.ok(pnl.classList.contains("positive"));
      render(side, 100 - d);
      assert.ok(
        doc.querySelector(".chart-control-pnl")!.classList.contains("negative"),
      );
      const target = 100 + d * 8;
      render(side, 100 - d, { id: "position-tp", price: target });
      const tp = button("Drag POSITION TP label");
      assert.equal(
        tp.textContent,
        `TP ${formatChartPnl(estimateProtectionPnl(latest!.position!, "tp", target))}`,
      );
      assert.equal(
        latest!.position!.tp,
        100 + d * 10,
        "Preview leaves engine unchanged",
      );
      assert.equal(
        button("Drag POSITION SL label").textContent,
        `SL ${formatChartPnl(estimateProtectionPnl(latest!.position!, "sl", latest!.position!.sl!))}`,
      );
      render(side);
      click("Close entire position");
      assert.equal(latest!.position, null);
      assert.equal(latest!.trades.length, 1);
      assert.equal(latest!.trades[0].reason, "Manual close");
      assert.equal(doc.querySelector(".chart-control-pnl"), null);
    }
    assert.equal(submitted, 2);
    assert.equal(canceled, 0);
    assert.equal(dragStarts, 0, "Action buttons never begin a price drag");
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
