import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";
import { setTestProtection } from "./trading-ui-helper";
import { createGame, advance, finishGame, type Candle } from "../lib/engine";
import { DEFAULT_CHALLENGE } from "../lib/challenge";
import { emptyDrawings, drawingHistory } from "../lib/drawings";
import {
  ACTIVE_GAME_KEY,
  saveActiveGame,
  loadActiveGame,
  clearActiveGame,
  type ActiveGameSnapshot,
} from "../lib/active-game";
import type { Summary } from "../lib/storage";

const start = Date.UTC(2024, 0, 1) / 1000;
const candle = (time: number): Candle => ({
  time,
  open: 100,
  high: 100.2,
  low: 99.8,
  close: 100,
});
function snapshot(): ActiveGameSnapshot {
  const candles = [candle(start), candle(start + 300)];
  const game = advance(
    createGame(100, start, 5000, undefined, DEFAULT_CHALLENGE),
    candles[1],
  );
  const drawings = drawingHistory(emptyDrawings, {
    type: "add",
    drawing: {
      id: "drawing-4",
      kind: "text",
      color: "black",
      text: "Review",
      from: { logical: 0, price: 99 },
      to: { logical: 0, price: 99 },
    },
  });
  return {
    id: "active-test",
    game,
    session: {
      symbol: "ETHUSDT",
      interval: "5m",
      cursor: start,
      factor: 1,
      source: "api",
    },
    anchor: 1,
    candles,
    chartFillStart: 0,
    chartTradeStart: 0,
    drawings,
  };
}

function browser(fetchMarket?: typeof fetch) {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://game.test" });
  const doc = dom.window.document;
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: doc,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
    ...(fetchMarket ? { fetch: fetchMarket } : {}),
  })) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  return {
    doc,
    close() {
      dom.window.close();
      for (const [key, descriptor] of old) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    },
  };
}

test("checkpoint round trips account, chart origin, candles and drawing history; rejects inconsistent snapshots", () => {
  const b = browser();
  try {
    assert.equal(loadActiveGame(), null);
    const original = snapshot();
    saveActiveGame(original);
    const copy = loadActiveGame()!;
    assert.deepEqual(copy, JSON.parse(JSON.stringify(original)));
    const raw = JSON.parse(localStorage.getItem(ACTIVE_GAME_KEY)!);
    assert.deepEqual(raw.candles[0], [start, 100, 100.2, 99.8, 100]);
    assert.ok(!("buffer" in raw));
    for (const bad of [
      { ...raw, version: 999 },
      { ...raw, anchor: 2 },
      { ...raw, game: { ...raw.game, time: 0 } },
      { ...raw, session: { ...raw.session, factor: 0 } },
      { ...raw, candles: [raw.candles[0], raw.candles[0]] },
    ]) {
      localStorage.setItem(ACTIVE_GAME_KEY, JSON.stringify(bad));
      assert.throws(loadActiveGame, /damaged or from an unsupported version/);
    }
    clearActiveGame();
    assert.equal(loadActiveGame(), null);
  } finally {
    b.close();
  }
});

test("Classic and Challenge restore without fetching or replaying, continue from the saved cursor, and discard cleanly", async () => {
  let requests = 0;
  const futureRequests: number[] = [];
  const b = browser(async (input) => {
    requests++;
    if (String(input) === "/data/index.json")
      return new Response("", { status: 404 });
    const url = new URL(String(input), "https://game.test");
    const cursor = url.searchParams.get("startTime");
    const first = cursor === null ? start * 1000 : +cursor;
    if (cursor !== null) futureRequests.push(first);
    return Response.json(
      Array.from({ length: 600 }, (_, i) => [
        first + i * 300000,
        "100",
        "100.2",
        "99.8",
        "100",
        "0",
        first + (i + 1) * 300000 - 1,
      ]),
    );
  });
  const { doc } = b;
  let root = createRoot(doc.getElementById("root")!);
  const mount = () => act(async () => root.render(createElement(TradingGame)));
  const reload = async () => {
    await act(async () => root.unmount());
    root = createRoot(doc.getElementById("root")!);
    await mount();
  };
  const button = (label: string) => {
    const found = [...doc.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) =>
        el.textContent?.trim() === label ||
        el.getAttribute("aria-label") === label,
    );
    assert.ok(found, label);
    return found;
  };
  const click = (label: string) => act(async () => button(label).click());
  const open = async () => {
    await click("Start trading");
    await click("Market");
    await setTestProtection(doc);
    await click("Open long position");
    assert.ok(doc.querySelector(".position-pnl"));
  };
  try {
    await mount();
    for (const mode of ["classic", "challenge"]) {
      const choice = doc.querySelector<HTMLInputElement>(
        `input[name="start-mode"][value="${mode}"]`,
      )!;
      await act(async () => choice.click());
      await click("Start a new game");
      assert.equal(loadActiveGame()!.game.mode, mode);
      await open();
      await click("100%");
      await open();
      await click("Start trading");
      await click("Limit");
      await setTestProtection(doc);
      await click("Place long order");
      const before = loadActiveGame()!;
      assert.equal(before.game.trades.length, 1);
      assert.equal(before.game.orders.length, 1);
      assert.ok(before.game.position);
      assert.ok(before.game.trades[0].screenshotId);
      const n = requests;
      await reload();
      assert.equal(
        requests,
        n,
        "no market selection or future requests on recovery",
      );
      assert.equal(doc.querySelector(".empty-chart"), null);
      assert.ok(doc.querySelector(".position-pnl"));
      assert.ok(doc.querySelector(".pending-row"));
      assert.equal(button("Play replay").disabled, false);
      assert.deepEqual(loadActiveGame(), before);
      await act(async () =>
        doc.querySelector<HTMLButtonElement>(".next-button")!.click(),
      );
      const after = loadActiveGame()!;
      assert.equal(futureRequests.at(-1), (before.game.time + 300) * 1000);
      assert.equal(after.id, before.id);
      assert.equal(after.game.time, before.game.time + 300);
      assert.equal(after.game.bars, before.game.bars + 1);
      assert.equal(after.candles.length, before.candles.length + 1);
      assert.equal(after.game.trades.length, 1);
      await reload();
      assert.deepEqual(loadActiveGame(), after);
      await click("Give up");
      await click("Discard game");
      assert.equal(loadActiveGame(), null);
      await reload();
      assert.ok(doc.querySelector(".empty-chart"));
      assert.equal(localStorage.getItem("pa-summaries"), null);
    }
  } finally {
    await act(async () => root.unmount());
    b.close();
  }
});

test("interrupted completion is archived once, and a stale archived checkpoint is not restored", async () => {
  const b = browser();
  let root = createRoot(b.doc.getElementById("root")!);
  const finished = snapshot();
  finished.game = finishGame(finished.game);
  const summaries = () =>
    JSON.parse(localStorage.getItem("pa-summaries") ?? "[]") as Summary[];
  try {
    saveActiveGame(finished);
    await act(async () => root.render(createElement(TradingGame)));
    assert.equal(loadActiveGame(), null);
    assert.equal(summaries().length, 1);
    assert.equal(summaries()[0].id, finished.id);
    await act(async () => root.unmount());
    saveActiveGame(finished);
    root = createRoot(b.doc.getElementById("root")!);
    await act(async () => root.render(createElement(TradingGame)));
    assert.equal(loadActiveGame(), null);
    assert.equal(summaries().length, 1);
    assert.ok(b.doc.querySelector(".empty-chart"));
  } finally {
    await act(async () => root.unmount());
    b.close();
  }
});
