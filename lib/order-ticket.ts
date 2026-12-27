import { FEE, slip, type OrderType, type Side } from "./engine";
import { profitLossRatio } from "./trade-ratio";
export const ORDER_TYPES: readonly OrderType[] = [
  "stop",
  "stop-limit",
  "market",
  "limit",
];
export const DEFAULT_ORDER_TYPE: OrderType = "stop";
export type ChartOrderType = Exclude<OrderType, "market">;
export type ChartOrderChoice = {
  side: Side;
  type: ChartOrderType;
  disabled?: boolean;
};
export function chartOrderChoices(
  price: number,
  last: number,
): ChartOrderChoice[] {
  const above = price >= last;
  return [
    { side: above ? "short" : "long", type: "limit" },
    { side: above ? "long" : "short", type: "stop", disabled: price === last },
    {
      side: above ? "long" : "short",
      type: "stop-limit",
      disabled: price === last,
    },
  ];
}
export function orderDraft(side: Side, type: ChartOrderType, price: number) {
  const limit = +(price + (side === "long" ? 0.0001 : -0.0001)).toFixed(6);
  return {
    side,
    type,
    entry: price,
    limit: type === "stop-limit" ? limit : undefined,
    sl: null,
    tp: null,
  };
}
/** Risk-based sizing requires a real, directionally valid stop loss. */
export function hasValidDraftStopLoss(
  side: Side,
  entry: number,
  sl: number,
): boolean {
  return (
    [entry, sl].every(Number.isFinite) &&
    entry > 0 &&
    sl > 0 &&
    (side === "long" ? sl < entry : sl > entry)
  );
}
export function canSubmitDraftProtection(
  side: Side,
  entry: number,
  sl: number | null,
  tp: number | null,
): boolean {
  return (
    Number.isFinite(entry) &&
    entry > 0 &&
    (sl === null || hasValidDraftStopLoss(side, entry, sl)) &&
    (tp === null ||
      (Number.isFinite(tp) &&
        tp > 0 &&
        (side === "long" ? tp > entry : tp < entry)))
  );
}

/**
 * A completed draft bracket can request the opposite side without resetting any
 * of its prices. At a fixed entry, a buy stop becomes a sell limit (and vice
 * versa); the valid pending type depends on the new side and current market.
 * Market entries retain their type and must also bracket the modeled fill.
 */
export function reverseDraftOrder(input: {
  side: Side;
  type: OrderType;
  entry: number;
  last: number;
  sl: number | null;
  tp: number | null;
  visible: { sl: boolean; tp: boolean };
}): { side: Side; type: OrderType } | null {
  const { side, type, entry, last, sl, tp, visible } = input;
  if (!visible.sl || !visible.tp || !Number.isFinite(last) || last <= 0)
    return null;
  const opposite = side === "long" ? "short" : "long";
  if (profitLossRatio(opposite, entry, sl, tp) === null) return null;
  if (type === "market") {
    return profitLossRatio(opposite, slip(last, opposite), sl, tp) === null
      ? null
      : { side: opposite, type };
  }
  const limit = opposite === "long" ? entry <= last : entry >= last;
  return { side: opposite, type: limit ? "limit" : "stop" };
}

export const orderTypeLabel = (type: OrderType) =>
  ({
    market: "Market",
    limit: "Limit",
    stop: "Stop market",
    "stop-limit": "Stop limit",
  })[type];

/**
 * Standalone order estimate at a protection price, assuming no price gap.
 * plannedEntry is the engine's sizing price (already slipped for market orders,
 * the limit for stop-limit orders, and the trigger for stop-market orders).
 * TP fills at the target, SL incurs modeled market-exit slippage.
 */
export function estimateOrderExit(
  side: Side,
  type: OrderType,
  plannedEntry: number,
  kind: "sl" | "tp",
  exitPrice: number,
  qty: number,
): { fee: number; pnl: number } | null {
  const d = side === "long" ? 1 : -1;
  if (
    ![plannedEntry, exitPrice, qty].every(Number.isFinite) ||
    Math.min(plannedEntry, exitPrice, qty) <= 0 ||
    (exitPrice - plannedEntry) * d * (kind === "tp" ? 1 : -1) <= 0
  )
    return null;
  const entry = type === "stop" ? slip(plannedEntry, side) : plannedEntry;
  const exit =
    kind === "sl"
      ? slip(exitPrice, side === "long" ? "short" : "long")
      : exitPrice;
  const fee = qty * (entry + exit) * FEE;
  const pnl = qty * (exit - entry) * d - fee;
  return Number.isFinite(fee) && Number.isFinite(pnl) ? { fee, pnl } : null;
}

/** Preserve the sidebar's existing estimated fee and total stop loss. */
export function estimateOrderCosts(
  side: Side,
  type: OrderType,
  plannedEntry: number,
  stopLoss: number,
  qty: number,
): { fee: number; loss: number } | null {
  const estimate = estimateOrderExit(
    side,
    type,
    plannedEntry,
    "sl",
    stopLoss,
    qty,
  );
  return estimate ? { fee: estimate.fee, loss: -estimate.pnl } : null;
}
