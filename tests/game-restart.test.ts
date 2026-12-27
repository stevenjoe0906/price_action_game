import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";
import { setTestProtection } from "./trading-ui-helper";
import type { Summary } from "../lib/storage";

test("restart requires confirmation, retains trade history and rejects storage/data failures", async (t) => {
  t.mock.method(Math, "random", () => 0.99);
  t.mock.method(Date, "now", () => Date.UTC(2026, 11, 23));
  const dom = new JSDOM('<div id="root"></div>', { url: "https://game.test" });
  const doc = dom.window.document;
  const old = new Map<string, PropertyDescriptor | undefined>();
  let failData = false;
  const fakeFetch = async (input: string | URL | Request) => {
    if (String(input) === "/data/index.json")
      return new Response("", { status: 404 });
    if (failData) return new Response("", { status: 500 });
    return Response.json(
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
  const button = (text: string) => {
    const found = [...doc.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === text,
    );
    assert.ok(found, `Button: ${text}`);
    return found;
  };
  const click = async (text: string) =>
    act(async () => {
      button(text).click();
    });
  const stored = () =>
    JSON.parse(localStorage.getItem("pa-summaries") ?? "[]") as Summary[];
  const assertTradeFees = (trades: Summary["trades"]) => {
    const table = doc.querySelector(".summary-table table")!;
    const index = [...table.querySelectorAll("th")].findIndex(
      (column) => column.textContent === "Fees",
    );
    assert.ok(index >= 0, "Review table includes per-trade fees");
    const rows = [...table.querySelectorAll("tbody tr")];
    assert.equal(rows.length, trades.length);
    for (const [i, trade] of trades.entries()) {
      const cell = rows[i].children[index];
      assert.equal(
        cell.textContent,
        `$${trade.fees.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
      );
      assert.ok(cell.classList.contains("negative"));
      assert.ok(trade.fees > 0);
    }
  };
  try {
    await act(async () => root.render(createElement(TradingGame)));
    await act(async () =>
      doc.querySelector<HTMLButtonElement>(".inline-settings")!.click(),
    );
    assert.equal(
      doc.querySelector("[role=dialog] h2")?.textContent,
      "Settings",
    );
    await act(async () =>
      doc
        .querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!
        .click(),
    );
    await click("Start a new game");
    assert.equal(
      doc.querySelector(".instrument strong")?.textContent,
      "Hidden market",
    );
    assert.ok(!doc.querySelector(".instrument")?.textContent?.includes("SPY"));
    await click("Start trading");
    const risk = () => doc.querySelector(".risk-box")!;
    assert.ok(!risk().textContent?.includes("Est. TP/SL ratio"));
    assert.ok(!risk().textContent?.includes("Risk per trade"));
    assert.ok(doc.querySelector('input[aria-label="Margin allocation"]'));
    const estimate = (label: string) =>
      [...risk().querySelectorAll("div")]
        .find((el) => el.querySelector("span")?.textContent === label)!
        .querySelector("strong")!.textContent;
    const editProtection = (label: string, value: string) =>
      act(() => {
        const input = doc.querySelector<HTMLInputElement>(
          `input[aria-label="${label}"]`,
        )!;
        Object.getOwnPropertyDescriptor(
          dom.window.HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    assert.equal(
      doc.querySelector<HTMLInputElement>('input[aria-label="Stop loss"]')!
        .value,
      "",
    );
    assert.equal(
      doc.querySelector<HTMLInputElement>('input[aria-label="Take profit"]')!
        .value,
      "",
    );
    assert.equal(button("Place long order").disabled, false);
    assert.match(estimate("Est. margin")!, /^\$[\d,.]+$/);
    assert.match(estimate("Est. entry fee")!, /^\$[\d,.]+$/);
    assert.equal(estimate("Est. loss at SL"), "—");
    editProtection("Margin allocation", "0");
    assert.equal(button("Place long order").disabled, true);
    editProtection("Margin allocation", "2");
    assert.equal(button("Place long order").disabled, false);
    assert.equal(estimate("Est. margin"), "$200.00");
    await click("Place long order");
    const pending = doc.querySelector(".pending-row")!;
    assert.ok(pending.textContent?.includes("SL —"));
    assert.ok(pending.textContent?.includes("TP —"));
    await act(async () =>
      pending.querySelector<HTMLButtonElement>("button")!.click(),
    );
    assert.equal(doc.querySelector(".pending-row"), null);
    await click("Start trading");
    const trigger = +doc.querySelector<HTMLInputElement>(
      'input[aria-label="Trigger price"]',
    )!.value;
    editProtection("Stop loss", String(trigger - 1));
    assert.equal(button("Place long order").disabled, false);
    assert.ok(!risk().textContent?.includes("Est. TP/SL ratio"));
    editProtection("Take profit", String(trigger + 0.5));
    assert.equal(estimate("Est. TP/SL ratio"), "0.5R");
    editProtection("Take profit", "");
    assert.ok(!risk().textContent?.includes("Est. TP/SL ratio"));
    editProtection("Stop loss", String(trigger + 1));
    assert.ok(button("Place long order"));
    editProtection("Take profit", String(trigger - 0.5));
    assert.ok(button("Place short order"));
    assert.equal(button("Limit").getAttribute("aria-selected"), "true");
    const inputValue = (label: string) =>
      +doc.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
        .value;
    assert.equal(inputValue("Entry price"), trigger);
    assert.equal(inputValue("Stop loss"), trigger + 1);
    assert.equal(inputValue("Take profit"), trigger - 0.5);
    assert.equal(estimate("Est. TP/SL ratio"), "0.5R");
    assert.equal(doc.querySelector(".position-pnl"), null);
    editProtection("Take profit", String(trigger + 0.5));
    assert.ok(button("Place short order"));
    editProtection("Stop loss", String(trigger - 1));
    assert.ok(button("Place long order"));
    assert.equal(button("Stop market").getAttribute("aria-selected"), "true");
    assert.equal(inputValue("Trigger price"), trigger);
    assert.equal(estimate("Est. TP/SL ratio"), "0.5R");
    const originalFee = estimate("Est. fee");
    await click("Market");
    assert.ok(!risk().textContent?.includes("Est. TP/SL ratio"));
    assert.notEqual(estimate("Est. entry fee"), originalFee);
    assert.equal(button("Open long position").disabled, false);
    await setTestProtection(doc);
    await click("Open long position");
    assert.ok(doc.querySelector(".position-pnl"));
    await click("Restart game");
    assert.equal(stored().length, 0);
    await click("Keep playing");
    assert.ok(doc.querySelector(".position-pnl"));
    await click("Restart game");
    const originalSet = dom.window.Storage.prototype.setItem;
    dom.window.Storage.prototype.setItem = () => {
      throw new Error("quota");
    };
    await click("Save record & restart");
    assert.ok(
      doc.querySelector(".position-pnl"),
      "Storage failure preserves open position",
    );
    assert.ok(
      doc
        .querySelector('[role="alert"]')
        ?.textContent?.includes("Restart canceled"),
    );
    dom.window.Storage.prototype.setItem = originalSet;
    failData = true;
    await click("Restart game");
    await click("Save record & restart");
    assert.ok(
      doc.querySelector(".position-pnl"),
      "Data failure preserves open position",
    );
    assert.equal(stored().length, 0);
    failData = false;
    await click("Restart game");
    await click("Save record & restart");
    assert.equal(doc.querySelector(".position-pnl"), null);
    assert.ok(
      doc.querySelector(".game-status")?.textContent?.includes("10,000.00"),
    );
    const [archive] = stored();
    assert.equal(archive.restarted, true);
    assert.equal(archive.trades.length, 1);
    assert.equal(archive.trades[0].reason, "Game restarted");
    assert.ok(archive.trades[0].plannedRatio! > 0);
    assert.equal(archive.trades[0].source?.factor, 1);
    assert.equal(archive.trades[0].source?.symbol, "SPYUSDT");
    assert.equal(archive.trades.length, 1);
    assert.ok(Math.abs(archive.balance - 10000 - archive.trades[0].net) < 1e-8);
    await click("Statistics1");
    assert.ok(
      doc.querySelector('[role="dialog"]')?.textContent?.includes("Restarted"),
    );
    await act(async () =>
      doc.querySelector<HTMLButtonElement>(".history-list > button")!.click(),
    );
    assertTradeFees(archive.trades);
    await act(async () =>
      doc
        .querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!
        .click(),
    );
    for (let trade = 1; trade <= 30; trade++) {
      await click("Start trading");
      await click("Market");
      if (trade !== 1) await setTestProtection(doc, "long", false);
      assert.equal(
        doc.querySelector<HTMLInputElement>('input[aria-label="Take profit"]')!
          .value,
        "",
      );
      await click("Open long position");
      assert.equal(button("Refresh chart").disabled, true);
      await click("100%");
      if (trade < 30) assert.equal(button("Refresh chart").disabled, false);
    }
    assert.equal(stored().length, 2, "Finished game is archived once");
    assert.equal(
      doc.querySelector(".instrument strong")?.textContent,
      "SPY / USDT",
    );
    assert.ok(
      stored()[0].trades.every((trade) => trade.source?.symbol === "SPYUSDT"),
    );
    assertTradeFees(stored()[0].trades);
    assert.ok(
      Math.abs(
        stored()[0].fees -
          stored()[0].trades.reduce((sum, trade) => sum + trade.fees, 0),
      ) < 1e-8,
    );
    await act(async () =>
      doc
        .querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!
        .click(),
    );
    assert.equal(doc.querySelector(".turn-status"), null);
    assert.equal(doc.querySelector(".restart-game"), null);
    assert.ok(
      doc
        .querySelector(".game-status .game-actions")
        ?.textContent?.includes("New game"),
    );
    await click("New game");
    assert.ok(doc.querySelector(".restart-game"));
    assert.equal(
      doc.querySelector(".game-progress")?.textContent?.trim(),
      "00 / 30",
    );
    assert.equal(
      stored().length,
      2,
      "Starting again does not duplicate completed game",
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
