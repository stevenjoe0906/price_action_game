import { test } from "node:test";
import assert from "node:assert/strict";
import {
  randomSession,
  futureCandles,
  MARKET_SYMBOLS,
  earliestMarketTime,
  seconds,
  type Interval,
} from "../lib/market";

test("API startup respects each market's launch date and future replay keeps the selected market", async () => {
  const original = globalThis.fetch,
    random = Math.random,
    oldNow = Date.now;
  Date.now = () => Date.UTC(2026, 11, 23);
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input) === "/data/index.json")
      return new Response("", { status: 404 });
    const url = new URL(String(input));
    const symbol = url.searchParams.get(
      "symbol",
    ) as (typeof MARKET_SYMBOLS)[number];
    const ms = seconds(url.searchParams.get("interval") as Interval) * 1000;
    calls.push(symbol);
    const end = Number(url.searchParams.get("endTime"));
    const earliest = earliestMarketTime(symbol);
    const start = url.searchParams.has("startTime")
      ? Number(url.searchParams.get("startTime"))
      : Math.max(earliest, end + 1 - 600 * ms);
    assert.ok(start >= earliest);
    if (end) assert.ok(end >= earliest + 500 * ms - 1);
    const price = 100 + MARKET_SYMBOLS.indexOf(symbol) * 100;
    const length = end ? Math.min(600, Math.floor((end + 1 - start) / ms)) : 5;
    return Response.json(
      Array.from({ length }, (_, i) => [
        start + i * ms,
        String(price),
        String(price + 2),
        String(price - 1),
        String(price + 1),
        "0",
        start + (i + 1) * ms - 1,
      ]),
    );
  }) as typeof fetch;
  try {
    for (const [i, symbol] of MARKET_SYMBOLS.entries()) {
      Math.random = () => (i + 0.1) / MARKET_SYMBOLS.length;
      const s = await randomSession("5m");
      assert.equal(s.symbol, symbol);
      assert.ok(s.candles[0].time * 1000 >= earliestMarketTime(symbol));
      assert.ok(s.candles.length >= 500);
      assert.ok(Math.abs(s.candles.at(-1)!.close - 100) < 1e-10);
      await futureCandles(s, s.cursor);
      assert.deepEqual(calls.splice(0), [symbol, symbol]);
    }
    Math.random = () => 0.99;
    assert.equal((await randomSession("1d")).symbol, "ETHUSDT");
    assert.deepEqual(calls.splice(0), ["ETHUSDT"]);
    await assert.rejects(
      randomSession("1d", undefined, "QQQUSDT"),
      /Not enough/,
    );
    assert.deepEqual(calls, []);
    // BTC/ETH could supply daily history, but never silently override the selection.
    await assert.rejects(
      randomSession("1d", undefined, undefined, ["SPYUSDT", "XAUUSDT"]),
      /selected assets/,
    );
    assert.deepEqual(calls, []);
    assert.equal(
      (await randomSession("1d", undefined, undefined, ["BTCUSDT", "QQQUSDT"]))
        .symbol,
      "BTCUSDT",
    );
    assert.deepEqual(calls.splice(0), ["BTCUSDT"]);
    assert.equal(
      (await randomSession("5m", undefined, undefined, ["XAGUSDT"])).symbol,
      "XAGUSDT",
    );
    assert.deepEqual(calls.splice(0), ["XAGUSDT"]);
  } finally {
    globalThis.fetch = original;
    Math.random = random;
    Date.now = oldNow;
  }
});
