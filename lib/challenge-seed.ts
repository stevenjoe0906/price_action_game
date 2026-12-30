import { validChallenge, type ChallengeConfig } from "./challenge";
import {
  INTERVALS,
  MARKET_SYMBOLS,
  earliestMarketTime,
  monthsBetween,
  seconds,
  type Interval,
  type MarketSymbol,
  type MarketSession,
} from "./market";
import type { Candle } from "./engine";

/** Version 1 uses the existing execution rules and Binance futures data.
 * This is a portable configuration, not a secret or anti-cheat token. */
export type ChallengeSeed = {
  symbol: MarketSymbol;
  interval: Interval;
  source: MarketSession["source"];
  start: number;
  cursor: number;
  endTime: number;
  count: number;
  factor: number;
  fingerprint: string;
  months?: string[];
  challenge: ChallengeConfig;
};

const prefix = "PA1-";
export const MAX_SEED_LENGTH = 1024;
const invalid = () => Error("Invalid or unsupported Challenge seed.");

export function candleFingerprint(candles: Candle[]): string {
  // Detect accidental changes to initial historical data, not a security signature.
  let hash = 2166136261;
  for (const c of candles) {
    const row = [c.time, c.open, c.high, c.low, c.close].join(",") + ";";
    for (let i = 0; i < row.length; i++)
      hash = Math.imul(hash ^ row.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function encodeChallengeSeed(
  market: MarketSession,
  challenge: ChallengeConfig,
): string {
  const endTime =
    market.endTime ??
    Math.floor(Date.now() / (seconds(market.interval) * 1000)) *
      seconds(market.interval) -
      seconds(market.interval);
  const start = market.candles[0]?.time;
  const monthMask =
    market.source === "local"
      ? monthsBetween(start, endTime)
          .map((m) => (market.months?.includes(m) ? "1" : "0"))
          .join("")
      : null;
  const fields = [
    market.symbol ?? "BTCUSDT",
    market.interval,
    market.source,
    market.candles[0]?.time,
    market.cursor,
    endTime,
    market.candles.length,
    market.factor,
    candleFingerprint(market.candles),
    challenge.startingBalance,
    challenge.maxDrawdownPercent,
    challenge.targetProfitPercent,
    monthMask,
  ];
  return (
    prefix +
    btoa(JSON.stringify(fields))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "")
  );
}

export function decodeChallengeSeed(value: unknown): ChallengeSeed {
  if (typeof value !== "string") throw invalid();
  const seed = value.trim();
  if (seed.length > MAX_SEED_LENGTH || !/^PA1-[A-Za-z0-9_-]+$/.test(seed))
    throw invalid();
  let fields: unknown;
  try {
    fields = JSON.parse(
      atob(seed.slice(prefix.length).replace(/-/g, "+").replace(/_/g, "/")),
    );
  } catch {
    throw invalid();
  }
  if (!Array.isArray(fields) || fields.length !== 13) throw invalid();
  const [
    symbol,
    interval,
    source,
    start,
    cursor,
    endTime,
    count,
    factor,
    fingerprint,
    startingBalance,
    maxDrawdownPercent,
    targetProfitPercent,
    monthMask,
  ] = fields;
  const challenge = {
    startingBalance,
    maxDrawdownPercent,
    targetProfitPercent,
  };
  if (
    !MARKET_SYMBOLS.includes(symbol) ||
    !INTERVALS.includes(interval) ||
    !["api", "local"].includes(source) ||
    ![start, cursor, endTime, count].every(Number.isSafeInteger) ||
    start < earliestMarketTime(symbol) / 1000 ||
    cursor < start ||
    endTime <= cursor ||
    endTime > Math.floor(Date.now() / 1000) ||
    count < 500 ||
    count > 1500 ||
    cursor - start < (count - 1) * seconds(interval) ||
    typeof factor !== "number" ||
    !Number.isFinite(factor) ||
    factor <= 0 ||
    typeof fingerprint !== "string" ||
    !/^[0-9a-f]{8}$/.test(fingerprint) ||
    !validChallenge(challenge)
  )
    throw invalid();
  let months: string[] | undefined;
  if (source === "local") {
    const range = monthsBetween(start, endTime);
    if (
      typeof monthMask !== "string" ||
      !/^1[01]*$/.test(monthMask) ||
      monthMask.length !== range.length ||
      !monthMask.endsWith("1")
    )
      throw invalid();
    months = range.filter((_, i) => monthMask[i] === "1");
    if (!months.includes(monthsBetween(cursor, cursor)[0])) throw invalid();
  } else if (monthMask !== null) throw invalid();
  return {
    symbol,
    interval,
    source,
    start,
    cursor,
    endTime,
    count,
    factor,
    fingerprint,
    challenge,
    ...(months ? { months } : {}),
  };
}

export function verifySeedCandles(
  seed: ChallengeSeed,
  market: MarketSession,
): void {
  if (
    market.symbol !== seed.symbol ||
    market.interval !== seed.interval ||
    market.source !== seed.source ||
    market.factor !== seed.factor ||
    market.cursor !== seed.cursor ||
    market.endTime !== seed.endTime ||
    market.candles.length !== seed.count ||
    market.candles[0]?.time !== seed.start ||
    market.candles.at(-1)?.time !== seed.cursor ||
    candleFingerprint(market.candles) !== seed.fingerprint
  ) {
    throw Error(
      "The shared chart's historical data is unavailable or has changed.",
    );
  }
}

export function attachChallengeSeed(
  game: import("./engine").Game,
  market: MarketSession,
  imported?: string,
): import("./engine").Game {
  if (!game.challenge) return game;
  const seed = imported ?? encodeChallengeSeed(market, game.challenge);
  return {
    ...game,
    seed,
    ...(imported ? { seeded: true } : {}),
    chartSeeds: [...(game.chartSeeds ?? []), seed],
  };
}
