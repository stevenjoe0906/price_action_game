import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";
import { defaults } from "../lib/storage";
import { loadActiveGame } from "../lib/active-game";
import { encodeChallengeSeed } from "../lib/challenge-seed";
import type { MarketSession } from "../lib/market";

test("Challenge seed entry confirms temporary rules, leaves preferences intact, and survives reload", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://game.test" });
  const doc = dom.window.document;
  const old = new Map<string, PropertyDescriptor | undefined>();
  const first = Date.UTC(2024, 0, 1) / 1000;
  const candles = Array.from({ length: 600 }, (_, i) => ({
    time: first + i * 300,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
  const market: MarketSession = {
    symbol: "ETHUSDT",
    interval: "5m",
    source: "api",
    factor: 1,
    cursor: candles.at(-1)!.time,
    endTime: candles.at(-1)!.time + 3000,
    candles,
  };
  const seed = encodeChallengeSeed(market, {
    startingBalance: 7000,
    maxDrawdownPercent: 4,
    targetProfitPercent: 12,
  });
  let requests = 0;
  const fetcher = async (input: string | URL | Request) => {
    if (String(input) === "/data/index.json")
      return new Response("", { status: 404 });
    requests++;
    return Response.json(
      candles.map((c) => [
        c.time * 1000,
        String(c.open),
        String(c.high),
        String(c.low),
        String(c.close),
        "0",
        (c.time + 300) * 1000 - 1,
      ]),
    );
  };
  for (const [k, v] of Object.entries({
    window: dom.window,
    document: doc,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    localStorage: dom.window.localStorage,
    fetch: fetcher,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    old.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, {
      value: v,
      configurable: true,
      writable: true,
    });
  }
  const settings = {
    ...defaults,
    mode: "classic",
    risk: 2,
    startingBalance: 5000,
    interval: "15m",
    fillSound: false,
  };
  localStorage.setItem("pa-settings", JSON.stringify(settings));
  let root = createRoot(doc.getElementById("root")!);
  const input = () =>
    doc.querySelector<HTMLInputElement>('[aria-label="Challenge seed"]');
  const dialog = () => doc.querySelector<HTMLElement>('[role="dialog"]');
  const button = (label: string, scope: ParentNode = doc) => {
    const b = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === label,
    );
    assert.ok(b, label);
    return b;
  };
  const click = (label: string, scope: ParentNode = doc) =>
    act(async () => button(label, scope).click());
  const type = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(input()!, value);
      input()!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  try {
    await act(async () => root.render(createElement(TradingGame)));
    assert.equal(input(), null);
    assert.equal(doc.querySelector("#prepare-seed-tip"), null);
    await act(async () =>
      doc
        .querySelector<HTMLInputElement>(
          'input[name="start-mode"][value="challenge"]',
        )!
        .click(),
    );
    assert.ok(input());
    const prepareTip = doc.getElementById("prepare-seed-tip")!;
    assert.equal(input()!.getAttribute("aria-describedby"), prepareTip.id);
    assert.match(prepareTip.textContent!, /shared seed.*same chart.*random chart/);
    await type("bad seed");
    await click("Start a new game");
    assert.match(doc.querySelector(".error-banner")!.textContent!, /seed/i);
    assert.equal(requests, 0);
    await type(seed);
    await click("Start a new game");
    assert.match(dialog()!.textContent!, /Seeded Challenge/);
    assert.match(dialog()!.textContent!, /7,000\.00/);
    const confirmation = dialog()!.querySelector(".seed-confirm-parameters")!;
    assert.doesNotMatch(confirmation.textContent!, /Asset|ETHUSDT/);
    assert.match(confirmation.textContent!, /5m/);
    assert.equal(requests, 0);
    await click("Cancel", dialog()!);
    assert.equal(dialog(), null);
    assert.equal(requests, 0);
    await click("Start a new game");
    await click("Start game", dialog()!);
    assert.equal(requests, 1);
    assert.equal(loadActiveGame()!.game.seed, seed);
    assert.equal(loadActiveGame()!.game.seeded, true);
    assert.equal(loadActiveGame()!.game.startingBalance, 7000);
    assert.deepEqual(loadActiveGame()!.candles, candles);
    assert.equal(button("Refresh chart").disabled, true);
    assert.doesNotMatch(
      doc.querySelector(".temporary-challenge-parameters")!.textContent!,
      /Asset|ETHUSDT/,
    );
    assert.match(
      doc.querySelector(".instrument")!.textContent!,
      /Hidden market/,
    );
    assert.equal(
      doc.querySelector<HTMLInputElement>('[aria-label="Current chart seed"]')!
        .value,
      seed,
    );
    const seedSection = doc.querySelector(".challenge-seed-section")!;
    assert.equal(seedSection.querySelector("h3")!.textContent, "Challenge seed");
    assert.match(seedSection.querySelector("p")!.textContent!, /Copy and share this seed.*same chart and rules/);
    assert.ok(seedSection.querySelector('[aria-label="Current chart seed"]'));
    assert.ok(button("Copy seed", seedSection));
    assert.equal(doc.getElementById("prepare-seed-tip"), null);
    const preferences = JSON.parse(localStorage.getItem("pa-settings")!);
    assert.equal(preferences.startingBalance, 5000);
    assert.equal(preferences.interval, "15m");
    assert.equal(preferences.risk, 2);
    await act(async () => root.unmount());
    root = createRoot(doc.getElementById("root")!);
    await act(async () => root.render(createElement(TradingGame)));
    assert.equal(button("Refresh chart").disabled, true);
    assert.match(
      doc.querySelector(".temporary-challenge-parameters")!.textContent!,
      /7,000\.00/,
    );
    assert.equal(
      doc.querySelector<HTMLInputElement>('[aria-label="Current chart seed"]')!
        .value,
      seed,
    );
    assert.equal(requests, 1);
    assert.ok(doc.querySelector(".challenge-seed-section .challenge-seed-tip"));
    assert.doesNotMatch(
      doc.querySelector(".temporary-challenge-parameters")!.textContent!,
      /Asset|ETHUSDT/,
    );
    assert.match(
      doc.querySelector(".instrument")!.textContent!,
      /Hidden market/,
    );
  } finally {
    await act(async () => root.unmount());
    for (const [k, d] of old)
      if (d) Object.defineProperty(globalThis, k, d);
      else Reflect.deleteProperty(globalThis, k);
    dom.window.close();
  }
});
