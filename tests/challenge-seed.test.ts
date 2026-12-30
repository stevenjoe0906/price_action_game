import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import {
  attachChallengeSeed,
  candleFingerprint,
  type ChallengeSeed,
  decodeChallengeSeed,
  encodeChallengeSeed,
  verifySeedCandles,
} from "../lib/challenge-seed";
import {
  configureArchiveFetch,
  futureCandles,
  monthsBetween,
  type MarketSession,
  randomSession,
  restoreSeedSession,
} from "../lib/market";
import {
  canRefreshChart,
  createGame,
  refreshChart,
  finishChart,
} from "../lib/engine";
import { GameService, type ReplaySource, state } from "../mcp/session";
import { SqliteStore } from "../mcp/sqlite";
import { tools } from "../mcp/protocol";
import { summarize } from "../lib/storage";
import { summaryCsv } from "../lib/game-export";

// Independent implementation of the original PA1 JSON wire format, so
// compatibility tests do not depend on the new encoder.
function legacySeed(seed: ChallengeSeed): string {
  const mask =
    seed.source === "local"
      ? monthsBetween(seed.start, seed.endTime)
          .map((m) => (seed.months!.includes(m) ? "1" : "0"))
          .join("")
      : null;
  const fields = [
    seed.symbol,
    seed.interval,
    seed.source,
    seed.start,
    seed.cursor,
    seed.endTime,
    seed.count,
    seed.factor,
    seed.fingerprint,
    seed.challenge.startingBalance,
    seed.challenge.maxDrawdownPercent,
    seed.challenge.targetProfitPercent,
    mask,
  ];
  return "PA1-" + Buffer.from(JSON.stringify(fields)).toString("base64url");
}

test("binary seeds are short, versioned internally, lossless and compatible with PA1", () => {
  const first = Date.UTC(2023, 0, 1) / 1000;
  const endTime = Date.UTC(2026, 10, 30) / 1000;
  const candles = Array.from({ length: 600 }, (_, i) => ({
    time: first + i * 300,
    open: 100,
    close: 100,
    high: 101,
    low: 99,
  }));
  const months = monthsBetween(first, endTime);
  const market: MarketSession = {
    symbol: "BTCUSDT",
    interval: "5m",
    source: "local",
    factor: 0.004896895857715794,
    candles,
    cursor: candles.at(-1)!.time,
    endTime,
    months,
  };
  const challenge = {
    startingBalance: 5000,
    maxDrawdownPercent: 3,
    targetProfitPercent: 10,
  };
  const seed = encodeChallengeSeed(market, challenge);
  assert.equal(seed.length, 46);
  assert.match(seed, /^[A-Za-z0-9_-]+$/);
  assert.ok(!seed.startsWith("PA1-"));
  const decoded = decodeChallengeSeed(seed);
  assert.deepEqual(decoded, {
    symbol: market.symbol,
    interval: market.interval,
    source: market.source,
    start: first,
    cursor: market.cursor,
    endTime,
    count: 600,
    factor: market.factor,
    fingerprint: candleFingerprint(candles),
    months,
    challenge,
  });
  assert.equal(Buffer.from(seed, "base64url")[0], 2);
  assert.deepEqual(decodeChallengeSeed(legacySeed(decoded)), decoded);
  assert.equal(encodeChallengeSeed(market, challenge), seed);

  const sparse = {
    ...market,
    months: months.filter((_, i) => i !== 3 && i !== 17),
  };
  const precise = {
    ...challenge,
    maxDrawdownPercent: 3.141592653589793,
    targetProfitPercent: 2.718281828459045,
  };
  const sparseSeed = encodeChallengeSeed(sparse, precise);
  const restored = decodeChallengeSeed(sparseSeed);
  assert.deepEqual(restored.months, sparse.months);
  assert.deepEqual(restored.challenge, precise);
  assert.equal(restored.factor, market.factor);
  assert.deepEqual(decodeChallengeSeed(legacySeed(restored)), restored);
  const api = decodeChallengeSeed(
    encodeChallengeSeed(
      { ...market, source: "api", months: undefined },
      challenge,
    ),
  );
  assert.equal(api.source, "api");
  assert.equal(api.months, undefined);

  const mutate = (change: (bytes: Buffer) => void) => {
    const bytes = Buffer.from(seed, "base64url");
    change(bytes);
    return bytes.toString("base64url");
  };
  for (const invalid of [
    seed.slice(0, -2),
    seed + "AA",
    mutate((b) => (b[0] = 3)),
    mutate((b) => (b[1] |= 0x80)),
    mutate((b) => (b[1] = 0x47)),
    mutate((b) => (b[33] = 1)),
    mutate((b) => b.fill(0, 16, 24)),
    "PA1-xxx",
  ]) {
    assert.throws(() => decodeChallengeSeed(invalid), /seed/i);
  }
});

test("website and MCP restore the identical shared Challenge chart, rules and future bars", async () => {
  const challenge = {
    startingBalance: 7000,
    maxDrawdownPercent: 4,
    targetProfitPercent: 12,
  };
  const manifest = { symbols: { ETHUSDT: { months: ["2024-01", "2024-02"] } } };
  configureArchiveFetch(async (path) => {
    if (path === "/data/index.json") return Response.json(manifest);
    const month = path.match(/(2024-\d\d)\.zip$/)?.[1];
    if (!month) return new Response("", { status: 404 });
    const first = Date.parse(month + "-01T00:00:00Z");
    const date = new Date(first);
    date.setUTCMonth(date.getUTCMonth() + 1);
    const rows = Array.from(
      { length: (date.getTime() - first) / 300000 },
      (_, i) =>
        `${first + i * 300000},${100 + i / 10000},${101 + i / 10000},99,${100.5 + i / 10000}`,
    ).join("\n");
    return new Response(zipSync({ "data.csv": strToU8(rows) }));
  });
  const random = Math.random;
  Math.random = () => 0.6;
  try {
    const market = await randomSession("5m", undefined, "ETHUSDT");
    const seed = encodeChallengeSeed(market, challenge);
    const decoded = decodeChallengeSeed(seed);
    assert.deepEqual(decoded.challenge, challenge);
    assert.equal(seed.length, 46);
    const oldSeed = legacySeed(decoded);
    assert.deepEqual(decodeChallengeSeed(oldSeed), decoded);
    const restored = await restoreSeedSession(decoded);
    verifySeedCandles(decoded, restored);
    assert.deepEqual(restored.candles, market.candles);
    assert.deepEqual(
      await futureCandles(restored, restored.cursor),
      await futureCandles(market, market.cursor),
    );
    assert.throws(
      () =>
        verifySeedCandles(decoded, {
          ...restored,
          candles: restored.candles.map((c, i) =>
            i === 0 ? { ...c, high: c.high + 1 } : c,
          ),
        }),
      /changed/,
    );
    const g = attachChallengeSeed(
      createGame(
        100,
        market.cursor,
        challenge.startingBalance,
        undefined,
        challenge,
      ),
      market,
    );
    assert.equal(g.seed, seed);
    assert.equal(canRefreshChart(g), true);
    const next = attachChallengeSeed(
      refreshChart(g, 100, market.cursor),
      market,
      seed,
    );
    assert.equal(canRefreshChart(next), false);
    assert.throws(() => refreshChart(next, 100, market.cursor), /seeded/);
    assert.equal(finishChart(next).outcome, "abandoned");
    assert.equal(summarize(next).seed, seed);
    assert.ok(summaryCsv(summarize(next)).includes(seed));

    const replay: ReplaySource = {
      start: async () => {
        throw Error("Seed must not select randomly");
      },
      restore: restoreSeedSession,
      future: futureCandles,
    };
    const store = new SqliteStore(":memory:");
    const service = new GameService(store, replay);
    const result = await service.start("friend", {
      seed,
      startingBalance: 5000,
      interval: "15m",
      maxDrawdownPercent: 3,
    });
    assert.equal(result.seed, seed);
    assert.equal(result.seeded, true);
    assert.deepEqual(result.challenge, challenge);
    assert.equal(result.interval, "5m");
    assert.equal(result.startingBalance, 7000);
    const saved = await service.get("friend", result.gameId);
    assert.deepEqual(saved.visible, market.candles);
    const legacy = await service.start("friend", { seed: oldSeed });
    assert.deepEqual(
      (await service.get("friend", legacy.gameId)).visible,
      market.candles,
    );
    assert.deepEqual(legacy.challenge, challenge);
    assert.equal(legacy.seeded, true);
    await assert.rejects(
      service.run("friend", "refresh_chart", { gameId: result.gameId }),
      /seeded/,
    );
    const stepped = (await service.run("friend", "next_bar", {
      gameId: result.gameId,
    })) as ReturnType<typeof state>;
    const first = (await futureCandles(market, market.cursor))[0];
    assert.deepEqual(stepped.latest, {
      open: first.open,
      high: first.high,
      low: first.low,
      close: first.close,
    });
    assert.equal(stepped.seed, seed);
    assert.equal(
      (await new GameService(store, replay).get("friend", result.gameId)).game
        .seeded,
      true,
    );
    await assert.rejects(
      service.start("friend", { seed, mode: "classic" }),
      /Challenge/,
    );
    await assert.rejects(service.start("friend", { seed: "invalid" }), /seed/);
    assert.ok(
      tools.find((t) => t.name === "start_game")!.inputSchema.properties.seed,
    );
    for (const invalid of [
      "PA2-" + seed.slice(4),
      "PA1-xxx",
      "x".repeat(1025),
      null,
    ])
      assert.throws(() => decodeChallengeSeed(invalid), /seed/);
  } finally {
    Math.random = random;
    configureArchiveFetch((path) => fetch(path));
  }
});
