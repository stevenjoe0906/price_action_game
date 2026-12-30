import { unzipSync, strFromU8 } from "fflate";
import type { Candle } from "./engine";
import markets from "./markets.json";
import type { ChallengeSeed } from "./challenge-seed";
export const INTERVALS = ["5m", "15m", "30m", "1h", "4h", "1d"] as const;
export type Interval = (typeof INTERVALS)[number];
export const seconds = (interval: Interval) =>
  ({
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "4h": 14400,
    "1d": 86400,
  })[interval];
export type MarketSymbol = keyof typeof markets;
export const MARKET_SYMBOLS = Object.keys(markets) as MarketSymbol[];
/** Keep known symbols in catalog order, deduplicating stale stored selections. */
export function normalizeMarketSelection(value: unknown): MarketSymbol[] {
  return Array.isArray(value)
    ? MARKET_SYMBOLS.filter((symbol) => value.includes(symbol))
    : [];
}
export function validMarketSelection(value: unknown): value is MarketSymbol[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    normalizeMarketSelection(value).length === value.length
  );
}

export const earliestMarketTime = (symbol: MarketSymbol) =>
  Date.parse(markets[symbol]);
const MIN_HISTORY = 500;
class InsufficientHistoryError extends Error {}
type Raw = [
  number,
  string,
  string,
  string,
  string,
  string,
  number,
  ...unknown[],
];
export type MarketSession = {
  symbol?: MarketSymbol;
  candles: Candle[];
  factor: number;
  cursor: number;
  interval: Interval;
  source: "api" | "local";
  months?: string[];
  endTime?: number;
};
type MarketCatalog = Partial<Record<MarketSymbol, string[]>>;
let manifest: Promise<MarketCatalog | null> | null = null;
let archiveFetch: (path: string) => Promise<Response> = (path) => fetch(path);
/** Configure once for a server runtime; the browser continues using same-origin archives. */
export function configureArchiveFetch(fetcher: (path: string) => Promise<Response>) {
  archiveFetch = fetcher;
  manifest = null;
}
const cache = new Map<string, Candle[]>();
// Raw archives are shared across timeframes; bounded caches avoid tablet memory growth.
const rawCache = new Map<string, Candle[]>();
const rawPending = new Map<string, Promise<Candle[]>>();
const pending = new Map<string, Promise<Candle[]>>();
async function rawMonth(
  month: string,
  symbol: MarketSymbol,
): Promise<Candle[]> {
  const key = `${symbol}-${month}`;
  const cached = rawCache.get(key);
  if (cached) {
    rawCache.delete(key);
    rawCache.set(key, cached);
    return cached;
  }
  if (rawPending.has(key)) return rawPending.get(key)!;
  const task = (async () => {
    const response = await archiveFetch(`/data/${symbol}-5m-${month}.zip`);
    if (!response.ok)
      throw new Error(
        `Historical archive ${symbol} ${month} is missing. Run pnpm data:download, then rebuild.`,
      );
    const rows = parseArchive(new Uint8Array(await response.arrayBuffer()));
    rawCache.set(key, rows);
    if (rawCache.size > 8) rawCache.delete(rawCache.keys().next().value!);
    return rows;
  })();
  rawPending.set(key, task);
  try {
    return await task;
  } finally {
    rawPending.delete(key);
  }
}
export function parseArchive(bytes: Uint8Array): Candle[] {
  const files = unzipSync(bytes);
  const csv = Object.entries(files).find(([name]) =>
    name.endsWith(".csv"),
  )?.[1];
  if (!csv) throw new Error("Historical archive is empty.");
  const result = strFromU8(csv)
    .trim()
    .split("\n")
    .map((line) => line.split(","))
    .filter((r) => /^\d+$/.test(r[0]))
    .map((r) => ({
      time: Number(r[0]) / (Number(r[0]) >= 1e15 ? 1e6 : 1000),
      open: +r[1],
      high: +r[2],
      low: +r[3],
      close: +r[4],
    }))
    .filter(
      (b) =>
        [b.time, b.open, b.high, b.low, b.close].every(Number.isFinite) &&
        b.open > 0 &&
        b.close > 0,
    );
  if (!result.length)
    throw new Error("Historical archive has no valid candles.");
  return result.sort((a, b) => a.time - b.time);
}
export function aggregate(candles: Candle[], interval: Interval): Candle[] {
  const duration = seconds(interval),
    result: Candle[] = [];
  let group: Candle[] = [];
  const flush = () => {
    if (!group.length) return;
    const time = Math.floor(group[0].time / duration) * duration;
    // Never create a higher-timeframe candle from an incomplete group.
    if (
      group.length === duration / 300 &&
      group[0].time === time &&
      group.every((c, i) => c.time === time + i * 300)
    )
      result.push({
        time,
        open: group[0].open,
        high: Math.max(...group.map((c) => c.high)),
        low: Math.min(...group.map((c) => c.low)),
        close: group[group.length - 1].close,
      });
  };
  for (const candle of candles) {
    if (
      group.length &&
      Math.floor(group[0].time / duration) !==
        Math.floor(candle.time / duration)
    ) {
      flush();
      group = [];
    }
    group.push(candle);
  }
  flush();
  return result;
}
async function localMarkets(): Promise<MarketCatalog | null> {
  if (!manifest)
    manifest = (async () => {
      try {
        const response = await archiveFetch("/data/index.json");
        if (!response.ok) return null;
        const data = await response.json();
        const clean = (months: unknown) =>
          Array.isArray(months)
            ? [
                ...new Set(
                  months.filter(
                    (m): m is string =>
                      typeof m === "string" &&
                      /^20\d{2}-(0[1-9]|1[0-2])$/.test(m),
                  ),
                ),
              ].sort()
            : [];
        const catalog: MarketCatalog = {};
        for (const symbol of MARKET_SYMBOLS) {
          const months = clean(
            data.symbols?.[symbol]?.months ??
              (symbol === (data.symbol ?? "BTCUSDT") ? data.months : []),
          );
          const eligibleMonths = months.filter(
            (month) => month >= markets[symbol].slice(0, 7),
          );
          if (eligibleMonths.length) catalog[symbol] = eligibleMonths;
        }
        return Object.keys(catalog).length ? catalog : null;
      } catch {
        return null;
      }
    })();
  return manifest;
}
async function localMonth(
  month: string,
  interval: Interval,
  symbol: MarketSymbol,
): Promise<Candle[]> {
  const key = `${symbol}-${month}-${interval}`;
  if (cache.has(key)) return cache.get(key)!;
  if (pending.has(key)) return pending.get(key)!;
  const task = (async () => {
    const rows = aggregate(await rawMonth(month, symbol), interval);
    cache.set(key, rows);
    if (cache.size > 64) cache.delete(cache.keys().next().value!);
    return rows;
  })();
  pending.set(key, task);
  try {
    return await task;
  } finally {
    pending.delete(key);
  }
}
async function request(
  params: Record<string, string>,
  symbol: MarketSymbol,
): Promise<Raw[]> {
  try {
    const response = await fetch(
      `https://fapi.binance.com/fapi/v1/klines?${new URLSearchParams({ symbol, ...params })}`,
      { signal: AbortSignal.timeout(20_000) },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Unexpected response");
    return rows as Raw[];
  } catch (e) {
    throw new Error(
      `Binance futures data is unavailable (${e instanceof Error ? e.message : "connection error"}). For reliable local replay, run pnpm data:download and restart/rebuild the website. No API key is needed.`,
    );
  }
}
function convert(rows: Raw[], factor: number): Candle[] {
  return rows
    .filter((r) => r[6] < Date.now())
    .map((r) => ({
      time: r[0] / 1000,
      open: +r[1] * factor,
      high: +r[2] * factor,
      low: +r[3] * factor,
      close: +r[4] * factor,
    }))
    .filter((b) =>
      [b.time, b.open, b.high, b.low, b.close].every(Number.isFinite),
    );
}
const normalize = (rows: Candle[], factor: number) =>
  rows.map((b) => ({
    time: b.time,
    open: b.open * factor,
    high: b.high * factor,
    low: b.low * factor,
    close: b.close * factor,
  }));
const monthOf = (time: number) =>
  new Date(time * 1000).toISOString().slice(0, 7);
/** Upper bound only; actual complete candles are checked when opening a chart. */
export function hasPotentialHistory(
  symbol: MarketSymbol,
  interval: Interval,
  months?: string[],
  now = Date.now(),
): boolean {
  if (months && !months.length) return false;
  const ms = seconds(interval) * 1000;
  const start = Math.max(
    earliestMarketTime(symbol),
    months ? Date.parse(`${months[0]}-01T00:00:00Z`) : 0,
  );
  // Avoid loading months for markets that cannot supply 500 bars and
  // at least one future bar (especially newly listed daily charts).
  const last = months ? new Date(`${months.at(-1)}-01T00:00:00Z`) : null;
  if (last) last.setUTCMonth(last.getUTCMonth() + 1);
  const end = Math.min(last?.getTime() ?? Infinity, now);
  return Math.floor(end / ms) - Math.ceil(start / ms) >= MIN_HISTORY + 1;
}
export async function randomSession(
  interval: Interval,
  onProgress?: (message: string) => void,
  preferredSymbol?: MarketSymbol,
  enabledMarkets: readonly MarketSymbol[] = MARKET_SYMBOLS,
): Promise<MarketSession> {
  const enabled = normalizeMarketSelection(enabledMarkets);
  if (!enabled.length)
    throw new Error("Select at least one asset in Settings.");
  onProgress?.("Checking historical data…");
  const catalog = await localMarkets();
  const available = enabled.filter(
    (symbol) =>
      (!catalog || !!catalog[symbol]?.length) &&
      hasPotentialHistory(symbol, interval, catalog?.[symbol]),
  );
  const candidates = preferredSymbol
    ? available.filter((symbol) => symbol === preferredSymbol)
    : available;
  while (candidates.length) {
    const index = preferredSymbol
      ? 0
      : Math.floor(Math.random() * candidates.length);
    const [symbol] = candidates.splice(index, 1);
    try {
      return await symbolSession(
        symbol,
        interval,
        catalog?.[symbol],
        onProgress,
      );
    } catch (error) {
      // A partial archive or late listing may contain less history than
      // its month range suggests. Repick instead of failing an otherwise
      // playable chart. Network and malformed-data errors remain visible.
      if (!(error instanceof InsufficientHistoryError)) throw error;
    }
  }
  throw new Error(
    "Not enough available history for 500 candles and a future bar in the selected assets. Enable more assets in Settings, choose a shorter interval, or download more months with pnpm data:download.",
  );
}
async function symbolSession(
  symbol: MarketSymbol,
  interval: Interval,
  months?: string[],
  onProgress?: (message: string) => void,
): Promise<MarketSession> {
  if (months) {
    // Uniform random timestamp over available months, then reject if insufficient history.
    const duration = seconds(interval);
    const start =
      Math.max(
        earliestMarketTime(symbol),
        Date.parse(`${months[0]}-01T00:00:00Z`),
      ) / 1000;
    onProgress?.("Loading historical archives…");
    const lastRows = await localMonth(
      months[months.length - 1],
      interval,
      symbol,
    );
    if (!lastRows.length) throw new InsufficientHistoryError();
    const end = lastRows[lastRows.length - 1].time;
    const firstPivot =
      Math.ceil(start / duration) * duration + (MIN_HISTORY - 1) * duration;
    const lastPivot = end - duration;
    if (firstPivot > lastPivot) throw new InsufficientHistoryError();
    for (let attempt = 0; attempt < 30; attempt++) {
      const pivot =
        firstPivot +
        Math.floor(Math.random() * (1 + (lastPivot - firstPivot) / duration)) *
          duration;
      const month = monthOf(pivot);
      const index = months.indexOf(month);
      if (index < 0) continue;
      let rows = (await localMonth(month, interval, symbol)).filter(
        (c) => c.time <= pivot,
      );
      let previous = index - 1;
      let loaded = 1;
      while (rows.length < 1500 && previous >= 0) {
        const batch: string[] = [];
        const batchLimit = Math.max(
          1,
          Math.min(
            4,
            Math.ceil(
              (1500 - rows.length) /
                Math.max(1, Math.floor((28 * 86400) / duration)),
            ),
          ),
        );
        // Fetch consecutive history in bounded parallel batches, preserving gaps.
        while (batch.length < batchLimit && previous >= 0) {
          const expected = new Date(`${months[previous + 1]}-01T00:00:00Z`);
          expected.setUTCMonth(expected.getUTCMonth() - 1);
          if (months[previous] !== expected.toISOString().slice(0, 7)) break;
          batch.push(months[previous--]);
        }
        if (!batch.length) break;
        onProgress?.(
          `Preparing historical candles (${loaded + batch.length} archives)…`,
        );
        const history = await Promise.all(
          batch.map((month) => localMonth(month, interval, symbol)),
        );
        loaded += history.length;
        rows = [...history.reverse().flat(), ...rows];
        if (batch.length < batchLimit) break;
      }
      rows = rows.slice(-1500);
      if (rows.length < MIN_HISTORY) continue;
      const factor = 100 / rows[rows.length - 1].close;
      const candles = normalize(rows, factor);
      return {
        symbol,
        candles,
        factor,
        cursor: candles[candles.length - 1].time,
        interval,
        source: "local",
        months,
        endTime: end,
      };
    }
    throw new InsufficientHistoryError();
  }
  onProgress?.("Loading public market data…");
  const ms = seconds(interval) * 1000;
  const latest = Math.floor(Date.now() / ms) * ms - ms;
  const firstPivot =
    Math.ceil(earliestMarketTime(symbol) / ms) * ms + (MIN_HISTORY - 1) * ms;
  const lastPivot = latest - ms;
  if (firstPivot > lastPivot) throw new InsufficientHistoryError();
  for (let attempt = 0; attempt < 5; attempt++) {
    const pivot =
      firstPivot +
      Math.floor(Math.random() * (1 + (lastPivot - firstPivot) / ms)) * ms;
    const rows = await request(
      {
        interval,
        endTime: String(pivot + ms - 1),
        limit: "1500",
      },
      symbol,
    );
    if (rows.length < MIN_HISTORY) continue;
    const factor = 100 / +rows[rows.length - 1][4];
    const candles = convert(rows, factor);
    if (candles.length < MIN_HISTORY) continue;
    return {
      symbol,
      candles,
      factor,
      cursor: candles[candles.length - 1].time,
      interval,
      source: "api",
    };
  }
  throw new InsufficientHistoryError();
}

/** Freeze the available history boundary for a shareable Challenge chart. */
export function pinChartEnd(session: MarketSession): MarketSession {
  const duration = seconds(session.interval);
  return { ...session, endTime: session.endTime ??
    Math.floor(Date.now() / (duration * 1000)) * duration - duration };
}

export function monthsBetween(start: number, end: number): string[] {
  const months: string[] = [];
  const d = new Date(monthOf(start) + "-01T00:00:00Z");
  const last = monthOf(end);
  while (d.toISOString().slice(0, 7) <= last) {
    months.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return months;
}

/** Load precisely the original visible range, without random selection or fallback.
 * The caller verifies the initial fingerprint before committing any new game. */
export async function restoreSeedSession(seed: ChallengeSeed, onProgress?: (message: string) => void): Promise<MarketSession> {
  const { symbol, interval, source, factor, start, cursor, count, endTime } = seed;
  onProgress?.("Loading shared historical chart…");
  let candles: Candle[];
  let months: string[] | undefined;
  if (source === "local") {
    months = seed.months;
    if (!months?.length) throw Error("The shared chart's archive range is invalid.");
    const history = monthsBetween(start, cursor).filter(m => months!.includes(m));
    // Bounded parallel archive loading, just like randomSession.
    const rows: Candle[] = [];
    for (let i = 0; i < history.length; i += 4) {
      rows.push(...(await Promise.all(history.slice(i, i + 4).map(m => localMonth(m, interval, symbol)))).flat());
    }
    candles = normalize(rows.filter(c => c.time >= start && c.time <= cursor), factor);
  } else {
    candles = convert(await request({
      interval, endTime: String((cursor + seconds(interval)) * 1000 - 1), limit: String(count)
    }, symbol), factor).filter(c => c.time >= start && c.time <= cursor);
  }
  if (candles.length !== count || candles[0]?.time !== start || candles.at(-1)?.time !== cursor)
    throw Error("The shared chart's historical data is unavailable or has changed.");
  return { symbol, interval, source, factor, cursor, endTime, candles, ...(months ? { months } : {}) };
}

export async function futureCandles(
  session: MarketSession,
  cursor: number,
): Promise<Candle[]> {
  let candles: Candle[];
  const symbol = session.symbol ?? "BTCUSDT";
  if (session.source === "local") {
    const month = monthOf(cursor);
    const index = session.months!.indexOf(month);
    const current = (await localMonth(month, session.interval, symbol)).filter(
      (c) => c.time > cursor,
    );
    if (current.length) candles = normalize(current, session.factor);
    else if (index >= 0 && index < session.months!.length - 1) {
      const nextMonth = session.months![index + 1];
      const expected = new Date(`${month}-01T00:00:00Z`);
      expected.setUTCMonth(expected.getUTCMonth() + 1);
      if (expected.toISOString().slice(0, 7) !== nextMonth)
        throw new Error(
          "Historical data has a gap. Download the missing month before continuing.",
        );
      candles = normalize(
        await localMonth(nextMonth, session.interval, symbol),
        session.factor,
      );
    } else return [];
  } else {
    candles = convert(
      await request(
        {
          interval: session.interval,
          startTime: String((cursor + seconds(session.interval)) * 1000),
          limit: "1000",
        },
        symbol,
      ),
      session.factor,
    ).filter((c) => c.time > cursor);
  }
  candles = candles
    .filter(c => session.endTime === undefined || c.time <= session.endTime)
    .sort((a, b) => a.time - b.time)
    .filter((c, i, a) => i === 0 || c.time !== a[i - 1].time);
  const duration = seconds(session.interval);
  if (
    candles.length &&
    (candles[0].time !== cursor + duration ||
      candles.some(
        (c, i) => i > 0 && c.time !== candles[i - 1].time + duration,
      ))
  )
    throw new Error(
      "Historical candles contain a gap. Replay paused to avoid inaccurate fills.",
    );
  return candles;
}
