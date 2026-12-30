import { validChallenge } from "./challenge";
import { decodeChallengeSeed, verifySeedCandles } from "./challenge-seed";
import { emptyDrawings, type Drawing, type DrawingHistory } from "./drawings";
import {
  validStartingBalance,
  validTradeLimit,
  type Candle,
  type Game,
} from "./engine";
import { INTERVALS, MARKET_SYMBOLS, type MarketSession } from "./market";

export const ACTIVE_GAME_KEY = "pa-active-game";
const VERSION = 1;
export type ActiveGameSnapshot = {
  id: string;
  game: Game;
  session: Omit<MarketSession, "candles">;
  // The initial chart history length is the blind-mode bar-number origin.
  anchor: number;
  candles: Candle[];
  chartFillStart: number;
  chartTradeStart: number;
  drawings: DrawingHistory;
};

export function activeGameId(): string {
  return `active-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

// Keep one atomic, synchronous checkpoint, with compact OHLC tuples and no
// pre-fetched future candles. A refresh immediately after a fill must not roll
// back the engine while keeping an advanced chart (or vice versa).
export function saveActiveGame(snapshot: ActiveGameSnapshot) {
  const { candles, ...rest } = snapshot;
  localStorage.setItem(
    ACTIVE_GAME_KEY,
    JSON.stringify({
      version: VERSION,
      ...rest,
      candles: candles.map(({ time, open, high, low, close }) => [
        time,
        open,
        high,
        low,
        close,
      ]),
    }),
  );
}
export function clearActiveGame() {
  localStorage.removeItem(ACTIVE_GAME_KEY);
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number =>
  finite(value) && value > 0;
const integer = (value: unknown): value is number =>
  finite(value) && Number.isSafeInteger(value) && value >= 0;
const numeric = (value: Record<string, unknown>, keys: string[]) =>
  keys.every((key) => finite(value[key]));
const side = (value: unknown) => value === "long" || value === "short";
const protection = (value: unknown) => value === null || positive(value);
const order = (value: unknown) =>
  record(value) &&
  integer(value.id) &&
  side(value.side) &&
  ["market", "limit", "stop", "stop-limit"].includes(String(value.type)) &&
  positive(value.entry) &&
  positive(value.qty) &&
  positive(value.leverage) &&
  protection(value.sl) &&
  protection(value.tp) &&
  (value.type !== "stop-limit" || positive(value.limit));
const position = (value: unknown) =>
  value === null ||
  (record(value) &&
    side(value.side) &&
    positive(value.qty) &&
    positive(value.entry) &&
    positive(value.leverage) &&
    positive(value.initialQty) &&
    integer(value.opened) &&
    numeric(value, ["gross", "fees"]) &&
    protection(value.sl) &&
    protection(value.tp));
const trade = (value: unknown) =>
  record(value) &&
  integer(value.id) &&
  side(value.side) &&
  positive(value.entry) &&
  positive(value.exit) &&
  positive(value.qty) &&
  numeric(value, ["gross", "fees", "net"]) &&
  integer(value.opened) &&
  integer(value.closed) &&
  typeof value.reason === "string" &&
  (value.screenshotId === undefined || typeof value.screenshotId === "string");
const fill = (value: unknown) =>
  record(value) &&
  integer(value.time) &&
  side(value.side) &&
  positive(value.price) &&
  positive(value.qty) &&
  finite(value.fee) &&
  typeof value.action === "string";
function validGame(value: unknown): value is Game {
  if (
    !record(value) ||
    !validStartingBalance(value.startingBalance) ||
    !numeric(value, ["balance", "fees"]) ||
    !positive(value.last) ||
    !integer(value.time) ||
    !integer(value.bars) ||
    !integer(value.nextId) ||
    value.nextId < 1 ||
    typeof value.notice !== "string" ||
    typeof value.liquidated !== "boolean" ||
    !["active", "chart-ended", "finished"].includes(String(value.status)) ||
    !Array.isArray(value.orders) ||
    !value.orders.every(order) ||
    !position(value.position) ||
    !Array.isArray(value.trades) ||
    !value.trades.every(trade) ||
    !Array.isArray(value.fills) ||
    !value.fills.every(fill)
  )
    return false;
  if (
    value.status !== "active" &&
    (value.position !== null || value.orders.length)
  )
    return false;
  if (value.mode === "challenge") {
    const c = value.challenge;
    if (
      !record(c) ||
      !finite(c.startingBalance) ||
      !finite(c.maxDrawdownPercent) ||
      !finite(c.targetProfitPercent) ||
      c.startingBalance !== value.startingBalance ||
      !validChallenge({
        startingBalance: c.startingBalance,
        maxDrawdownPercent: c.maxDrawdownPercent,
        targetProfitPercent: c.targetProfitPercent,
      }) ||
      !finite(value.peakEquity) ||
      !finite(value.maxEquityDrawdown)
    )
      return false;
  } else if (value.mode !== "classic" || !validTradeLimit(value.tradeLimit))
    return false;
  return true;
}
const point = (value: unknown) =>
  record(value) && finite(value.logical) && finite(value.price);
const drawing = (value: unknown): value is Drawing =>
  record(value) &&
  typeof value.id === "string" &&
  [
    "trend",
    "ray",
    "horizontal",
    "vertical",
    "rectangle",
    "highlight-rectangle",
    "measure",
    "fib",
    "fib-extension",
    "gann-box",
    "text",
    "arrow-up",
    "arrow-down",
  ].includes(String(value.kind)) &&
  ["blue", "accent", "green", "red", "black", "amber"].includes(
    String(value.color),
  ) &&
  point(value.from) &&
  point(value.to) &&
  (value.third === undefined || point(value.third)) &&
  (value.text === undefined || typeof value.text === "string");
function drawingList(value: unknown): value is Drawing[] {
  return (
    Array.isArray(value) &&
    value.every(drawing) &&
    new Set(value.map((d) => d.id)).size === value.length
  );
}
function validDrawingHistory(value: unknown): value is DrawingHistory {
  return (
    record(value) &&
    drawingList(value.present) &&
    Array.isArray(value.past) &&
    value.past.every(drawingList) &&
    Array.isArray(value.future) &&
    value.future.every(drawingList)
  );
}
function validSession(value: unknown): value is ActiveGameSnapshot["session"] {
  return (
    record(value) &&
    (value.symbol === undefined ||
      MARKET_SYMBOLS.some((s) => s === value.symbol)) &&
    INTERVALS.some((i) => i === value.interval) &&
    positive(value.factor) &&
    integer(value.cursor) &&
    (value.source === "api" ||
      (value.source === "local" &&
        Array.isArray(value.months) &&
        value.months.length > 0 &&
        value.months.every(
          (m) => typeof m === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(m),
        ))) &&
    (value.endTime === undefined || integer(value.endTime))
  );
}

/** A damaged or incompatible checkpoint must not be used by the game engine. */
export function loadActiveGame(): ActiveGameSnapshot | null {
  const raw = localStorage.getItem(ACTIVE_GAME_KEY);
  if (raw === null) return null;
  const invalid = () =>
    new Error("The saved game is damaged or from an unsupported version.");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw invalid();
  }
  if (
    !record(value) ||
    value.version !== VERSION ||
    typeof value.id !== "string" ||
    !value.id ||
    !validGame(value.game) ||
    !validSession(value.session) ||
    !Array.isArray(value.candles) ||
    !integer(value.anchor) ||
    value.anchor < 1 ||
    value.anchor > value.candles.length ||
    !integer(value.chartFillStart) ||
    value.chartFillStart > value.game.fills.length ||
    !integer(value.chartTradeStart) ||
    value.chartTradeStart > value.game.trades.length ||
    value.candles.length !== value.anchor + value.game.bars
  )
    throw invalid();
  const candles: Candle[] = [];
  for (const row of value.candles) {
    if (
      !Array.isArray(row) ||
      row.length !== 5 ||
      !integer(row[0]) ||
      !row.slice(1).every(positive) ||
      (candles.length && row[0] <= candles.at(-1)!.time)
    )
      throw invalid();
    const [time, open, high, low, close] = row as [
      number,
      number,
      number,
      number,
      number,
    ];
    candles.push({ time, open, high, low, close });
  }
  const last = candles.at(-1)!;
  if (
    last.time !== value.game.time ||
    last.close !== value.game.last ||
    candles[value.anchor - 1].time !== value.session.cursor
  )
    throw invalid();
  if (value.game.seeded) {
    try {
      const seed = decodeChallengeSeed(value.game.seed);
      const c = value.game.challenge;
      if (!c || c.startingBalance !== seed.challenge.startingBalance ||
        c.maxDrawdownPercent !== seed.challenge.maxDrawdownPercent ||
        c.targetProfitPercent !== seed.challenge.targetProfitPercent) throw invalid();
      verifySeedCandles(seed, { ...value.session, candles: candles.slice(0, value.anchor) });
    } catch { throw invalid(); }
  }
  return {
    id: value.id,
    game: value.game,
    session: value.session,
    anchor: value.anchor,
    candles,
    chartFillStart: value.chartFillStart,
    chartTradeStart: value.chartTradeStart,
    // Drawing corruption is isolated from the account/replay data.
    drawings: validDrawingHistory(value.drawings)
      ? value.drawings
      : emptyDrawings,
  };
}
