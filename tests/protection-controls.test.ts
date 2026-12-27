import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement, useRef, useState } from "react";
import PositionProtection from "../components/PositionProtection";
import ChartLineControls from "../components/ChartLineControls";
import {
  workingChartLines,
  withPositionProtectionPreview,
} from "../lib/chart-lines";
import { createLineDrag, type LinePreview } from "../lib/line-drag";
import {
  createGame,
  submitOrder,
  modifyProtection,
  advance,
  type Game,
} from "../lib/engine";
import { CHART_THEMES } from "../lib/theme";

test("long and short positions can cancel and restore exits from chart/sidebar controls and correct invalid prices", async () => {
  const dom = new JSDOM('<div id="app"></div>', { url: "http://localhost" });
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("app")!);
  let latest: Game;
  function Harness({ side }: { side: "long" | "short" }) {
    const [game, setGame] = useState(() =>
      submitOrder(createGame(100, 1), {
        side,
        type: "market",
        entry: 100,
        sl: side === "long" ? 95 : 105,
        tp: side === "long" ? 110 : 90,
        leverage: 10,
        risk: 1,
      }),
    );
    latest = game;
    const [sl, setSL] = useState(String(game.position!.sl));
    const [tp, setTP] = useState(String(game.position!.tp));
    const commit = (next: Game) => {
      setGame(next);
      setSL(next.position!.sl === null ? "" : String(next.position!.sl));
      setTP(next.position!.tp === null ? "" : String(next.position!.tp));
    };
    const add = (kind: "sl" | "tp") =>
      dom.window.document
        .querySelector<HTMLInputElement>(
          `input[aria-label="Position ${kind.toUpperCase()}"]`,
        )!
        .focus();
    const [preview, setPreview] = useState<LinePreview | null>(null);
    const gameRef = useRef(game);
    gameRef.current = game;
    const rollback = useRef<(() => void) | null>(null);
    const [drag] = useState(() =>
      createLineDrag({
        toPrice: (y) => 200 - y,
        start: () => {},
        preview: (line) => {
          (line.id === "position-sl" ? setSL : setTP)(String(line.price));
          setPreview(line);
        },
        commit: (line) => {
          const current = gameRef.current;
          try {
            commit(
              modifyProtection(
                current,
                line.id === "position-sl" ? line.price : current.position!.sl,
                line.id === "position-tp" ? line.price : current.position!.tp,
              ),
            );
          } catch {
            setSL(
              current.position!.sl === null ? "" : String(current.position!.sl),
            );
            setTP(
              current.position!.tp === null ? "" : String(current.position!.tp),
            );
          }
        },
        finish: () => setPreview(null),
      }),
    );
    const launch = (kind: "sl" | "tp", y: number) => {
      if (drag.active || game.position![kind] !== null) return;
      const original = kind === "sl" ? sl : tp;
      rollback.current = () => (kind === "sl" ? setSL : setTP)(original);
      drag.begin(`position-${kind}`, game.position!.entry, y, 100, 3, true);
    };
    const finish = (cancel = false) => {
      const unplaced = drag.active?.hasPreview === false;
      drag.end(cancel);
      if (cancel || unplaced) rollback.current?.();
      rollback.current = null;
    };
    const cancel = (kind: "sl" | "tp") =>
      commit(
        modifyProtection(
          game,
          kind === "sl" ? null : game.position!.sl,
          kind === "tp" ? null : game.position!.tp,
        ),
      );
    return createElement(
      "div",
      {
        onPointerMove: (e: { clientY: number }) => drag.move(e.clientY),
        onPointerUp: () => finish(),
        onKeyDown: (e: { key: string }) => {
          if (e.key === "Escape") finish(true);
        },
      },
      createElement(PositionProtection, {
        position: game.position!,
        last: game.last,
        sl,
        tp,
        disabled: false,
        onSL: setSL,
        onTP: setTP,
        onAdd: add,
        onCancel: cancel,
        onApply: (s, t) => commit(modifyProtection(game, s, t)),
      }),
      ...withPositionProtectionPreview(
        workingChartLines(game, CHART_THEMES.dark),
        preview,
        CHART_THEMES.dark,
      )
        .filter((line) => line.cancelLabel || line.addProtection?.length)
        .map((line) =>
          createElement(ChartLineControls, {
            key: line.id,
            line,
            preview,
            toCoordinate: () => 100,
            paneHeight: 600,
            axisWidth: 82,
            onAdd: add,
            onPositionProtectionDrag: (kind, e) => launch(kind, e.clientY),
            onCancel: () => cancel(line.id === "position-sl" ? "sl" : "tp"),
          }),
        ),
    );
  }
  const doc = dom.window.document;
  const click = (text: string) => {
    const button = [...doc.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === text,
    )!;
    assert.ok(button, `Missing ${text} button`);
    act(() => button.click());
  };
  const clickLabel = (label: string) =>
    act(() => {
      const button = doc.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      )!;
      assert.ok(button, `Missing ${label} button`);
      button.click();
    });
  const type = (kind: string, value: string) =>
    act(() => {
      const input = doc.querySelector<HTMLInputElement>(
        `input[aria-label="Position ${kind}"]`,
      )!;
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  try {
    for (const side of ["long", "short"] as const) {
      act(() => root.render(createElement(Harness, { key: side, side })));
      const initialQty = latest!.position!.qty;
      const group = doc.querySelector(
        '.chart-line-controls[aria-label^="POSITION TP"]',
      )!;
      assert.equal(group.children[0].className, "chart-control-label");
      assert.equal(group.children[1].tagName, "BUTTON");
      assert.equal(group.children[0].querySelector("button"), null);
      click("Cancel SL");
      clickLabel("Cancel position take profit");
      assert.equal(latest!.position!.sl, null);
      assert.equal(latest!.position!.tp, null);
      const handle = (kind: "sl" | "tp") =>
        doc.querySelector<HTMLButtonElement>(
          `[aria-label="Add position ${kind === "sl" ? "stop loss" : "take profit"}"]`,
        )!;
      const avg = () =>
        doc.querySelector(`[aria-label^="POSITION ${side.toUpperCase()}"]`)!;
      assert.deepEqual(
        [...avg().children].map((el) =>
          el.classList.contains("chart-control-pnl")
            ? "P&L"
            : el.classList.contains("chart-control-label")
              ? "POSITION"
              : el.textContent,
        ),
        ["TP", "SL", "P&L", "POSITION", "×"],
      );
      const pointer = (target: Element, event: string, y: number) =>
        act(() =>
          target.dispatchEvent(
            new dom.window.MouseEvent(event, {
              bubbles: true,
              cancelable: true,
              button: 0,
              clientY: y,
            }),
          ),
        );
      const dragPrice = (kind: "sl" | "tp", price: number) => {
        pointer(handle(kind), "pointerdown", 100);
        pointer(avg(), "pointermove", 200 - price);
      };
      clickLabel("Add position stop loss");
      assert.equal(latest!.position!.sl, null);
      assert.equal(
        doc.activeElement?.getAttribute("aria-label"),
        "Position SL",
      );
      click("Add TP");
      assert.equal(latest!.position!.tp, null);
      assert.equal(
        doc.activeElement?.getAttribute("aria-label"),
        "Position TP",
      );
      pointer(handle("sl"), "pointerdown", 100);
      pointer(avg(), "pointerup", 100);
      assert.equal(latest!.position!.sl, null, "tap does not create an exit");
      dragPrice("sl", side === "long" ? 95 : 105);
      assert.equal(
        latest!.position!.sl,
        null,
        "preview never modifies the position",
      );
      assert.match(
        doc.querySelector('[aria-label="POSITION SL"]')!.textContent!,
        /SL −\$/,
      );
      assert.ok(handle("sl"));
      act(() =>
        avg().dispatchEvent(
          new dom.window.KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
          }),
        ),
      );
      assert.equal(latest!.position!.sl, null);
      assert.equal(doc.querySelector('[aria-label="POSITION SL"]'), null);
      const invalid = side === "long" ? 105 : 95;
      dragPrice("sl", invalid);
      pointer(avg(), "pointerup", 200 - invalid);
      assert.equal(
        latest!.position!.sl,
        null,
        "wrong-side stop must not commit",
      );
      const slPrice = side === "long" ? 95 : 105;
      dragPrice("sl", slPrice);
      pointer(avg(), "pointerup", 200 - slPrice);
      assert.equal(latest!.position!.sl, slPrice);
      const tpPrice = side === "long" ? 110 : 90;
      dragPrice("tp", tpPrice);
      assert.equal(latest!.position!.tp, null);
      pointer(avg(), "pointerup", 200 - tpPrice);
      assert.equal(latest!.position!.tp, tpPrice);
      assert.equal(latest!.position!.qty, initialQty);
      assert.equal(
        doc.querySelector('[aria-label="Add position stop loss"]'),
        null,
      );
      click("Cancel SL");
      click("Cancel TP");
      type("SL", side === "long" ? "105" : "95");
      type("TP", side === "long" ? "95" : "105");
      assert.equal(doc.querySelectorAll('[role="alert"]').length, 2);
      assert.equal(
        [...doc.querySelectorAll<HTMLButtonElement>("button")].find(
          (b) => b.textContent === "Update protection",
        )!.disabled,
        true,
      );
      type("SL", side === "long" ? "95" : "105");
      type("TP", side === "long" ? "110" : "90");
      assert.equal(doc.querySelectorAll('[role="alert"]').length, 0);
      click("Update protection");
      assert.equal(latest!.position!.sl, side === "long" ? 95 : 105);
      assert.equal(latest!.position!.tp, side === "long" ? 110 : 90);
      type("SL", "");
      click("Update protection");
      assert.equal(latest!.position!.sl, null);
      assert.equal(latest!.position!.tp, side === "long" ? 110 : 90);
    }
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("explicit position exit prices validate against the latest market, preserve the other exit, and never submit a new entry", () => {
  for (const side of ["long", "short"] as const) {
    let g = submitOrder(createGame(100, 1), {
      side,
      type: "market",
      entry: 100,
      sl: side === "long" ? 95 : 105,
      tp: null,
      risk: 1,
      leverage: 10,
    });
    g = modifyProtection(g, null, null);
    g = advance(g, {
      time: 2,
      open: 100,
      high: 103,
      low: 97,
      close: side === "long" ? 102 : 98,
    });
    const snapshot = structuredClone(g);
    const slPrice = side === "long" ? 100.25 : 99.75;
    const tpPrice = side === "long" ? 104 : 96;
    assert.throws(() => modifyProtection(g, g.last, null));
    const sl = modifyProtection(g, slPrice, null);
    assert.equal(sl.position!.sl, slPrice);
    const tp = modifyProtection(sl, sl.position!.sl, tpPrice);
    assert.equal(tp.position!.sl, slPrice);
    assert.equal(tp.position!.tp, tpPrice);
    assert.equal(tp.position!.qty, g.position!.qty);
    assert.equal(tp.fills.length, g.fills.length);
    assert.deepEqual(g, snapshot);
  }
});
