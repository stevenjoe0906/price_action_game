import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import ChartLineControls from "../components/ChartLineControls";
import {
  draftChartLines,
  draftProtectionLaunchPrice,
  hasChartLineControls,
  hiddenDraftProtection,
  isVisibleChartLine,
  type DraftProtectionKind,
} from "../lib/chart-lines";
import { createLineDrag, type LinePreview } from "../lib/line-drag";
import { CHART_THEMES } from "../lib/theme";

const palette = CHART_THEMES.dark;
test("draft brackets are hidden by default, ratio follows the sizing entry, and optional TP can be launched", () => {
  for (const side of ["long", "short"] as const) {
    for (const type of ["market", "limit", "stop", "stop-limit"] as const) {
      const d = side === "long" ? 1 : -1;
      const setup = {
        side,
        type,
        entry: 100,
        plannedEntry: 100.5,
        stopLoss: 100.5 - 2 * d,
        takeProfit: 100.5 + 6 * d,
        riskAmount: 50,
        visible: hiddenDraftProtection,
      };
      const lines = draftChartLines(setup, palette);
      assert.deepEqual(
        lines.filter(isVisibleChartLine).map((line) => line.id),
        ["draft-entry"],
      );
      assert.equal(lines[0].plannedRatio, 3);
      assert.equal(
        lines[1].price,
        setup.stopLoss,
        "hiding the SL does not remove its sizing price",
      );
      assert.equal(lines[2].price, setup.takeProfit);
      const revealed = draftChartLines(
        { ...setup, visible: { sl: false, tp: true } },
        palette,
      );
      assert.deepEqual(
        revealed.filter(isVisibleChartLine).map((line) => line.id),
        ["draft-entry", "draft-tp"],
      );
      const missing = draftChartLines({ ...setup, takeProfit: null }, palette);
      assert.equal(missing[0].plannedRatio, null);
      const fallback = draftProtectionLaunchPrice(missing[2]);
      assert.ok((fallback - setup.plannedEntry) * d > 0);
      assert.equal(
        draftChartLines({ ...setup, stopLoss: setup.plannedEntry }, palette)[0]
          .plannedRatio,
        null,
      );
    }
  }
});

test("entry handles reveal and drag protection independently, update R:R, restore canceled drafts, and support keyboard activation", () => {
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
  let latest = { sl: 95, tp: 110 as number | null };
  let commits = 0;
  let submissions = 0;
  function Harness({ noTP = false }: { noTP?: boolean }) {
    const [sl, setSL] = useState(95);
    const [tp, setTP] = useState<number | null>(noTP ? null : 110);
    const [visible, setVisible] = useState(hiddenDraftProtection);
    const [preview, setPreview] = useState<LinePreview | null>(null);
    const rollback = useRef<(() => void) | null>(null);
    latest = { sl, tp };
    const lines = draftChartLines(
      {
        side: "long",
        type: "stop",
        entry: 100,
        plannedEntry: 100,
        stopLoss: sl,
        takeProfit: tp,
        riskAmount: 50,
        visible,
      },
      palette,
    );
    const setPrice = (kind: DraftProtectionKind, price: number) =>
      kind === "sl" ? setSL(price) : setTP(price);
    const [drag] = useState(() =>
      createLineDrag({
        toPrice: (y) => 200 - y,
        start: () => {},
        preview: (line) => {
          setPrice(line.id === "draft-sl" ? "sl" : "tp", line.price);
          setPreview(line);
        },
        commit: () => {
          commits++;
        },
        finish: () => setPreview(null),
      }),
    );
    const launch = (kind: DraftProtectionKind, y?: number) => {
      if (drag.active) return;
      const line = lines.find((l) => l.id === `draft-${kind}`)!;
      const price = draftProtectionLaunchPrice(line);
      const originalTP = tp,
        originalSL = sl,
        shown = visible[kind];
      setVisible((v) => ({ ...v, [kind]: true }));
      setPrice(kind, price);
      if (y === undefined) return;
      rollback.current = () => {
        if (kind === "sl") setSL(originalSL);
        else setTP(originalTP);
        setVisible((v) => ({ ...v, [kind]: shown }));
      };
      drag.begin(line.id, price, y, 100, 3);
    };
    return createElement(
      "div",
      {
        onPointerMove: (e: { clientY: number }) => drag.move(e.clientY),
        onPointerUp: () => {
          drag.end();
          rollback.current = null;
        },
        onKeyDown: (e: { key: string }) => {
          if (e.key === "Escape") {
            drag.end(true);
            rollback.current?.();
            rollback.current = null;
          }
        },
      },
      ...lines
        .filter(
          (line) => isVisibleChartLine(line) && hasChartLineControls(line),
        )
        .map((line) =>
          createElement(ChartLineControls, {
            key: line.id,
            line,
            preview,
            toCoordinate: (p) => 200 - p,
            paneHeight: 300,
            axisWidth: 80,
            onCancel: () => {},
            onAdd: () => {},
            onConfirm: () => {
              submissions++;
            },
            onDragStart: () => {},
            onDraftProtectionDrag: (kind, e) => launch(kind, e.clientY),
            onDraftProtectionClick: (kind) => launch(kind),
          }),
        ),
    );
  }
  const button = (label: string) =>
    doc.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  const ratio = () => doc.querySelector(".chart-control-ratio")!.textContent;
  const trigger = () => doc.querySelector('[aria-label="TRIGGER"]')!;
  const pointer = (target: Element, type: string, y: number) =>
    act(() =>
      target.dispatchEvent(
        new dom.window.MouseEvent(type, {
          clientY: y,
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
  const cancel = () =>
    act(() =>
      trigger().dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
        }),
      ),
    );
  const render = (noTP = false) =>
    act(() => root.render(createElement(Harness, { key: String(noTP), noTP })));
  try {
    render();
    assert.equal(ratio(), "R:R 2:1");
    assert.equal(doc.querySelector('[aria-label="ORDER SL"]'), null);
    assert.equal(doc.querySelector('[aria-label="ORDER TP"]'), null);
    const slHandle = () => button("Drag order stop loss from entry");
    const tpHandle = () => button("Drag order take profit from entry");
    assert.ok(slHandle() && tpHandle());
    pointer(tpHandle(), "pointerdown", 100);
    assert.ok(doc.querySelector('[aria-label="ORDER TP"]'));
    assert.equal(doc.querySelector('[aria-label="ORDER SL"]'), null);
    pointer(trigger(), "pointermove", 85);
    assert.equal(latest.tp, 115);
    assert.equal(ratio(), "R:R 3:1");
    assert.equal(button("Confirm buy order").disabled, true);
    cancel();
    assert.equal(latest.tp, 110);
    assert.equal(ratio(), "R:R 2:1");
    assert.equal(doc.querySelector('[aria-label="ORDER TP"]'), null);
    pointer(slHandle(), "pointerdown", 100);
    pointer(trigger(), "pointermove", 110);
    pointer(trigger(), "pointerup", 110);
    assert.equal(latest.sl, 90);
    assert.equal(ratio(), "R:R 1:1");
    assert.ok(doc.querySelector('[aria-label="ORDER SL"]'));
    assert.equal(button("Confirm buy order").disabled, false);
    act(() => tpHandle().click());
    assert.ok(doc.querySelector('[aria-label="ORDER TP"]'));
    assert.equal(latest.tp, 110);
    assert.equal(commits, 1);
    assert.equal(submissions, 0);
    render(true);
    assert.equal(ratio(), "R:R —");
    pointer(tpHandle(), "pointerdown", 100);
    pointer(trigger(), "pointermove", 85);
    cancel();
    assert.equal(latest.tp, null);
    assert.equal(doc.querySelector('[aria-label="ORDER TP"]'), null);
    assert.equal(ratio(), "R:R —");
    act(() => tpHandle().click());
    assert.equal(latest.tp, 101);
    assert.equal(ratio(), "R:R 0.2:1");
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
