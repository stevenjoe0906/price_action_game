import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";
import { setTestProtection } from "./trading-ui-helper";
import { createGame, submitOrder, closePosition } from "../lib/engine";
import { defaults, summarize } from "../lib/storage";
import { DEFAULT_CHALLENGE } from "../lib/challenge";
import {
  saveTradeScreenshot,
  readTradeScreenshot,
  removeTradeScreenshots,
} from "../lib/trade-screenshots";

test("giving up discards current trades, screenshots, position and orders without saving a summary in either mode", async (t) => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://game.test" });
  const doc = dom.window.document;
  const old = new Map<string, PropertyDescriptor | undefined>();
  const fetchMarket = async (input: string | URL | Request) =>
    String(input) === "/data/index.json"
      ? new Response("", { status: 404 })
      : Response.json(
          Array.from({ length: 600 }, (_, i) => [
            Date.UTC(2024, 0, 1) + i * 300000,
            "100",
            "100.2",
            "99.8",
            "100",
            "0",
            Date.UTC(2024, 0, 1) + (i + 1) * 300000 - 1,
          ]),
        );
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: doc,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    localStorage: dom.window.localStorage,
    fetch: fetchMarket,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  const savedRecords = (["classic", "challenge"] as const).map((mode) => {
    const game = createGame(
      100,
      1,
      mode === "classic" ? 10000 : 5000,
      undefined,
      mode === "challenge" ? DEFAULT_CHALLENGE : undefined,
    );
    const record = summarize(
      closePosition(
        submitOrder(game, {
          type: "market",
          side: "long",
          entry: 100,
          sl: 95,
          tp: 105,
          leverage: 10,
          risk: 0.25,
        }),
      ),
    );
    return {
      ...record,
      id: "saved-" + mode,
      trades: record.trades.map((trade) => ({
        ...trade,
        screenshotId: "saved-image-" + mode,
      })),
    };
  });
  const savedJson = JSON.stringify(savedRecords);
  const screenshot = "00000000-0000-4000-8000-000000000001" as const;
  t.mock.method(globalThis.crypto, "randomUUID", () => screenshot);
  localStorage.setItem(
    "pa-settings",
    JSON.stringify({ ...defaults, risk: 0.25 }),
  );
  localStorage.setItem("pa-summaries", savedJson);
  await saveTradeScreenshot("saved-image-classic", new Blob(["classic"]));
  await saveTradeScreenshot("saved-image-challenge", new Blob(["challenge"]));

  const root = createRoot(doc.getElementById("root")!);
  const button = (label: string, scope: ParentNode = doc) => {
    const found = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === label,
    );
    assert.ok(found, label);
    return found;
  };
  const click = async (label: string, scope: ParentNode = doc) =>
    act(async () => button(label, scope).click());
  const row = (label: string) =>
    [...doc.querySelectorAll(".game-status > .detail")].find(
      (r) => r.firstElementChild?.textContent === label,
    )?.lastElementChild?.textContent;
  const gameActions = ["Start trading", "Restart game", "Give up"];
  const assertGameActions = (disabled: boolean) => {
    for (const label of gameActions) {
      assert.equal(button(label).disabled, disabled, label);
    }
  };
  const openMarket = async () => {
    await click("Start trading");
    await click("Market");
    await setTestProtection(doc);
    await click("Open long position");
    assert.ok(doc.querySelector(".position-pnl"));
  };
  try {
    await act(async () => root.render(createElement(TradingGame)));
    for (const [mode, balance] of [
      ["Classic", "$10,000.00"],
      ["Challenge", "$10,000.00"],
    ] as const) {
      assert.equal(row("Status"), "Not started");
      assertGameActions(true);
      for (const label of gameActions) await click(label);
      assert.equal(doc.querySelector("[role=dialog]"), null);
      assert.equal(doc.querySelector(".order-tabs"), null);
      assert.equal(row("Status"), "Not started");
      const start = doc.querySelector(".empty-chart")!;
      const choices = [
        ...start.querySelectorAll<HTMLInputElement>('input[name="start-mode"]'),
      ];
      assert.equal(choices.length, 2);
      assert.equal(choices.filter((input) => input.checked).length, 1);
      assert.equal(
        start.querySelector(".empty-illustration, .eyebrow, .empty-notes"),
        null,
      );
      assert.match(start.textContent!, /Complete 30 trades/);
      assert.match(
        start.textContent!,
        /10% profit target before hitting the 3% drawdown limit/,
      );
      const choice = choices.find(
        (input) => input.value === mode.toLowerCase(),
      )!;
      assert.ok(choice);
      await act(async () => choice.closest("label")!.click());
      assert.deepEqual(
        choices.filter((input) => input.checked).map((input) => input.value),
        [mode.toLowerCase()],
      );
      await click("Start a new game");
      assertGameActions(false);
      assert.ok(
        doc.querySelector(".game-status h2")?.textContent?.includes(mode),
      );
      assert.equal(
        button("Give up").parentElement,
        button("Restart game").parentElement,
      );

      await openMarket();
      await click("100%");
      assert.equal(row("Trades"), "1");
      // The DOM harness has no canvas capture API; populate the assigned image in fallback storage.
      await saveTradeScreenshot(screenshot, new Blob(["current only"]));
      await openMarket();
      await click("Start trading");
      await click("Limit");
      await setTestProtection(doc);
      await click("Place long order");
      assert.ok(doc.querySelector(".pending-row"));

      const settingsBefore = localStorage.getItem("pa-settings");
      await click("Give up");
      assert.equal(
        doc.querySelector("[role=dialog] h2")?.textContent,
        "Give up this game?",
      );
      await click("Keep playing");
      assert.equal(row("Trades"), "1");
      assert.ok(doc.querySelector(".position-pnl"));
      assert.ok(doc.querySelector(".pending-row"));
      assert.ok(await readTradeScreenshot(screenshot));
      assert.equal(localStorage.getItem("pa-summaries"), savedJson);

      await click("Give up");
      await click("Discard game");
      assert.ok(doc.querySelector(".empty-chart"));
      assert.equal(row("Status"), "Not started");
      assertGameActions(true);
      assert.equal(row("Trades"), "0");
      assert.equal(row("Balance"), balance);
      assert.equal(doc.querySelector(".position-pnl"), null);
      assert.equal(doc.querySelector(".pending-row"), null);
      assert.equal(await readTradeScreenshot(screenshot), null);
      assert.equal(localStorage.getItem("pa-summaries"), savedJson);
      assert.equal(localStorage.getItem("pa-settings"), settingsBefore);
      assert.equal(
        await (await readTradeScreenshot("saved-image-classic"))?.text(),
        "classic",
      );
      assert.equal(
        await (await readTradeScreenshot("saved-image-challenge"))?.text(),
        "challenge",
      );
      await click("Statistics2");
      assert.equal(doc.querySelector(".current-summary"), null);
      await act(async () =>
        doc
          .querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!
          .click(),
      );
    }
    await click("Start a new game");
    assertGameActions(false);
    assert.equal(row("Trades"), "0");
    assert.equal(row("Balance"), "$10,000.00");
    assert.equal(localStorage.getItem("pa-summaries"), savedJson);
  } finally {
    act(() => root.unmount());
    await removeTradeScreenshots([
      screenshot,
      "saved-image-classic",
      "saved-image-challenge",
    ]);
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
