import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import ChartLineControls from "../components/ChartLineControls";
import { createLineDrag, type LinePreview } from "../lib/line-drag";
import type { ChartLine } from "../lib/chart-lines";

test("entry and protection labels start live drags while cancel/add controls stay independent", () => {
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
  const native = new Map([
    ["draft-entry", 100],
    ["position-sl", 98],
    ["position-tp", 104],
  ]);
  const commits: LinePreview[] = [];
  const cancelled: string[] = [];
  const added: string[] = [];
  function Harness() {
    const [preview, setPreview] = useState<LinePreview | null>(null);
    const [lines, setLines] = useState<ChartLine[]>([
      {
        id: "draft-entry",
        price: 100,
        title: "ENTRY",
        color: "blue",
        draggable: true,
        cancelLabel: "Cancel order ticket",
      },
      {
        id: "position-entry",
        price: 100,
        title: "POSITION LONG",
        color: "gray",
        addProtection: ["sl"],
      },
      {
        id: "position-sl",
        price: 98,
        title: "POSITION SL",
        color: "red",
        cancelLabel: "Cancel SL",
        draggable: true,
      },
      {
        id: "position-tp",
        price: 104,
        title: "POSITION TP",
        color: "green",
        cancelLabel: "Cancel TP",
        draggable: true,
      },
    ]);
    const [drag] = useState(() =>
      createLineDrag({
        toPrice: (y) => 200 - y,
        preview: (p) => {
          native.set(p.id, p.price);
          setPreview(p);
        },
        commit: (p) => {
          commits.push(p);
          setLines((all) =>
            all.map((line) =>
              line.id === p.id ? { ...line, price: p.price } : line,
            ),
          );
        },
        start: () => {},
        finish: () => setPreview(null),
      }),
    );
    return createElement(
      "div",
      {
        onPointerMove: (e: { clientY: number }) => drag.move(e.clientY),
        onPointerUp: () => drag.end(),
        onKeyDown: (e: { key: string }) => {
          if (e.key === "Escape") drag.end(true);
        },
        onPointerCancel: () => drag.end(true),
      },
      ...lines.map((line) =>
        createElement(ChartLineControls, {
          key: line.id,
          line,
          preview,
          toCoordinate: (p) => 200 - p,
          paneHeight: 300,
          axisWidth: 80,
          onDragStart: (e) => {
            e.preventDefault();
            e.stopPropagation();
            drag.begin(line.id, line.price, e.clientY, 200 - line.price);
          },
          onCancel: () => {
            drag.end(true);
            cancelled.push(line.id);
          },
          onAdd: (kind) => added.push(kind),
        }),
      ),
    );
  }
  const root = createRoot(dom.window.document.getElementById("app")!);
  const doc = dom.window.document;
  const label = (kind: string) =>
    doc.querySelector<HTMLElement>(
      `[role="group"][aria-label="POSITION ${kind}"]`,
    )!;
  const target = (id: string) =>
    doc.querySelector<HTMLButtonElement>(
      `[aria-label="Drag ${id === "draft-entry" ? "ENTRY" : id === "position-sl" ? "POSITION SL" : "POSITION TP"} label"]`,
    )!;
  const pointer = (id: string, type: string, y: number, button = 0) =>
    act(() =>
      target(id).dispatchEvent(
        new dom.window.MouseEvent(type, {
          clientY: y,
          button,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );

  try {
    act(() => root.render(createElement(Harness)));
    assert.equal(
      doc.querySelector('[aria-label="Drag POSITION LONG label"]'),
      null,
      "Executed average entry stays read-only",
    );
    assert.equal(
      doc.querySelector('[aria-label="POSITION LONG"] .chart-control-label')!
        .tagName,
      "SPAN",
    );
    pointer("draft-entry", "pointerdown", 105, 2);
    pointer("draft-entry", "pointermove", 115);
    assert.equal(
      native.get("draft-entry"),
      100,
      "Right-click does not start a drag",
    );
    pointer("draft-entry", "pointerdown", 105);
    pointer("draft-entry", "pointermove", 105);
    assert.equal(
      native.get("draft-entry"),
      100,
      "Pressing below the label center preserves the grab offset",
    );
    pointer("draft-entry", "pointermove", 115);
    assert.equal(native.get("draft-entry"), 90);
    assert.equal(
      doc.querySelector<HTMLElement>('[aria-label="ENTRY"]')!.style.top,
      "110px",
    );
    assert.equal(commits.length, 0, "Moving only previews the price");
    pointer("draft-entry", "pointerup", 115);
    assert.deepEqual(commits, [{ id: "draft-entry", price: 90 }]);
    commits.length = 0;
    assert.deepEqual(cancelled, []);
    const close = doc.querySelector<HTMLButtonElement>(
      '[aria-label="Cancel order ticket"]',
    )!;
    act(() =>
      close.dispatchEvent(
        new dom.window.MouseEvent("pointerdown", { button: 0, bubbles: true }),
      ),
    );
    pointer("draft-entry", "pointermove", 150);
    assert.equal(
      native.get("draft-entry"),
      90,
      "The cancel block cannot start a label drag",
    );
    act(() => close.click());
    assert.deepEqual(cancelled, ["draft-entry"]);
    act(() =>
      doc
        .querySelector<HTMLButtonElement>(
          '[aria-label="Add position stop loss"]',
        )!
        .click(),
    );
    assert.deepEqual(added, ["sl"]);
    assert.equal(commits.length, 0);
    pointer("position-sl", "pointerdown", 102);
    pointer("position-sl", "pointermove", 112);
    assert.equal(label("SL").style.top, "112px");
    assert.equal(native.get("position-sl"), 88);
    assert.equal(label("TP").style.top, "96px");
    assert.equal(commits.length, 0);
    pointer("position-sl", "pointermove", 114);
    assert.equal(label("SL").style.top, "114px");
    pointer("position-sl", "pointerup", 114);
    assert.equal(label("SL").style.top, "114px");
    assert.deepEqual(commits, [{ id: "position-sl", price: 86 }]);
    pointer("position-tp", "pointerdown", 96);
    pointer("position-tp", "pointermove", 86);
    assert.equal(label("TP").style.top, "86px");
    act(() =>
      doc.querySelector('[aria-label="Drag POSITION TP label"]')!.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
        }),
      ),
    );
    assert.equal(label("TP").style.top, "96px");
    assert.equal(native.get("position-tp"), 104);
    assert.equal(commits.length, 1);
    pointer("position-sl", "pointerdown", 114);
    pointer("position-sl", "pointermove", 124);
    pointer("position-sl", "pointercancel", 124);
    assert.equal(native.get("position-sl"), 86);
    assert.equal(label("SL").style.top, "114px");
    assert.equal(commits.length, 1);
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
