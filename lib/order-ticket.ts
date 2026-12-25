import { FEE, slip, type OrderType, type Side } from "./engine";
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
    sl: +(price * (side === "long" ? 0.995 : 1.005)).toFixed(6),
    tp: +(price * (side === "long" ? 1.01 : 0.99)).toFixed(6),
  };
}
export const orderTypeLabel = (type: OrderType) =>
  ({
    market: "Market",
    limit: "Limit",
    stop: "Stop market",
    "stop-limit": "Stop limit",
  })[type];

/**
 * Standalone order estimate at the stop loss, assuming no price gap.
 * plannedEntry is the engine's sizing price (already slipped for market orders,
 * the limit for stop-limit orders, and the trigger for stop-market orders).
 * Quantity and the gross risk budget are intentionally unchanged.
 */
export function estimateOrderCosts(
  side: Side,
  type: OrderType,
  plannedEntry: number,
  stopLoss: number,
  qty: number,
): { fee: number; loss: number } | null {
  const d = side === "long" ? 1 : -1;
  if (
    ![plannedEntry, stopLoss, qty].every(Number.isFinite) ||
    Math.min(plannedEntry, stopLoss, qty) <= 0 ||
    (plannedEntry - stopLoss) * d <= 0
  )
    return null;
  const entry = type === "stop" ? slip(plannedEntry, side) : plannedEntry;
  const exit = slip(stopLoss, side === "long" ? "short" : "long");
  const fee = qty * (entry + exit) * FEE;
  const loss = qty * (entry - exit) * d + fee;
  return Number.isFinite(fee) && Number.isFinite(loss) ? { fee, loss } : null;
}
