import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import {
  randomSession,
  futureCandles,
  MARKET_SYMBOLS,
  earliestMarketTime,
} from "../lib/market";

test("all six markets are independently selected, cached, normalized and replayed", async () => {
  const oldFetch = globalThis.fetch,
    oldRandom = Math.random,
    oldNow = Date.now;
  Date.now = () => Date.UTC(2026, 11, 23);
  const downloads = new Map<string, number>();
  const months = Object.fromEntries(
    MARKET_SYMBOLS.map((symbol) => [
      symbol,
      symbol === "BTCUSDT" || symbol === "ETHUSDT" ? "2024-01" : "2026-05",
    ]),
  );
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === "/data/index.json")
      return Response.json({
        version: 2,
        symbols: Object.fromEntries(
          MARKET_SYMBOLS.map((symbol) => [
            symbol,
            { months: [months[symbol]] },
          ]),
        ),
      });
    const symbol = MARKET_SYMBOLS.find((symbol) =>
      url.startsWith(`/data/${symbol}-`),
    )!;
    assert.equal(url, `/data/${symbol}-5m-${months[symbol]}.zip`);
    downloads.set(symbol, (downloads.get(symbol) ?? 0) + 1);
    const start = Date.parse(`${months[symbol]}-01T00:00:00Z`);
    const price = 100 + MARKET_SYMBOLS.indexOf(symbol) * 100;
    return new Response(
      zipSync({
        "candles.csv": strToU8(
          Array.from(
            { length: 31 * 288 },
            (_, i) =>
              `${start + i * 300000},${price + i},${price + i + 2},${price + i - 1},${price + i + 1}`,
          ).join("\n"),
        ),
      }),
    );
  }) as typeof fetch;
  try {
    for (const [i, symbol] of MARKET_SYMBOLS.entries()) {
      // Use a nonzero timestamp pick so each archive starts with ample history.
      let pickMarket = true;
      Math.random = () => {
        if (pickMarket) {
          pickMarket = false;
          return (i + 0.5) / MARKET_SYMBOLS.length;
        }
        return 0.5;
      };
      const session = await randomSession("5m");
      assert.equal(session.symbol, symbol);
      assert.equal(session.candles.length, 1500);
      assert.ok(session.candles[0].time * 1000 >= earliestMarketTime(symbol));
      assert.ok(Math.abs(session.candles.at(-1)!.close - 100) < 1e-10);
      const next = await futureCandles(session, session.cursor);
      assert.equal(next[0].time, session.cursor + 300);
      assert.ok(Math.abs(next[0].close - 100 - session.factor) < 1e-10);
      await randomSession("15m", undefined, symbol);
    }
    assert.deepEqual([...downloads.values()], [1, 1, 1, 1, 1, 1]);
    Math.random = () => 0.1;
    assert.equal(
      (await randomSession("5m", undefined, undefined, ["ETHUSDT", "XAUUSDT"]))
        .symbol,
      "ETHUSDT",
    );
    Math.random = () => 0.99;
    assert.equal(
      (await randomSession("5m", undefined, undefined, ["ETHUSDT", "XAUUSDT"]))
        .symbol,
      "XAUUSDT",
    );
    assert.equal(
      (await randomSession("5m", undefined, undefined, ["QQQUSDT"])).symbol,
      "QQQUSDT",
    );
    await assert.rejects(
      randomSession("5m", undefined, "BTCUSDT", ["ETHUSDT"]),
      /Not enough available history/,
    );
    await assert.rejects(
      randomSession("5m", undefined, undefined, []),
      /Select at least one asset/,
    );
    await assert.rejects(randomSession("1d"), /Not enough available history/);
    assert.deepEqual(
      [...downloads.values()],
      [1, 1, 1, 1, 1, 1],
      "Short packs need no daily archive requests",
    );
  } finally {
    globalThis.fetch = oldFetch;
    Math.random = oldRandom;
    Date.now = oldNow;
  }
});
