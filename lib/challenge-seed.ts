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

/** Both seed formats use the existing execution rules and Binance futures data.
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

const LEGACY_PREFIX = "PA1-";
const BINARY_VERSION = 2;
// These IDs are part of the wire format, not the current catalog/order in the UI.
// Never reorder or reuse IDs in version 2.
const SEED_MARKETS: readonly MarketSymbol[] = [
  "BTCUSDT",
  "ETHUSDT",
  "XAUUSDT",
  "XAGUSDT",
  "QQQUSDT",
  "SPYUSDT",
];
const SEED_INTERVALS: readonly Interval[] = [
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "1d",
];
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

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

function decodeBase64url(value: string): Uint8Array {
  const bytes = Uint8Array.from(
    atob(value.replace(/-/g, "+").replace(/_/g, "/")),
    (char) => char.charCodeAt(0),
  );
  // Reject malformed/noncanonical trailing bits and padding aliases.
  if (base64url(bytes) !== value) throw invalid();
  return bytes;
}

/**
 * V2 binary layout (big-endian): version, packed market/timeframe/source,
 * start/cursor/end (u32 Unix seconds), initial count (u16), factor (f64),
 * fingerprint (u32), starting balance (u24), drawdown/target (one byte for
 * common whole percentages, otherwise 255 followed by exact f64), followed
 * by an unsigned varint gap count and sorted missing-month offsets.
 * All archive months are implicit when there are no gaps.
 */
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
  const symbol = SEED_MARKETS.indexOf(market.symbol ?? "BTCUSDT");
  const interval = SEED_INTERVALS.indexOf(market.interval);
  if (
    symbol < 0 ||
    interval < 0 ||
    ![start, market.cursor, endTime].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff,
    ) ||
    market.candles.length > 0xffff ||
    !validChallenge(challenge)
  )
    throw invalid();

  const bytes: number[] = [
    BINARY_VERSION,
    symbol | (interval << 3) | (market.source === "local" ? 0x40 : 0),
  ];
  const scratch = new Uint8Array(8);
  const view = new DataView(scratch.buffer);
  const uint32 = (n: number) => {
    view.setUint32(0, n);
    bytes.push(...scratch.subarray(0, 4));
  };
  const float64 = (n: number) => {
    view.setFloat64(0, n);
    bytes.push(...scratch);
  };
  const percent = (n: number) => {
    if (Number.isInteger(n) && n > 0 && n < 255) bytes.push(n);
    else {
      bytes.push(255);
      float64(n);
    }
  };
  const varint = (n: number) => {
    // All timestamps fit u32, so month indexes/counts fit within 14 bits.
    if (n >= 128) bytes.push((n & 127) | 128, n >>> 7);
    else bytes.push(n);
  };

  uint32(start);
  uint32(market.cursor);
  uint32(endTime);
  view.setUint16(0, market.candles.length);
  bytes.push(...scratch.subarray(0, 2));
  float64(market.factor);
  uint32(parseInt(candleFingerprint(market.candles), 16));
  // Starting balance is a validated integer <= 100,000.
  bytes.push(
    challenge.startingBalance >>> 16,
    (challenge.startingBalance >>> 8) & 255,
    challenge.startingBalance & 255,
  );
  percent(challenge.maxDrawdownPercent);
  percent(challenge.targetProfitPercent);

  const missing =
    market.source === "local"
      ? monthsBetween(start, endTime).flatMap((month, i) =>
          market.months?.includes(month) ? [] : [i],
        )
      : [];
  varint(missing.length);
  for (const index of missing) varint(index);
  const seed = base64url(Uint8Array.from(bytes));
  if (seed.length > MAX_SEED_LENGTH) throw invalid();
  return seed;
}

function decodeBinary(seed: string): ChallengeSeed {
  const bytes = decodeBase64url(seed);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const u8 = () => view.getUint8(offset++);
  const u16 = () => {
    const n = view.getUint16(offset);
    offset += 2;
    return n;
  };
  const u32 = () => {
    const n = view.getUint32(offset);
    offset += 4;
    return n;
  };
  const f64 = () => {
    const n = view.getFloat64(offset);
    offset += 8;
    return n;
  };
  const percent = () => {
    const n = u8();
    return n === 255 ? f64() : n;
  };
  const varint = () => {
    const low = u8();
    if (low < 128) return low;
    const high = u8();
    if (!high || high >= 128) throw invalid();
    return (low & 127) | (high << 7);
  };

  if (u8() !== BINARY_VERSION) throw invalid();
  const packed = u8();
  if (packed & 0x80) throw invalid();
  const symbol = SEED_MARKETS[packed & 7];
  const interval = SEED_INTERVALS[(packed >> 3) & 7];
  const source = packed & 0x40 ? "local" : "api";
  const start = u32();
  const cursor = u32();
  const endTime = u32();
  const count = u16();
  const factor = f64();
  const fingerprint = u32().toString(16).padStart(8, "0");
  const startingBalance = (u8() << 16) | u16();
  const maxDrawdownPercent = percent();
  const targetProfitPercent = percent();
  const gapCount = varint();
  if (gapCount > bytes.length - offset) throw invalid();
  const missingMonths = Array.from({ length: gapCount }, varint);
  if (offset !== bytes.length) throw invalid();
  return validateFields(
    [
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
      null,
    ],
    missingMonths,
  );
}

export function decodeChallengeSeed(value: unknown): ChallengeSeed {
  if (typeof value !== "string") throw invalid();
  const seed = value.trim();
  if (!seed || seed.length > MAX_SEED_LENGTH || !/^[A-Za-z0-9_-]+$/.test(seed))
    throw invalid();
  try {
    if (seed.startsWith(LEGACY_PREFIX)) {
      // Existing shared seeds and saved games remain playable.
      const fields: unknown = JSON.parse(
        atob(
          seed
            .slice(LEGACY_PREFIX.length)
            .replace(/-/g, "+")
            .replace(/_/g, "/"),
        ),
      );
      return validateFields(fields);
    }
    return decodeBinary(seed);
  } catch {
    throw invalid();
  }
}

function validateFields(
  fields: unknown,
  missingMonths?: number[],
): ChallengeSeed {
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
    if (missingMonths !== undefined) {
      // A sorted gap list is canonical; the first/last and cursor month
      // must always be represented by an available archive.
      if (
        missingMonths.some(
          (i, j) =>
            i <= 0 ||
            i >= range.length - 1 ||
            (j > 0 && i <= missingMonths[j - 1]),
        )
      )
        throw invalid();
      const missing = new Set(missingMonths);
      months = range.filter((_, i) => !missing.has(i));
    } else {
      if (
        typeof monthMask !== "string" ||
        !/^1[01]*$/.test(monthMask) ||
        monthMask.length !== range.length ||
        !monthMask.endsWith("1")
      )
        throw invalid();
      months = range.filter((_, i) => monthMask[i] === "1");
    }
    if (!months.includes(monthsBetween(cursor, cursor)[0])) throw invalid();
  } else if (monthMask !== null || missingMonths?.length) throw invalid();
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
