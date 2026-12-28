import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";

test("trade progress belongs to sidebar statistics and chart/activity share the left workspace column", () => {
  const dom = new JSDOM(renderToStaticMarkup(createElement(TradingGame)));
  try {
    const doc = dom.window.document;
    assert.equal(doc.querySelectorAll(".game-progress").length, 1);
    assert.ok(doc.querySelector(".game-status .game-progress"));
    assert.equal(doc.querySelector("header .game-progress"), null);
    assert.equal(doc.querySelector(".game-heading"), null);
    assert.ok(
      !doc.body.textContent!.includes("YOUR EDGE STARTS WITH PRACTICE"),
    );
    assert.ok(!doc.body.textContent!.includes("Make your move."));
    assert.ok(!doc.body.textContent!.includes("BTC"));
    assert.ok(!doc.body.textContent!.includes("Bitcoin"));
    assert.ok(!doc.body.textContent!.includes("₿"));
    const navigation = [
      ...doc.querySelectorAll<HTMLButtonElement>(".header-actions > button"),
    ];
    assert.deepEqual(
      navigation.map(
        (button) => button.textContent || button.getAttribute("aria-label"),
      ),
      ["How to play", "Statistics", "Settings", "Switch to light mode"],
    );
    assert.ok(
      doc.querySelector(
        '.instrument button[aria-label="About blind mode"] svg',
      ),
    );
    assert.ok(
      doc.querySelector(
        '.chart-heading-actions button[aria-label="Expand chart width"]',
      ),
    );
    assert.equal(
      doc.querySelector(".chart-heading-actions .blind-badge"),
      null,
    );
    const workspace = doc.querySelector(".workspace")!;
    assert.equal(workspace.children.length, 2);
    assert.ok(workspace.children[0].matches(".left-panel"));
    assert.ok(workspace.children[0].querySelector(".chart-panel"));
    const panes = workspace.children[0].children;
    assert.ok(panes[0].matches(".chart-panel"));
    assert.ok(
      panes[1].matches('[role="separator"][aria-orientation="horizontal"]'),
    );
    assert.ok(panes[2].matches(".activity-panel"));
    assert.ok(
      workspace.children[0].querySelector(".activity-panel .activity-content"),
    );
    assert.ok(
      workspace.children[1].matches('aside[aria-label="Order manager"]'),
    );
    assert.equal(workspace.children[1].querySelector(".activity-panel"), null);
    assert.equal(doc.querySelector("footer"), null);
    assert.equal(doc.querySelector(".chart-footer"), null);
    assert.ok(doc.querySelector('button[aria-label="Chart help"]'));
    assert.equal(doc.querySelector("aside .turn-status"), null);
    assert.equal(doc.querySelector(".replay-toolbar .finish-button"), null);
    const playback = doc.querySelector(".playback-buttons")!;
    assert.deepEqual(
      [...playback.children].map(
        (node) => node.getAttribute("aria-label") || node.textContent?.trim(),
      ),
      ["Play replay", "Next→", "Replay speed", "Refresh chart", "Chart help"],
    );
    assert.equal(doc.querySelector(".pane-switch"), null);
    assert.equal(doc.querySelector('[role="progressbar"]'), null);
    assert.equal(doc.querySelector(".metrics-strip"), null);
    assert.ok(doc.querySelector(".game-status .game-progress"));
    assert.ok(doc.querySelector(".game-status .restart-game"));
    assert.equal(doc.querySelector(".brand small"), null);
    assert.ok(doc.querySelector(".repick.next-button"));
  } finally {
    dom.window.close();
  }
});
test("execution information is read-only in Settings and absent from the normal workspace", () => {
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="app"></div></body></html>',
    { url: "http://localhost" },
  );
  const values: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(values)) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  const root = createRoot(dom.window.document.getElementById("app")!);
  const doc = dom.window.document;
  const text =
    "Unfinished games are saved automatically on this browser and resume paused after reload.\n0.01% market slippage. No funding";
  try {
    act(() => root.render(createElement(TradingGame)));
    assert.ok(!doc.body.textContent!.includes(text));
    const blindHelp = doc.querySelector<HTMLButtonElement>(
      'button[aria-label="About blind mode"]',
    )!;
    act(() => blindHelp.click());
    assert.equal(
      doc.activeElement,
      blindHelp,
      "Touch help explicitly focuses the icon so its tooltip works on iOS",
    );
    const expand = doc.querySelector<HTMLButtonElement>(
      'button[aria-label="Expand chart width"]',
    )!;
    act(() => expand.click());
    assert.ok(doc.querySelector(".workspace.is-wide"));
    assert.ok(
      doc.querySelector(
        'button[aria-label="Restore layout"][aria-pressed="true"]',
      ),
    );
    assert.equal(
      doc.querySelector('[role="separator"]')?.getAttribute("aria-disabled"),
      "false",
      "Width mode retains resizing",
    );
    act(() =>
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape" }),
      ),
    );
    assert.equal(doc.querySelector(".workspace.is-wide"), null);
    act(() =>
      (
        doc.querySelector('button[aria-label="Settings"]') as HTMLButtonElement
      ).click(),
    );
    const dialog = doc.querySelector('[role="dialog"]')!;
    const note = dialog.querySelector(".modal-heading p")!;
    assert.equal(dialog.querySelector("h2")?.textContent, "Settings");
    assert.equal(note.textContent, text);
    assert.equal(note.querySelector("input, select, textarea, button"), null);
    assert.equal(note.tagName, "P");
    assert.ok(!dialog.textContent!.includes("Common settings"));
    assert.ok(
      !dialog.textContent!.includes("Settings are saved on this browser"),
    );
    assert.equal(dialog.querySelector(".settings-execution"), null);
    assert.equal(dialog.querySelector(".mode-picker"), null);
    const challenge = dialog.querySelector(
      '[aria-labelledby="challenge-settings-title"]',
    )!;
    const classic = dialog.querySelector(
      '[aria-labelledby="classic-settings-title"]',
    )!;
    const categories = [
      ...dialog.querySelectorAll<HTMLDetailsElement>(
        ":scope > .settings-category",
      ),
    ];
    const titles = () =>
      categories.map(
        (category) => category.querySelector("summary")!.textContent,
      );
    assert.deepEqual(titles(), ["Trade", "Chart", "Mode", "Appearance"]);
    assert.ok(
      categories.every((category) => !category.open),
      "fold all categories by default",
    );
    assert.equal(challenge.closest(".settings-category"), categories[2]);
    assert.equal(classic.closest(".settings-category"), categories[2]);
    assert.deepEqual(
      [...categories[2].querySelectorAll("h3")].map((h) => h.textContent),
      ["Challenge", "Classic"],
    );
    const fieldLabels = (category: HTMLDetailsElement) =>
      [
        ...category.querySelectorAll(".settings-category-content .field-label"),
      ].map((label) => label.firstChild?.textContent?.trim());
    assert.deepEqual(fieldLabels(categories[0]), [
      "Starting balance",
      "Risk per trade",
      "Order fill sound",
    ]);
    assert.deepEqual(fieldLabels(categories[1]), ["Candle interval", "Assets"]);
    assert.deepEqual(fieldLabels(categories[3]), ["Theme", "Display size"]);
    const toggle = (index: number) =>
      act(() => categories[index].querySelector("summary")!.click());
    toggle(0);
    toggle(1);
    assert.deepEqual(
      categories.map((category) => category.open),
      [true, true, false, false],
    );
    const balance =
      categories[0].querySelector<HTMLInputElement>("#starting-balance")!;
    const setBalance = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(
          dom.window.HTMLInputElement.prototype,
          "value",
        )!.set!.call(balance, value);
        balance.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    setBalance("9");
    toggle(0);
    toggle(1);
    assert.ok(categories.every((category) => !category.open));
    assert.match(
      categories[0].querySelector("summary")!.textContent!,
      /Check settings/,
    );
    const save = dialog.querySelector<HTMLButtonElement>(
      "button.primary-button.full",
    )!;
    assert.equal(save.disabled, true);
    const closeButton = dialog.querySelector<HTMLButtonElement>(
      '[aria-label="Close dialog"]',
    )!;
    act(() => {
      closeButton.focus();
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    assert.equal(
      doc.activeElement,
      categories[3].querySelector("summary"),
      "focus wraps to the last visible disclosure when Save is disabled",
    );
    toggle(0);
    assert.equal(balance.value, "9", "collapsing retains unsaved edits");
    setBalance("5000");
    assert.equal(save.disabled, false);
    assert.equal(categories[0].querySelector(".settings-category-error"), null);
    toggle(0);
    toggle(2);
    assert.equal(categories[2].open, true);
    toggle(3);
    assert.equal(categories[3].open, true);
    assert.equal(dialog.querySelectorAll(".mode-settings").length, 2);
    assert.ok(classic.querySelector("#trade-count"));
    assert.ok(challenge.querySelector('input[aria-label="Max drawdown (%)"]'));
    assert.equal(classic.querySelector("#starting-balance"), null);
    assert.equal(challenge.querySelector("#starting-balance"), null);
    act(() =>
      (
        dialog.querySelector(
          'button[aria-label="Close dialog"]',
        ) as HTMLButtonElement
      ).click(),
    );
    assert.equal(doc.querySelector('[role="dialog"]'), null);
    assert.ok(!doc.body.textContent!.includes(text));
    act(() =>
      doc.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click(),
    );
    assert.equal(
      doc.querySelectorAll(".settings-category[open]").length,
      0,
      "reopening resets all disclosures",
    );
    assert.equal(
      doc.querySelector<HTMLInputElement>("#starting-balance")!.value,
      "10000",
      "discard unsaved edits on closing",
    );
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
