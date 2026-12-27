import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";
import { setTestProtection } from "./trading-ui-helper";

for (const [side, exit] of [
  ["long", "take profit"],
  ["long", "stop loss"],
  ["short", "take profit"],
  ["short", "stop loss"],
] as const) {
  test(`rapid Next clicks stay paused when a buffered candle hits ${side} ${exit}`, async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const dom = new JSDOM('<div id="root"></div>', {
      url: "https://game.test",
    });
    const doc = dom.window.document;
    const old = new Map<string, PropertyDescriptor | undefined>();
    const interval = 300_000;
    let nextFetches = 0;
    const fakeFetch = async (input: string | URL | Request) => {
      if (String(input) === "/data/index.json")
        return new Response("", { status: 404 });
      const start = new URL(String(input)).searchParams.get("startTime");
      if (start) nextFetches++;
      const first = start ? Number(start) : Date.UTC(2024, 0, 1);
      return Response.json(
        Array.from({ length: start ? 40 : 600 }, (_, i) => {
          const hitsExit = !!start && i === 2;
          const upwardExit = (side === "long") === (exit === "take profit");
          return [
            first + i * interval,
            "100",
            hitsExit && upwardExit ? "102" : "100.2",
            hitsExit && !upwardExit ? "98" : "99.8",
            "100",
            "0",
            first + (i + 1) * interval - 1,
          ];
        }),
      );
    };
    for (const [key, value] of Object.entries({
      window: dom.window,
      document: doc,
      HTMLElement: dom.window.HTMLElement,
      Element: dom.window.Element,
      Node: dom.window.Node,
      localStorage: dom.window.localStorage,
      fetch: fakeFetch,
      IS_REACT_ACT_ENVIRONMENT: true,
    })) {
      old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        value,
        configurable: true,
        writable: true,
      });
    }
    const root = createRoot(doc.getElementById("root")!);
    const button = (label: string) => {
      const b = [...doc.querySelectorAll<HTMLButtonElement>("button")].find(
        (b) => b.textContent?.trim() === label,
      );
      assert.ok(b, label);
      return b;
    };
    const click = async (label: string) =>
      act(async () => button(label).click());
    const next = async () => {
      const b = doc.querySelector<HTMLButtonElement>(".next-button")!;
      assert.equal(b.disabled, false);
      await act(async () => {
        b.dispatchEvent(
          new dom.window.MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
          }),
        );
      });
      await act(async () => {
        dom.window.dispatchEvent(
          new dom.window.MouseEvent("pointerup", { bubbles: true, button: 0 }),
        );
        if (!b.disabled)
          b.dispatchEvent(
            new dom.window.MouseEvent("click", { bubbles: true, detail: 1 }),
          );
      });
    };
    const bars = () =>
      Number.parseInt(doc.querySelector(".bar-count")!.textContent!);
    const playButton = () =>
      doc.querySelector<HTMLButtonElement>(".play-button")!;
    const tick = async (ms: number) => act(async () => t.mock.timers.tick(ms));
    try {
      await act(async () => root.render(createElement(TradingGame)));
      await click("Start a new game");
      await click("Start trading");
      await click("Market");
      if (side === "short") await click("↘ Sell / Short");
      await setTestProtection(doc, side);
      await click(`Open ${side} position`);
      assert.ok(doc.querySelector(".position-pnl"));
      await next();
      await next();
      assert.equal(bars(), 2);
      assert.equal(nextFetches, 1, "The exit candle must already be buffered");
      assert.ok(doc.querySelector(".position-pnl"));
      await next();
      assert.equal(bars(), 3);
      assert.equal(doc.querySelector(".position-pnl"), null);
      assert.match(
        doc.querySelector(".game-progress")!.textContent!,
        /01 \/ 30/,
      );
      assert.equal(playButton().getAttribute("aria-label"), "Play replay");
      assert.equal(playButton().disabled, false, "Capture has settled");
      await tick(5000);
      assert.equal(bars(), 3, "No invisible timer may reveal another candle");
      // Explicit Next and Play still work normally after the automatic pause.
      await next();
      assert.equal(bars(), 4);
      await tick(3000);
      assert.equal(bars(), 4);
      await click("Play");
      assert.equal(playButton().getAttribute("aria-label"), "Pause replay");
      await tick(1000);
      assert.equal(bars(), 5);
      await click("Pause");
      await tick(3000);
      assert.equal(bars(), 5);
    } finally {
      act(() => root.unmount());
      dom.window.close();
      for (const [key, descriptor] of old) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
}
