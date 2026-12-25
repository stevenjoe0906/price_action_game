import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CHALLENGE,
  challengeStats,
  drawdownFloor,
  profitTarget,
  percentToMoney,
  moneyToPercent,
  validChallenge,
  modeOf,
} from "../lib/challenge";
import {
  createGame,
  submitOrder,
  advance,
  closePosition,
  finishChart,
  finishGame,
  refreshChart,
  equity,
  canRefreshChart,
  TRADES_PER_GAME,
  type OrderInput,
} from "../lib/engine";
import {
  summarize,
  loadSettings,
  challengeConfigOf,
  saveSettings,
  defaults,
  upgradeSummary,
  retainSummaries,
  saveSummary,
  loadSummaries,
  clearSummaries,
} from "../lib/storage";
import { summaryCsv, summaryCardSvg, tradesCsv } from "../lib/game-export";
import {
  saveTradeScreenshot,
  readTradeScreenshot,
  clearHistoricalTradeScreenshots,
} from "../lib/trade-screenshots";

const config = DEFAULT_CHALLENGE;
const game = () => createGame(100, 1, 5000, undefined, config);
const order: OrderInput = {
  side: "long",
  type: "market",
  entry: 100,
  sl: 95,
  tp: null,
  risk: 5,
  leverage: 10,
};
const bar = (
  open: number,
  high: number,
  low: number,
  close = open,
  time = 2,
) => ({ open, high, low, close, time });

test("defaults and both unit conversions use initial balance", () => {
  assert.deepEqual(config, {
    startingBalance: 5000,
    maxDrawdownPercent: 3,
    targetProfitPercent: 10,
  });
  assert.equal(drawdownFloor(config), 4850);
  assert.equal(profitTarget(config), 5500);
  assert.equal(percentToMoney(5000, 3), 150);
  assert.equal(moneyToPercent(5000, 150), 3);
  assert.equal(percentToMoney(4000, 10), 400);
  assert.ok(validChallenge(config));
  for (const patch of [
    { maxDrawdownPercent: 0 },
    { maxDrawdownPercent: 101 },
    { targetProfitPercent: 0 },
    { targetProfitPercent: Infinity },
    { startingBalance: 0 },
  ]) {
    const bad = { ...config, ...patch };
    assert.equal(validChallenge(bad), false);
    assert.throws(() =>
      createGame(100, 1, bad.startingBalance, undefined, bad),
    );
  }
});

for (const side of ["long", "short"] as const) {
  test(`${side} challenge fails on an intrabar equity breach even when candle recovers and TP is touched`, () => {
    const opened = submitOrder(game(), {
      ...order,
      side,
      sl: side === "long" ? 95 : 105,
      tp: side === "long" ? 104 : 96,
    });
    const withPending = submitOrder(opened, {
      ...order,
      type: "limit",
      entry: 90,
      sl: 88,
      risk: 0.1,
    });
    const failed = advance(withPending, bar(100, 104.5, 95.5));
    assert.equal(failed.outcome, "failed");
    assert.equal(failed.status, "finished");
    assert.equal(failed.trades.length, 1);
    assert.equal(failed.trades[0].reason, "Challenge drawdown");
    assert.ok(failed.balance < 4850, "forced execution costs are paid");
    assert.ok(failed.maxEquityDrawdown! >= 3);
    assert.equal(failed.position, null);
    assert.equal(failed.orders.length, 0);
    assert.equal(canRefreshChart(failed), false);
    assert.deepEqual(advance(failed, bar(100, 110, 90, 100, 3)), failed);
    assert.throws(() => submitOrder(failed, order));
  });
}

test("a closer stop exits before the later adverse wick; a gap through the floor fails", () => {
  const opened = submitOrder(game(), { ...order, risk: 1, sl: 98 });
  const stopped = advance(opened, bar(100, 101, 90));
  assert.equal(stopped.trades[0].reason, "Stop loss");
  assert.equal(stopped.status, "active");
  assert.ok(stopped.maxEquityDrawdown! < 3);
  const gap = advance(opened, bar(90, 101, 89));
  assert.equal(gap.outcome, "failed");
  assert.equal(gap.trades[0].reason, "Challenge drawdown");
  assert.ok(gap.trades[0].exit < 90);
});

test("pending entry can breach the floor on its fill candle", () => {
  const pending = submitOrder(game(), { ...order, type: "limit", entry: 99 });
  const failed = advance(pending, bar(100, 101, 96));
  assert.equal(failed.outcome, "failed");
  assert.equal(failed.trades.length, 1);
});

test("fee and slippage alone can fail a tight challenge", () => {
  const tight = { ...config, maxDrawdownPercent: 0.01 };
  const failed = submitOrder(createGame(100, 1, 5000, undefined, tight), order);
  assert.equal(failed.outcome, "failed");
  assert.equal(failed.trades.length, 1);
  assert.ok(failed.fees > 0);
});

test("gross profit or unrealized profit alone cannot pass; net realized balance can", () => {
  const opened = submitOrder(game(), { ...order, sl: 98 });
  const floating = advance(opened, bar(100, 106, 99.9, 105));
  assert.ok(equity(floating) > 5500);
  assert.equal(floating.status, "active");
  assert.ok(floating.balance < 5000);
  const passed = closePosition(floating);
  assert.equal(passed.outcome, "passed");
  assert.ok(passed.balance >= 5500);
  const smallTarget = { ...config, targetProfitPercent: 1 };
  const smaller = submitOrder(
    createGame(100, 1, 5000, undefined, smallTarget),
    order,
  );
  const grossTarget = smaller.position!.entry + 50 / smaller.position!.qty;
  const exactGross = closePosition({ ...smaller, last: grossTarget });
  assert.ok(exactGross.balance < 5050);
  assert.equal(exactGross.status, "active");
});

test("partial realized profit passing the target settles remaining exposure only once", () => {
  const opened = submitOrder(game(), { ...order, sl: 98 });
  const floating = advance(opened, bar(100, 112, 99.9, 111));
  const pending = submitOrder(floating, {
    ...order,
    type: "limit",
    entry: 100,
    risk: 0.1,
  });
  const passed = closePosition(pending, 0.5);
  assert.equal(passed.outcome, "passed");
  assert.equal(passed.position, null);
  assert.equal(passed.orders.length, 0);
  assert.equal(passed.trades.length, 1);
  assert.ok(passed.balance >= 5500);
  assert.deepEqual(finishGame(passed), passed);
});

test("static floor remains fixed after gains and chart changes; challenge ignores the Classic trade limit", () => {
  let g = createGame(100, 1, 5000, undefined, config, 5);
  assert.equal(g.tradeLimit, undefined);
  for (let i = 0; i < TRADES_PER_GAME + 3; i++)
    g = closePosition(submitOrder(g, { ...order, risk: 0.01 }));
  assert.equal(g.status, "active");
  assert.equal(g.trades.length, 33);
  g = refreshChart(finishChart(g), 100, 10);
  assert.equal(drawdownFloor(g.challenge!), 4850);
  assert.equal(g.trades.length, 33);
  assert.equal(finishGame(g).outcome, "abandoned");
  // A gain lifts the high-water mark, not the static failure threshold.
  g = { ...g, balance: 5200, peakEquity: 5200 };
  g = submitOrder(g, { ...order, risk: 5, sl: 95 });
  g = advance(g, bar(100, 100.1, 96.5, 97, 11));
  assert.equal(g.status, "active");
  assert.ok(g.maxEquityDrawdown! > 3);
  assert.ok(equity(g) > 4850);
});

test("settlement on exhausted history evaluates the profit target and restart outcome", () => {
  const opened = submitOrder(game(), { ...order, sl: 98 });
  const winning = advance(opened, bar(100, 106, 99.9, 105));
  assert.equal(finishChart(winning).outcome, "passed");
  assert.equal(finishGame(game()).outcome, "abandoned");
});

test("summary export identifies mode and result, including challenge limits and equity drawdown", () => {
  const failed = advance(submitOrder(game(), order), bar(100, 100.1, 96));
  const s = summarize(failed);
  assert.equal(s.mode, "challenge");
  assert.equal(s.outcome, "failed");
  assert.deepEqual(s.challenge, config);
  assert.ok(summaryCsv(s).includes('"challenge_outcome"'));
  assert.ok(summaryCsv(s).includes('"failed"'));
  assert.ok(tradesCsv(s).includes('"challenge"'));
  assert.ok(summaryCardSvg(s).includes("Challenge · FAILED"));
  assert.equal(
    modeOf(upgradeSummary({ ...s, mode: undefined, challenge: undefined })),
    "classic",
  );
  const stats = challengeStats([
    s,
    { ...s, outcome: "passed" },
    { ...s, outcome: "abandoned" },
  ]);
  assert.equal(stats.passRate, 50);
  assert.equal(stats.abandoned, 1);
});

test("history independently retains ten of each mode and clears both without resetting preferences", (t) => {
  const items = new Map<string, string>();
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });
  t.after(() =>
    old
      ? Object.defineProperty(globalThis, "localStorage", old)
      : Reflect.deleteProperty(globalThis, "localStorage"),
  );
  saveSettings({
    ...defaults,
    mode: "challenge",
    startingBalance: config.startingBalance,
    challenge: config,
  });
  const classic = summarize(createGame(100, 1));
  const challenge = summarize(finishGame(game()));
  for (let i = 0; i < 12; i++) {
    saveSummary({ ...classic, id: "c" + i, mode: undefined });
    saveSummary({ ...challenge, id: "p" + i });
  }
  const records = loadSummaries();
  assert.equal(records.length, 20);
  assert.equal(records.filter((s) => s.mode === "classic").length, 10);
  assert.deepEqual(retainSummaries(records), records);
  clearSummaries();
  assert.deepEqual(loadSummaries(), []);
  assert.equal(loadSettings().mode, "challenge");
  assert.deepEqual(challengeConfigOf(loadSettings()), config);
  assert.equal("startingBalance" in loadSettings().challenge, false);
});

test("clearing historical screenshots preserves active-game screenshots even in fallback storage", async () => {
  await saveTradeScreenshot("classic", new Blob(["classic"]));
  await saveTradeScreenshot("challenge", new Blob(["challenge"]));
  await saveTradeScreenshot("active", new Blob(["active"]));
  await clearHistoricalTradeScreenshots(["active"]);
  assert.equal(await readTradeScreenshot("classic"), null);
  assert.equal(await readTradeScreenshot("challenge"), null);
  assert.equal(await (await readTradeScreenshot("active"))!.text(), "active");
  await clearHistoricalTradeScreenshots([]);
});
