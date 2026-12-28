import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";
import {
  MARKET_SYMBOLS,
  earliestMarketTime,
  seconds,
  type Interval,
  type MarketSymbol,
} from "../lib/market";

test("asset checkboxes save and filter every next chart while active replay retains its original symbol", async (t) => {
  t.mock.method(Date, "now", () => Date.UTC(2026, 11, 23));
  t.mock.method(Math, "random", () => 0.5);
  const dom = new JSDOM('<div id="root"></div>', { url: "https://game.test" });
  const doc = dom.window.document;
  const old = new Map<string, PropertyDescriptor | undefined>();
  const calls: { symbol: MarketSymbol; future: boolean }[] = [];
  const fakeFetch = async (input: string | URL | Request) => {
    if (String(input) === "/data/index.json")
      return new Response("", { status: 404 });
    const url = new URL(String(input));
    const symbol = url.searchParams.get("symbol") as MarketSymbol;
    const ms = seconds(url.searchParams.get("interval") as Interval) * 1000;
    const future = url.searchParams.has("startTime");
    const start = future
      ? Number(url.searchParams.get("startTime"))
      : Math.max(
          earliestMarketTime(symbol),
          Number(url.searchParams.get("endTime")) + 1 - 600 * ms,
        );
    calls.push({ symbol, future });
    return Response.json(
      Array.from({ length: future ? 5 : 600 }, (_, i) => [
        start + i * ms,
        "100",
        "100.2",
        "99.8",
        "100",
        "0",
        start + (i + 1) * ms - 1,
      ]),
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
    const found = [...doc.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === label,
    );
    assert.ok(found, label);
    return found;
  };
  const click = async (label: string) => act(async () => button(label).click());
  const open = async () => {
    await act(async () =>
      doc.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click(),
    );
    assert.equal(doc.querySelectorAll(".settings-category[open]").length, 0);
    for (const category of ["chart"]) {
      await act(async () =>
        doc
          .querySelector<HTMLElement>(
            `.settings-category[data-category="${category}"] > summary`,
          )!
          .click(),
      );
    }
  };
  const close = async () =>
    act(async () =>
      doc
        .querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!
        .click(),
    );
  const boxes = () => [
    ...doc.querySelectorAll<HTMLInputElement>('input[name="enabled-markets"]'),
  ];
  const selected = () =>
    boxes()
      .filter((b) => b.checked)
      .map((b) => b.value);
  const choose = async (...symbols: MarketSymbol[]) => {
    for (const box of boxes()) {
      if (box.checked !== symbols.includes(box.value as MarketSymbol))
        await act(async () => box.click());
    }
  };
  const saved = () => JSON.parse(localStorage.getItem("pa-settings")!);
  try {
    await act(async () => root.render(createElement(TradingGame)));
    await open();
    assert.deepEqual(
      boxes().map((b) => b.value),
      MARKET_SYMBOLS,
    );
    assert.deepEqual(selected(), MARKET_SYMBOLS);
    await choose();
    assert.equal(button("Save settings").disabled, true);
    assert.match(
      doc.querySelector("#asset-settings-help")!.textContent!,
      /Select at least one/,
    );
    await choose("ETHUSDT");
    assert.equal(button("Save settings").disabled, false);
    await click("Save settings");
    assert.deepEqual(saved().enabledMarkets, ["ETHUSDT"]);
    await open();
    assert.deepEqual(selected(), ["ETHUSDT"]);
    await choose("SPYUSDT");
    await close();
    await open();
    assert.deepEqual(
      selected(),
      ["ETHUSDT"],
      "closing discards an unsaved change",
    );
    await close();

    await click("Start a new game");
    assert.deepEqual(calls.splice(0), [{ symbol: "ETHUSDT", future: false }]);
    assert.equal(
      doc.querySelector(".instrument strong")!.textContent,
      "Hidden market",
    );
    await open();
    await choose("XAUUSDT");
    await click("Save settings");
    assert.deepEqual(saved().enabledMarkets, ["XAUUSDT"]);
    assert.deepEqual(
      calls,
      [],
      "saving preferences does not replace the active chart",
    );
    // Its next replay request keeps the original symbol even though disabled now.
    await act(async () =>
      doc
        .querySelector<HTMLButtonElement>(
          ".playback-buttons .next-button:not(.repick)",
        )!
        .click(),
    );
    assert.deepEqual(calls.splice(0), [{ symbol: "ETHUSDT", future: true }]);
    await click("Refresh chart");
    assert.deepEqual(calls.splice(0), [{ symbol: "XAUUSDT", future: false }]);
    await click("Restart game");
    await click("Save record & restart");
    assert.deepEqual(calls.splice(0), [{ symbol: "XAUUSDT", future: false }]);

    await open();
    await choose("QQQUSDT");
    const interval = [
      ...doc.querySelectorAll<HTMLSelectElement>("select"),
    ].find((s) => [...s.options].some((o) => o.value === "1d"))!;
    await act(async () => {
      interval.value = "1d";
      interval.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    await click("Save settings");
    assert.equal(saved().interval, "1d");
    await click("Refresh chart");
    assert.deepEqual(
      calls,
      [],
      "an ineligible enabled asset must not cause another market to load",
    );
    assert.match(
      doc.querySelector(".error-banner")!.textContent!,
      /selected assets/,
    );
    assert.equal(
      doc.querySelector(".instrument strong")!.textContent,
      "Hidden market",
    );
    await act(async () =>
      doc
        .querySelector<HTMLButtonElement>(
          ".playback-buttons .next-button:not(.repick)",
        )!
        .click(),
    );
    assert.deepEqual(
      calls.splice(0),
      [{ symbol: "XAUUSDT", future: true }],
      "failed refresh leaves prior chart intact",
    );
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
