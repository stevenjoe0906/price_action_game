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
import { reverseDraftOrder } from "../lib/order-ticket";
import type { OrderType, Side } from "../lib/engine";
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
      assert.equal(lines[0].plannedRatio, null);
      assert.deepEqual(lines[0].draftProtectionHandles, ["tp", "sl"]);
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
      assert.equal(revealed[0].plannedRatio, null);
      assert.deepEqual(revealed[0].draftProtectionHandles, ["sl"]);
      const both = { sl: true, tp: true };
      assert.equal(
        draftChartLines(
          { ...setup, visible: { sl: true, tp: false } },
          palette,
        )[0].plannedRatio,
        null,
      );
      assert.deepEqual(
        draftChartLines({ ...setup, visible: both }, palette)[0]
          .draftProtectionHandles,
        [],
      );
      assert.equal(
        draftChartLines({ ...setup, visible: both }, palette)[0].plannedRatio,
        3,
      );
      const missing = draftChartLines(
        { ...setup, takeProfit: null, visible: both },
        palette,
      );
      assert.equal(missing[0].plannedRatio, null);
      assert.deepEqual(missing[0].draftProtectionHandles, ["tp"]);
      assert.deepEqual(
        draftChartLines({ ...setup, visible: both, stopLoss: NaN }, palette)[0]
          .draftProtectionHandles,
        ["sl"],
      );
      assert.equal(draftProtectionLaunchPrice(missing[2]), null);
      const unset = draftChartLines(
        { ...setup, stopLoss: 0, takeProfit: null },
        palette,
      );
      assert.equal(unset[0].submitDisabled, true);
      assert.deepEqual(unset[0].draftProtectionHandles, ["tp", "sl"]);
      assert.equal(draftProtectionLaunchPrice(unset[1]), null);
      assert.equal(draftProtectionLaunchPrice(unset[2]), null);
      assert.equal(
        draftChartLines(
          { ...setup, stopLoss: setup.plannedEntry, visible: both },
          palette,
        )[0].plannedRatio,
        null,
      );
    }
  }
});

test("entry handles reveal and drag protection independently, show R multiples only for both valid levels, restore canceled drafts, and support keyboard activation", () => {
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
    const [direction, setDirection] = useState<{ side: Side; type: OrderType }>(
      {
        side: "long",
        type: "stop",
      },
    );
    const [sl, setSL] = useState(95);
    const [tp, setTP] = useState<number | null>(noTP ? null : 110);
    const [visible, setVisible] = useState(hiddenDraftProtection);
    const [preview, setPreview] = useState<LinePreview | null>(null);
    const rollback = useRef<(() => void) | null>(null);
    latest = { sl, tp };
    const setup = { ...direction, entry: 100, last: 99, sl, tp, visible };
    const currentSetup = useRef(setup);
    currentSetup.current = setup;
    const lines = draftChartLines(
      {
        ...direction,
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
        commit: (line) => {
          commits++;
          const kind = line.id === "draft-sl" ? "sl" : "tp";
          const setup = currentSetup.current;
          const reversed = reverseDraftOrder({
            ...setup,
            [kind]: line.price,
            visible: { ...setup.visible, [kind]: true },
          });
          if (reversed) setDirection(reversed);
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
      if (y === undefined && price === null) return;
      setVisible((v) => ({ ...v, [kind]: true }));
      if (price !== null) setPrice(kind, price);
      if (y === undefined) return;
      rollback.current = () => {
        if (kind === "sl") setSL(originalSL);
        else setTP(originalTP);
        setVisible((v) => ({ ...v, [kind]: shown }));
      };
      drag.begin(line.id, price ?? 100, y, 100, 3, price === null);
    };
    return createElement(
      "div",
      {
        onPointerMove: (e: { clientY: number }) => drag.move(e.clientY),
        onPointerUp: () => {
          const unplaced = drag.active?.hasPreview === false;
          drag.end();
          if (unplaced) rollback.current?.();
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
      createElement("button", { onClick: () => setTP(null) }, "Clear TP"),
      ...lines
        .filter(
          (line) => isVisibleChartLine(line) && hasChartLineControls(line),
        )
        .map((line) =>
          createElement(ChartLineControls, {
            key: line.id,
            line,
            preview,
            keepActiveDraftHandle: rollback.current !== null,
            toCoordinate: (p) => 200 - p,
            paneHeight: 300,
            axisWidth: 80,
            onCancel: () => {},
            onAdd: () => {},
            onConfirm: () => {
              submissions++;
            },
            onDragStart: (event) =>
              drag.begin(line.id, line.price, event.clientY, 200 - line.price),
            onDraftProtectionDrag: (kind, e) => launch(kind, e.clientY),
            onDraftProtectionClick: (kind) => launch(kind),
          }),
        ),
    );
  }
  const button = (label: string) =>
    doc.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  const ratio = () =>
    doc.querySelector(".chart-control-ratio")?.textContent ?? null;
  const trigger = () =>
    doc.querySelector('[aria-label="TRIGGER"], [aria-label="ENTRY"]')!;
  const controlOrder = () =>
    [...trigger().children].map((child) => child.textContent);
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
    assert.equal(ratio(), null);
    assert.equal(doc.querySelector(".chart-control-ratio-placeholder"), null);
    assert.equal(doc.querySelector('[aria-label="ORDER SL"]'), null);
    assert.equal(doc.querySelector('[aria-label="ORDER TP"]'), null);
    const slHandle = () => button("Drag order stop loss from entry");
    const tpHandle = () => button("Drag order take profit from entry");
    assert.ok(slHandle() && tpHandle());
    assert.deepEqual(controlOrder(), ["TP", "SL", "Buy", "TRIGGER", "×"]);
    const originalHandle = tpHandle();
    pointer(originalHandle, "pointerdown", 100);
    assert.ok(doc.querySelector('[aria-label="ORDER TP"]'));
    assert.equal(
      tpHandle(),
      originalHandle,
      "active handle must stay mounted for pointer capture",
    );
    assert.equal(doc.querySelector('[aria-label="ORDER SL"]'), null);
    pointer(trigger(), "pointermove", 85);
    assert.equal(latest.tp, 115);
    assert.equal(ratio(), null);
    assert.equal(button("Confirm buy order").disabled, true);
    cancel();
    assert.equal(latest.tp, 110);
    assert.equal(ratio(), null);
    assert.equal(doc.querySelector('[aria-label="ORDER TP"]'), null);
    assert.ok(tpHandle());
    pointer(slHandle(), "pointerdown", 100);
    pointer(trigger(), "pointermove", 110);
    pointer(trigger(), "pointerup", 110);
    assert.equal(latest.sl, 90);
    assert.equal(slHandle(), null, "finished SL handle disappears");
    assert.ok(tpHandle(), "unset TP handle remains");
    assert.deepEqual(controlOrder(), ["TP", "Buy", "TRIGGER", "×"]);
    assert.equal(ratio(), null);
    assert.ok(doc.querySelector('[aria-label="ORDER SL"]'));
    assert.equal(button("Confirm buy order").disabled, false);
    act(() => tpHandle().click());
    assert.ok(doc.querySelector('[aria-label="ORDER TP"]'));
    assert.equal(latest.tp, 110);
    assert.equal(
      tpHandle(),
      null,
      "keyboard activation hides handle after revealing TP",
    );
    assert.equal(commits, 1);
    assert.equal(submissions, 0);
    assert.equal(ratio(), "1R");
    assert.deepEqual(controlOrder(), ["1R", "Buy", "TRIGGER", "×"]);
    const dragExit = (kind: DraftProtectionKind) =>
      pointer(
        button(`Drag ORDER ${kind.toUpperCase()} label`),
        "pointerdown",
        200 - (kind === "sl" ? latest.sl : latest.tp!),
      );
    dragExit("tp");
    assert.equal(
      tpHandle(),
      null,
      "moving an existing line does not restore its handle",
    );
    pointer(trigger(), "pointermove", 80);
    assert.equal(ratio(), "2R");
    pointer(trigger(), "pointermove", 95);
    assert.equal(ratio(), "0.5R");
    pointer(trigger(), "pointermove", 101);
    assert.equal(ratio(), null, "wrong-side TP suppresses the ratio");
    assert.equal(
      doc
        .querySelector(".chart-control-ratio-placeholder")
        ?.getAttribute("aria-hidden"),
      "true",
      "invalid ratio retains a hidden layout slot once both exits are set",
    );
    cancel();
    assert.equal(ratio(), "1R", "cancel restores the prior valid ratio");
    assert.equal(doc.querySelector(".chart-control-ratio-placeholder"), null);
    render(true);
    assert.equal(ratio(), null);
    pointer(tpHandle(), "pointerdown", 100);
    pointer(trigger(), "pointermove", 85);
    cancel();
    assert.equal(latest.tp, null);
    assert.equal(doc.querySelector('[aria-label="ORDER TP"]'), null);
    assert.equal(ratio(), null);
    act(() => tpHandle().click());
    assert.equal(latest.tp, null);
    pointer(tpHandle(), "pointerdown", 100);
    pointer(trigger(), "pointerup", 100);
    assert.equal(latest.tp, null, "a tap must not assign a protection price");
    pointer(tpHandle(), "pointerdown", 100);
    pointer(trigger(), "pointermove", 95);
    pointer(trigger(), "pointerup", 95);
    assert.equal(latest.tp, 105);
    assert.equal(ratio(), null);
    act(() => slHandle().click());
    assert.equal(ratio(), "1R");
    assert.equal(slHandle(), null);
    assert.equal(tpHandle(), null);
    dragExit("sl");
    pointer(trigger(), "pointermove", 95);
    pointer(trigger(), "pointerup", 95);
    assert.equal(latest.sl, 105);
    assert.ok(button("Confirm buy order"));
    assert.equal(ratio(), null);
    dragExit("tp");
    pointer(trigger(), "pointermove", 110);
    assert.ok(button("Confirm buy order"));
    cancel();
    assert.equal(latest.tp, 105);
    assert.ok(button("Confirm buy order"));
    dragExit("tp");
    pointer(trigger(), "pointermove", 110);
    pointer(trigger(), "pointerup", 110);
    assert.deepEqual(latest, { sl: 105, tp: 90 });
    assert.equal(ratio(), "2R");
    assert.ok(button("Confirm sell order"));
    assert.equal(trigger().getAttribute("aria-label"), "ENTRY");
    assert.deepEqual(controlOrder(), ["2R", "Sell", "ENTRY", "×"]);
    dragExit("tp");
    pointer(trigger(), "pointermove", 90);
    pointer(trigger(), "pointerup", 90);
    assert.ok(button("Confirm sell order"));
    dragExit("sl");
    pointer(trigger(), "pointermove", 105);
    pointer(trigger(), "pointerup", 105);
    assert.deepEqual(latest, { sl: 95, tp: 110 });
    assert.equal(ratio(), "2R");
    assert.ok(button("Confirm buy order"));
    assert.equal(trigger().getAttribute("aria-label"), "TRIGGER");
    assert.equal(submissions, 0);
    assert.equal(slHandle(), null);
    assert.equal(tpHandle(), null);
    act(() =>
      [...doc.querySelectorAll("button")]
        .find((b) => b.textContent === "Clear TP")!
        .click(),
    );
    assert.equal(doc.querySelector('[aria-label="ORDER TP"]'), null);
    assert.ok(tpHandle());
    assert.equal(slHandle(), null);
    assert.equal(ratio(), null);
    act(() => tpHandle().click());
    assert.ok(tpHandle());
    assert.equal(latest.tp, null);
    pointer(tpHandle(), "pointerdown", 100);
    pointer(trigger(), "pointermove", 90);
    pointer(trigger(), "pointerup", 90);
    assert.equal(tpHandle(), null);
    assert.ok(doc.querySelector('[aria-label="ORDER TP"]'));
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
