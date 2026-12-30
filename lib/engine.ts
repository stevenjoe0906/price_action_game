import {
  drawdownFloor,
  profitTarget,
  validChallenge,
  type ChallengeConfig,
  type ChallengeOutcome,
  type GameMode,
} from "./challenge";
import { profitLossRatio } from "./trade-ratio";
import type { MarketSymbol } from "./market";
export const FEE = 0.0005;
export const SLIPPAGE = 0.0001;
export const MAINTENANCE = 0.005;
export const INITIAL_BALANCE = 10_000;
/** Default and inclusive limits for a Classic game's completed position cycles. */
export const TRADES_PER_GAME = 30;
export const MIN_TRADE_LIMIT = 5;
export const MAX_TRADE_LIMIT = 100;
export const validTradeLimit = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= MIN_TRADE_LIMIT &&
  value <= MAX_TRADE_LIMIT;
/** Older Classic records used a fixed target of 30. */
export const tradeLimitOf = (record: { tradeLimit?: number }) =>
  validTradeLimit(record.tradeLimit) ? record.tradeLimit : TRADES_PER_GAME;
export const MIN_STARTING_BALANCE = 10;
export const MAX_STARTING_BALANCE = 100_000;
export const validStartingBalance = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= MIN_STARTING_BALANCE &&
  value <= MAX_STARTING_BALANCE;
/** Older saved summaries used the fixed default balance. */
export const startingBalanceOf = (record: { startingBalance?: number }) =>
  validStartingBalance(record.startingBalance)
    ? record.startingBalance
    : INITIAL_BALANCE;
export type Side = "long" | "short";
export type OrderType = "market" | "limit" | "stop" | "stop-limit";
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};
/** A decision summary supplied by the caller before a simulated action.
 * Bar numbers are relative to the replay, not market timestamps. */
export type TradeDecision = {
  action: "Entry" | "Addition" | "Opposite order" | "Protection update" | "Partial close" | "Close";
  comment: string;
  bar: number;
  executionBar?: number;
};
export type Order = {
  /** Entry-plan reward/risk, quantity-weighted for additions; unchanged by exit edits. */
  plannedRatio?: number | null;
  id: number;
  side: Side;
  type: OrderType;
  entry: number;
  limit?: number;
  triggered?: boolean;
  sl: number | null;
  tp: number | null;
  qty: number;
  leverage: number;
  comment?: string;
  commentBar?: number;
};
export type Position = {
  /** Entry-plan reward/risk, quantity-weighted for additions; unchanged by exit edits. */
  plannedRatio?: number | null;
  side: Side;
  qty: number;
  entry: number;
  sl: number | null;
  tp: number | null;
  leverage: number;
  opened: number;
  gross: number;
  fees: number;
  initialQty: number;
  decisions?: TradeDecision[];
};
export type TradeSource = {
  factor?: number;
  symbol: MarketSymbol;
  interval?: string;
};
export type Trade = {
  source?: TradeSource;
  balance?: number;
  screenshotId?: string;
  /** Entry-plan reward/risk, quantity-weighted for additions; unchanged by exit edits. */
  plannedRatio?: number | null;
  id: number;
  side: Side;
  entry: number;
  exit: number;
  qty: number;
  gross: number;
  fees: number;
  net: number;
  opened: number;
  closed: number;
  reason: string;
  decisions?: TradeDecision[];
};
export type Fill = {
  time: number;
  price: number;
  side: Side;
  action: string;
  qty: number;
  fee: number;
};
export type Game = {
  seed?: string;
  seeded?: boolean;
  chartSeeds?: string[];
  mode?: GameMode;
  challenge?: ChallengeConfig;
  tradeLimit?: number;
  outcome?: ChallengeOutcome;
  peakEquity?: number;
  maxEquityDrawdown?: number;
  startingBalance: number;
  balance: number;
  fees: number;
  position: Position | null;
  orders: Order[];
  trades: Trade[];
  fills: Fill[];
  source?: TradeSource;
  status: "active" | "chart-ended" | "finished";
  last: number;
  time: number;
  bars: number;
  nextId: number;
  notice: string;
  liquidated: boolean;
};
export type OrderInput = {
  side: Side;
  type: OrderType;
  entry: number;
  limit?: number;
  sl: number | null;
  tp: number | null;
  leverage: number;
  risk: number;
  /** Percentage of balance allocated as margin when SL is unset. */
  marginPercent?: number;
  comment?: string;
};
const direction = (s: Side) => (s === "long" ? 1 : -1);
const copy = (g: Game): Game => structuredClone(g);
export const unrealized = (g: Game, price = g.last) =>
  g.position
    ? (price - g.position.entry) * g.position.qty * direction(g.position.side)
    : 0;
export const equity = (g: Game, price = g.last) =>
  g.balance + unrealized(g, price);
export const margin = (g: Game) =>
  g.position ? (g.position.qty * g.position.entry) / g.position.leverage : 0;
export const orderNotionalPrice = (
  order: Pick<Order, "type" | "entry" | "limit">,
) => (order.type === "stop-limit" ? order.limit! : order.entry);
export const slip = (price: number, side: Side) =>
  price * (1 + direction(side) * SLIPPAGE);
/** Chart/trigger price at which closing the remainder at market would make
 * the entire position cycle net zero, including paid fees, partial closes,
 * the final exit fee and adverse market-exit slippage (assuming no gap).
 */
export function breakevenPrice(p: Position): number | null {
  if (
    ![p.qty, p.entry, p.gross, p.fees].every(Number.isFinite) ||
    p.qty <= 0 ||
    p.entry <= 0
  )
    return null;
  const d = direction(p.side);
  const fill = (d * p.entry + (p.fees - p.gross) / p.qty) / (d - FEE);
  const mark = fill / (1 - d * SLIPPAGE);
  return Number.isFinite(mark) && mark > 0 ? mark : null;
}
export function createGame(
  last: number,
  time: number,
  startingBalance = INITIAL_BALANCE,
  source?: TradeSource,
  challenge?: ChallengeConfig,
  tradeLimit = TRADES_PER_GAME,
): Game {
  if (!validStartingBalance(startingBalance))
    throw new Error(
      "Starting balance must be a whole number from 10 to 100,000 USDT.",
    );
  if (
    challenge &&
    (!validChallenge(challenge) ||
      challenge.startingBalance !== startingBalance)
  )
    throw new Error(
      "Enter valid challenge balance, drawdown and profit target.",
    );
  if (!challenge && !validTradeLimit(tradeLimit))
    throw new Error("Trade count must be a whole number from 5 to 100.");
  return {
    mode: challenge ? "challenge" : "classic",
    ...(challenge
      ? {
          challenge: { ...challenge },
          peakEquity: startingBalance,
          maxEquityDrawdown: 0,
        }
      : { tradeLimit }),
    startingBalance,
    balance: startingBalance,
    fees: 0,
    position: null,
    orders: [],
    trades: [],
    fills: [],
    source,
    status: "active",
    last,
    time,
    bars: 0,
    nextId: 1,
    notice: "",
    liquidated: false,
  };
}
export function liquidationPrice(g: Game): number | null {
  const p = g.position;
  if (!p) return null;
  return Math.max(
    0,
    p.side === "long"
      ? (p.qty * p.entry - g.balance) / (p.qty * (1 - MAINTENANCE))
      : (g.balance + p.qty * p.entry) / (p.qty * (1 + MAINTENANCE)),
  );
}
function recordFill(
  g: Game,
  side: Side,
  qty: number,
  price: number,
  action: string,
) {
  const fee = qty * price * FEE;
  g.balance -= fee;
  g.fees += fee;
  g.fills.push({ time: g.time, side, qty, price, action, fee });
  return fee;
}
function addDecision(p: Position, decision?: TradeDecision) {
  if (decision) (p.decisions ??= []).push(decision);
}
function orderDecision(g: Game, o: Order, action: TradeDecision["action"]): TradeDecision | undefined {
  if (!o.comment) return undefined;
  const bar = o.commentBar ?? g.bars;
  return { action, comment: o.comment, bar, ...(bar !== g.bars ? { executionBar: g.bars } : {}) };
}
function close(g: Game, qty: number, price: number, reason: string, decision?: TradeDecision) {
  const p = g.position!;
  qty = Math.min(qty, p.qty);
  const gross = (price - p.entry) * qty * direction(p.side);
  const fee = recordFill(
    g,
    p.side === "long" ? "short" : "long",
    qty,
    price,
    reason,
  );
  g.balance += gross;
  p.gross += gross;
  p.fees += fee;
  p.qty -= qty;
  addDecision(p, decision);
  if (p.qty < 1e-8) {
    g.trades.push({
      id: g.nextId++,
      side: p.side,
      entry: p.entry,
      exit: price,
      qty: p.initialQty,
      gross: p.gross,
      fees: p.fees,
      net: p.gross - p.fees,
      opened: p.opened,
      closed: g.time,
      reason,
      plannedRatio: p.plannedRatio ?? null,
      source: g.source,
      balance: g.balance,
      ...(p.decisions?.length ? { decisions: p.decisions } : {}),
    });
    g.position = null;
    if (!g.challenge && g.trades.length >= tradeLimitOf(g)) {
      g.orders = [];
      g.status = "finished";
      g.notice = `${tradeLimitOf(g)} trades completed. Your game has ended.`;
    }
  }
}
/** Track sampled equity using the same conservative adverse-first OHLC model as protection. */
function sampleEquity(g: Game, price: number) {
  if (!g.challenge) return;
  const value = equity(g, price);
  const peak = Math.max(g.peakEquity ?? g.startingBalance, value);
  g.peakEquity = peak;
  g.maxEquityDrawdown = Math.max(
    g.maxEquityDrawdown ?? 0,
    ((peak - value) / peak) * 100,
  );
}
function endChallenge(g: Game, outcome: "passed" | "failed", price: number) {
  g.orders = [];
  if (g.position)
    close(
      g,
      g.position.qty,
      slip(price, g.position.side === "long" ? "short" : "long"),
      outcome === "failed" ? "Challenge drawdown" : "Challenge target",
    );
  sampleEquity(g, price);
  g.outcome = outcome;
  g.status = "finished";
  g.notice =
    outcome === "passed"
      ? "Challenge passed! Profit target reached."
      : "Challenge failed. Maximum drawdown reached.";
}
/** Balance reflects realized P&L including every paid fee, even on partial closes. */
function checkChallenge(g: Game, price: number) {
  if (!g.challenge || g.status !== "active") return;
  sampleEquity(g, price);
  const floor = drawdownFloor(g.challenge);
  const target = profitTarget(g.challenge);
  const epsilon = Math.min(
    g.startingBalance * 1e-12,
    (g.startingBalance - floor) / 2,
    (target - g.startingBalance) / 2,
  );
  if (equity(g, price) <= floor + epsilon) endChallenge(g, "failed", price);
  else if (g.balance >= target - epsilon) endChallenge(g, "passed", price);
}
function execute(g: Game, o: Order, price: number, mark = price): boolean {
  // Apply fills to a candidate first: a rejected reversal must leave the old position untouched.
  const candidate = copy(g);
  let qty = o.qty;
  if (candidate.position && candidate.position.side !== o.side) {
    const reduction = Math.min(qty, candidate.position.qty);
    close(candidate, reduction, price, "Opposite order", orderDecision(candidate, o, "Opposite order"));
    qty -= reduction;
    checkChallenge(candidate, mark);
  }
  if (candidate.status === "active" && qty > 1e-8) {
    const p = candidate.position;
    const totalQty = qty + (p?.qty ?? 0);
    const entry = (qty * price + (p ? p.qty * p.entry : 0)) / totalQty;
    const fee = qty * price * FEE;
    const projectedEquity = equity(candidate, price) - fee;
    const reserved = candidate.orders
      .filter((order) => order.id !== o.id)
      .reduce(
        (sum, order) =>
          sum + (order.qty * orderNotionalPrice(order)) / order.leverage,
        0,
      );
    if (
      (totalQty * entry) / o.leverage + reserved > projectedEquity ||
      projectedEquity <= 0
    ) {
      g.notice =
        "Order rejected: insufficient available margin. Reduce order size or increase leverage.";
      return false;
    }
    const paid = recordFill(candidate, o.side, qty, price, "Entry");
    candidate.position = {
      side: o.side,
      qty: totalQty,
      entry,
      sl: o.sl,
      tp: o.tp,
      leverage: o.leverage,
      opened: p?.opened ?? g.time,
      gross: p?.gross ?? 0,
      fees: (p?.fees ?? 0) + paid,
      initialQty: (p?.initialQty ?? 0) + qty,
      ...(p?.decisions?.length ? { decisions: p.decisions } : {}),
      plannedRatio: !p
        ? (o.plannedRatio ?? null)
        : p.plannedRatio != null && o.plannedRatio != null
          ? (p.plannedRatio * p.initialQty + o.plannedRatio * qty) /
            (p.initialQty + qty)
          : null,
    };
    addDecision(candidate.position, orderDecision(candidate, o, p ? "Addition" : "Entry"));
  }
  checkChallenge(candidate, mark);
  Object.assign(g, candidate);
  return true;
}
/** Use a stop-distance risk budget when an SL is specified; otherwise size
 * from the explicitly allocated leveraged margin. No synthetic exit is created. */
export function orderQuantity(
  entry: number,
  sl: number | null,
  riskAmount: number,
  marginNotional: number,
): number {
  const qty =
    sl === null ? marginNotional / entry : riskAmount / Math.abs(entry - sl);
  return Number.isFinite(entry) &&
    entry > 0 &&
    (sl === null || (Number.isFinite(sl) && sl > 0)) &&
    Number.isFinite(qty) &&
    qty > 0
    ? qty
    : 0;
}

export function marginOrderNotional(
  balance: number,
  marginPercent: number,
  leverage: number,
): number {
  return Number.isFinite(marginPercent) &&
    marginPercent > 0 &&
    marginPercent <= 100
    ? (balance * marginPercent * leverage) / 100
    : 0;
}

export function submitOrder(original: Game, input: OrderInput): Game {
  const g = copy(original);
  g.notice = "";
  if (g.status !== "active") throw new Error("Start an active chart first.");
  const entry =
    input.type === "market" ? slip(g.last, input.side) : input.entry;
  if (
    input.type === "stop-limit" &&
    (!Number.isFinite(input.limit) ||
      input.limit! <= 0 ||
      (input.side === "long" ? input.limit! < entry : input.limit! > entry))
  )
    throw new Error(
      "A stop-limit buy needs a limit at or above its trigger; a sell needs a limit at or below it.",
    );
  const sizingEntry = input.type === "stop-limit" ? input.limit! : entry;
  if (
    ![entry, input.risk, input.leverage].every(Number.isFinite) ||
    entry <= 0 ||
    (input.sl !== null && (!Number.isFinite(input.sl) || input.sl <= 0)) ||
    input.risk <= 0 ||
    input.risk > 100 ||
    ![2, 3, 5, 10].includes(input.leverage)
  )
    throw new Error("Enter valid prices, leverage, and risk (0–100%).");
  if (
    input.sl !== null &&
    (input.side === "long" ? input.sl >= sizingEntry : input.sl <= sizingEntry)
  )
    throw new Error(
      "Stop loss must be below a long entry or above a short entry.",
    );
  if (
    input.tp !== null &&
    (!Number.isFinite(input.tp) ||
      input.tp <= 0 ||
      (input.side === "long"
        ? input.tp <= sizingEntry
        : input.tp >= sizingEntry))
  )
    throw new Error(
      "Take profit must be above a long entry or below a short entry.",
    );
  if (input.type !== "market") {
    const correctSide =
      input.type === "limit"
        ? input.side === "long"
          ? entry <= g.last
          : entry >= g.last
        : input.side === "long"
          ? entry > g.last
          : entry < g.last;
    if (!correctSide)
      throw new Error(
        "Limit buys belong at or below price; limit sells at or above. Stop buys belong above price; stop sells below.",
      );
  }
  const qty = orderQuantity(
    sizingEntry,
    input.sl,
    (g.balance * input.risk) / 100,
    marginOrderNotional(
      g.balance,
      input.marginPercent ?? input.risk,
      input.leverage,
    ),
  );
  if (qty <= 0)
    throw new Error(
      input.sl === null
        ? "Enter a valid margin allocation (0–100%) and ensure sufficient balance."
        : "Insufficient balance or invalid stop distance.",
    );
  const o: Order = {
    id: g.nextId++,
    ...input,
    entry,
    qty,
    triggered: false,
    ...(input.comment ? { commentBar: g.bars } : {}),
    plannedRatio: profitLossRatio(input.side, sizingEntry, input.sl, input.tp),
  };
  if (input.type === "market") {
    if (!execute(g, o, entry, g.last)) throw new Error(g.notice);
  } else {
    // Reserve gross notional for pending orders; actual fills are checked again.
    const reserved = g.orders.reduce(
      (sum, order) =>
        sum + (order.qty * orderNotionalPrice(order)) / order.leverage,
      0,
    );
    const reduction =
      g.position && g.position.side !== o.side
        ? Math.min(o.qty, g.position.qty)
        : 0;
    const released = g.position
      ? (reduction * g.position.entry) / g.position.leverage
      : 0;
    if (
      margin(g) -
        released +
        ((o.qty - reduction) * orderNotionalPrice(o)) / o.leverage +
        reserved +
        o.qty * orderNotionalPrice(o) * FEE >
      equity(g)
    )
      throw new Error(
        "Order rejected: insufficient available margin. Reduce order size or increase leverage.",
      );
    g.orders.push(o);
  }
  return g;
}
export function closePosition(original: Game, fraction = 1, comment?: string): Game {
  const g = copy(original);
  if (g.status !== "active" || !g.position) return g;
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1)
    throw new Error("Invalid close fraction.");
  close(
    g,
    g.position.qty * fraction,
    slip(g.last, g.position.side === "long" ? "short" : "long"),
    fraction === 1 ? "Manual close" : "Partial close",
    comment ? { action: fraction === 1 ? "Close" : "Partial close", comment, bar: g.bars } : undefined,
  );
  checkChallenge(g, g.last);
  return g;
}
function protection(g: Game, b: Candle) {
  const p = g.position;
  if (!p) return;
  const long = p.side === "long";
  const liq = liquidationPrice(g)!;
  const slHit = p.sl !== null && (long ? b.low <= p.sl : b.high >= p.sl);
  const liqHit = long ? b.low <= liq : b.high >= liq;
  const liqBeforeSL = p.sl === null || (long ? liq >= p.sl : liq <= p.sl);
  const gapLiquidated = long ? b.open <= liq : b.open >= liq;
  if (g.challenge) {
    // At a gap, evaluate the actual open. Liquidation has priority if already crossed.
    sampleEquity(g, b.open);
    if (!gapLiquidated) {
      checkChallenge(g, b.open);
      if (g.status !== "active") return;
      const floorPrice =
        p.entry +
        (drawdownFloor(g.challenge) - g.balance) / (p.qty * direction(p.side));
      const floorHit = long ? b.low <= floorPrice : b.high >= floorPrice;
      const beforeSL =
        !slHit || (long ? floorPrice >= p.sl! : floorPrice <= p.sl!);
      const beforeLiq =
        !liqHit || (long ? floorPrice >= liq : floorPrice <= liq);
      // The first adverse threshold wins; never use a wick after an earlier stop has closed the trade.
      if (floorHit && beforeSL && beforeLiq) {
        sampleEquity(g, floorPrice);
        endChallenge(g, "failed", floorPrice);
        return;
      }
    }
  }
  if (liqHit && (gapLiquidated || !slHit || liqBeforeSL)) {
    const price = long ? Math.min(b.open, liq) : Math.max(b.open, liq);
    sampleEquity(g, price);
    close(g, p.qty, slip(price, long ? "short" : "long"), "Liquidation");
    g.balance = Math.max(0, g.balance);
    g.orders = [];
    g.liquidated = true;
    if (g.challenge) {
      g.outcome = "failed";
      sampleEquity(g, price);
    }
    g.trades[g.trades.length - 1].balance = g.balance;
    g.status = "finished";
    g.notice = "Liquidated. Your game has ended.";
    return;
  }
  if (slHit && p.sl !== null) {
    const price = long ? Math.min(b.open, p.sl) : Math.max(b.open, p.sl);
    sampleEquity(g, price);
    close(g, p.qty, slip(price, long ? "short" : "long"), "Stop loss");
    checkChallenge(g, price);
    return;
  }
  sampleEquity(g, long ? b.low : b.high);
  if (p.tp !== null && (long ? b.high >= p.tp : b.low <= p.tp)) {
    const price = long ? Math.max(b.open, p.tp) : Math.min(b.open, p.tp);
    sampleEquity(g, price);
    close(g, p.qty, price, "Take profit");
    checkChallenge(g, price);
    return;
  }
  sampleEquity(g, long ? b.high : b.low);
  checkChallenge(g, b.close);
}
export function advance(original: Game, b: Candle): Game {
  const g = copy(original);
  if (g.status !== "active") return g;
  if (b.time <= g.time)
    throw new Error("Candles must advance in chronological order.");
  g.last = b.close;
  g.time = b.time;
  g.bars++;
  g.notice = "";
  protection(g, b);
  if (g.status !== "active") return g;
  const pending = [...g.orders];
  for (const order of pending) {
    const long = order.side === "long";
    let price: number;
    if (order.type === "stop-limit") {
      const triggerHit = long ? b.high >= order.entry : b.low <= order.entry;
      if (!order.triggered && !triggerHit) continue;
      const triggeredNow = !order.triggered;
      g.orders = g.orders.map((o) =>
        o.id === order.id ? { ...o, triggered: true } : o,
      );
      const limit = order.limit!;
      // A continuous intrabar trigger is marketable at the trigger price. A gap
      // beyond the limit must wait for a later retracement, never fill worse.
      const crossedInsideBar =
        triggeredNow && (long ? b.open < order.entry : b.open > order.entry);
      if (crossedInsideBar) price = order.entry;
      else {
        const touchedLimit = long ? b.low <= limit : b.high >= limit;
        if (!touchedLimit) continue;
        price = long ? Math.min(b.open, limit) : Math.max(b.open, limit);
      }
    } else {
      const hit =
        order.type === "limit"
          ? long
            ? b.low <= order.entry
            : b.high >= order.entry
          : long
            ? b.high >= order.entry
            : b.low <= order.entry;
      if (!hit) continue;
      price =
        order.type === "limit"
          ? long
            ? Math.min(b.open, order.entry)
            : Math.max(b.open, order.entry)
          : slip(
              long
                ? Math.max(b.open, order.entry)
                : Math.min(b.open, order.entry),
              order.side,
            );
    }
    g.orders = g.orders.filter((o) => o.id !== order.id);
    const mark =
      g.challenge && order.type === "stop"
        ? price / (1 + direction(order.side) * SLIPPAGE)
        : price;
    const filled = execute(g, order, price, mark);
    // Conservative OHLC model: check protection on the entry candle too, with SL first.
    if (filled && g.status === "active") protection(g, { ...b, open: mark });
    if (g.status !== "active") break;
  }
  checkChallenge(g, b.close);
  return g;
}
/** Exhausted historical data or a deliberate game restart settles at the visible close. */
function settleChart(original: Game, reason: string): Game {
  const g = copy(original);
  if (g.status !== "active") return g;
  g.orders = [];
  if (g.position)
    close(
      g,
      g.position.qty,
      slip(g.last, g.position.side === "long" ? "short" : "long"),
      reason,
    );
  checkChallenge(g, g.last);
  return g;
}
export function finishChart(original: Game): Game {
  const g = settleChart(original, "End of chart");
  if (g.status === "active") {
    if (g.seeded) { g.status = "finished"; g.outcome = "abandoned"; }
    else g.status = "chart-ended";
  }
  return g;
}
export function finishGame(original: Game): Game {
  const g = settleChart(original, "Game restarted");
  if (g.challenge && !g.outcome) g.outcome = "abandoned";
  g.status = "finished";
  return g;
}
export function canRefreshChart(game: Game | null): boolean {
  return (
    !!game &&
    game.status !== "finished" &&
    !game.seeded &&
    !game.position &&
    !game.orders.length
  );
}
export function refreshChart(
  original: Game,
  last: number,
  time: number,
  source?: TradeSource,
): Game {
  if (original.seeded) throw new Error("Refresh is disabled for seeded challenges.");
  if (!canRefreshChart(original))
    throw new Error(
      "Close the position and cancel pending orders before refreshing the chart.",
    );
  return {
    ...copy(original),
    source,
    last,
    time,
    bars: 0,
    status: "active",
    notice: "",
  };
}
export function modifyProtection(
  original: Game,
  sl: number | null,
  tp: number | null,
  comment?: string,
): Game {
  const g = copy(original);
  if (!g.position || g.status !== "active") return g;
  const long = g.position.side === "long";
  if (
    sl !== null &&
    (!Number.isFinite(sl) || sl <= 0 || (long ? sl >= g.last : sl <= g.last))
  )
    throw new Error("Stop loss must be on the loss side of the current price.");
  if (
    tp !== null &&
    (!Number.isFinite(tp) || tp <= 0 || (long ? tp <= g.last : tp >= g.last))
  )
    throw new Error(
      "Take profit must be on the profit side of the current price.",
    );
  g.position.sl = sl;
  g.position.tp = tp;
  addDecision(g.position, comment ? { action: "Protection update", comment, bar: g.bars } : undefined);
  return g;
}
export function cancelOrder(original: Game, id: number): Game {
  return {
    ...copy(original),
    orders: original.orders.filter((o) => o.id !== id),
  };
}
