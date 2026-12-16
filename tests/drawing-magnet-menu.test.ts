import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement, useState } from "react";
import DrawingMagnetMenu from "../components/DrawingMagnetMenu";
import type { MagnetMode } from "../lib/drawing-magnet";

test("magnet menu shows modes clearly, escapes toolbar clipping, and supports keyboard/outside dismissal", async () => {
  const dom = new JSDOM(
    '<div id="toolbar"></div><button id="outside">Outside</button>',
    { url: "https://game.test" },
  );
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    Node: dom.window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  Object.defineProperties(dom.window, {
    innerWidth: { value: 400, configurable: true },
    innerHeight: { value: 300, configurable: true },
  });
  Object.defineProperties(dom.window.HTMLElement.prototype, {
    offsetWidth: {
      get() {
        return this.classList.contains("drawing-magnet-menu") ? 260 : 90;
      },
    },
    offsetHeight: {
      get() {
        return this.classList.contains("drawing-magnet-menu") ? 200 : 34;
      },
    },
  });
  const { createRoot } = await import("react-dom/client");
  const doc = dom.window.document;
  const host = doc.getElementById("toolbar")!;
  const root = createRoot(host);
  const changes: MagnetMode[] = [];
  function Harness() {
    const [mode, setMode] = useState<MagnetMode>("off");
    return createElement(DrawingMagnetMenu, {
      mode,
      onChange: (next) => {
        changes.push(next);
        setMode(next);
      },
    });
  }
  const menu = () => doc.querySelector<HTMLElement>('[role="menu"]');
  const item = (label: string) =>
    doc.querySelector<HTMLButtonElement>(
      `[role="menuitemradio"][aria-label="${label}"]`,
    )!;
  const key = (target: Element, value: string) =>
    act(() =>
      target.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: value,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
  try {
    act(() => root.render(createElement(Harness)));
    const trigger = host.querySelector<HTMLButtonElement>(
      '[aria-label="Drawing magnet mode"]',
    )!;
    trigger.getBoundingClientRect = () =>
      ({
        left: 350,
        right: 440,
        top: 250,
        bottom: 284,
        width: 90,
        height: 34,
      }) as DOMRect;
    assert.match(trigger.textContent!, /Off/);
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(host.querySelector("select"), null);
    key(trigger, "ArrowDown");
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assert.equal(
      menu()!.parentElement,
      doc.body,
      "The menu is outside the scrolling toolbar",
    );
    assert.equal(menu()!.style.left, "132px");
    assert.equal(
      menu()!.style.top,
      "44px",
      "Menu opens above the trigger near the bottom edge",
    );
    assert.equal(item("Magnet off").getAttribute("aria-checked"), "true");
    assert.equal(doc.activeElement, item("Magnet off"));
    key(item("Magnet off"), "ArrowDown");
    assert.equal(doc.activeElement, item("Weak magnet"));
    act(() => item("Weak magnet").click());
    assert.equal(menu(), null);
    assert.deepEqual(changes, ["weak"]);
    assert.match(trigger.textContent!, /Weak/);
    assert.equal(doc.activeElement, trigger);
    act(() => trigger.click());
    assert.equal(item("Weak magnet").getAttribute("aria-checked"), "true");
    key(item("Weak magnet"), "End");
    assert.equal(doc.activeElement, item("Strong magnet"));
    act(() => item("Strong magnet").click());
    assert.match(trigger.textContent!, /Strong/);
    act(() => trigger.click());
    key(item("Strong magnet"), "Escape");
    assert.equal(menu(), null);
    assert.equal(doc.activeElement, trigger);
    act(() => trigger.click());
    act(() =>
      doc
        .getElementById("outside")!
        .dispatchEvent(
          new dom.window.MouseEvent("pointerdown", { bubbles: true }),
        ),
    );
    assert.equal(menu(), null);
    assert.deepEqual(
      changes,
      ["weak", "strong"],
      "Dismissal never changes the selected mode",
    );
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
