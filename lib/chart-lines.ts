import {
  breakevenPrice,
  FEE,
  slip,
  unrealized,
  type Game,
  type Position,
  type OrderType,
  type Side,
} from "./engine";
import { estimateOrderExit, orderTypeLabel } from "./order-ticket";

export type DraftProtection = {
  kind: "sl" | "tp";
  side: Side;
  type: OrderType;
  plannedEntry: number;
  stopLoss: number;
  riskAmount: number;
};

export type ChartLine = {
  id: string;
  price: number;
  color: string;
  title: string;
  draggable?: boolean;
  cancelLabel?: string;
  submitSide?: Side;
  unrealizedPnl?: number;
  protection?: { kind: "sl" | "tp"; position: Position };
  draftProtection?: DraftProtection;
  addProtection?: ("sl" | "tp")[];
};

/** The right-side overlay replaces duplicate native titles and left labels. */
export function hasChartLineControls(line: ChartLine): boolean {
  return !!(
    line.cancelLabel ||
    line.addProtection?.length ||
    line.draftProtection
  );
}

/** Size the draft at its current SL, then estimate the chosen standalone exit.
 * Changing the SL changes the quantity and therefore both protection estimates.
 */
export function estimateDraftProtectionPnl(
  draft: DraftProtection,
  price: number,
  liveStopLoss = draft.kind === "sl" ? price : draft.stopLoss,
): number | null {
  const { side, type, plannedEntry, riskAmount, kind } = draft;
  const distance = (plannedEntry - liveStopLoss) * (side === "long" ? 1 : -1);
  if (!Number.isFinite(distance) || liveStopLoss <= 0 || distance <= 0)
    return null;
  const qty = riskAmount / distance;
  return (
    estimateOrderExit(side, type, plannedEntry, kind, price, qty)?.pnl ?? null
  );
}

/** Net result of the entire trade cycle if its remaining size exits at this
 * protection price, assuming no gap. TP fills at its price; SL uses market
 * exit slippage, just like the engine. Includes fees and prior partial exits.
 */
export function estimateProtectionPnl(
  position: Position,
  kind: "sl" | "tp",
  price: number,
): number {
  const direction = position.side === "long" ? 1 : -1;
  const fill =
    kind === "sl"
      ? slip(price, position.side === "long" ? "short" : "long")
      : price;
  return (
    position.gross -
    position.fees +
    (fill - position.entry) * position.qty * direction -
    fill * position.qty * FEE
  );
}

export function formatChartPnl(value: number): string {
  return `${value < 0 ? "−" : "+"}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Keep the existing thin dashed lines, emphasizing only the active drag. */
export function orderLineWidth(
  line: Pick<ChartLine, "id" | "draggable">,
  draggingId?: string,
): 1 | 3 {
  return line.draggable && line.id === draggingId ? 3 : 1;
}

export function workingChartLines(
  game: Game | null,
  palette: {
    neutral: string;
    up: string;
    down: string;
    accent: string;
    breakeven: string;
  },
): ChartLine[] {
  if (!game) return [];
  const lines: ChartLine[] = [];
  const active = game.status === "active";
  const p = game.position;
  if (p) {
    const qty = p.qty.toFixed(3);
    lines.push({
      id: "position-entry",
      title: `AVG ${p.side.toUpperCase()} ${qty}`,
      price: p.entry,
      color: palette.neutral,
      unrealizedPnl: unrealized(game),
      cancelLabel: active ? "Close entire position" : undefined,
      addProtection: active
        ? (["tp", "sl"] as const).filter((kind) => p[kind] === null)
        : [],
    });
    const breakeven = breakevenPrice(p);
    if (breakeven !== null)
      lines.push({
        id: "position-breakeven",
        title: `BREAKEVEN ${qty}`,
        price: breakeven,
        color: palette.breakeven,
      });
    if (p.sl !== null)
      lines.push({
        id: "position-sl",
        title: "POSITION SL",
        price: p.sl,
        color: palette.down,
        draggable: active,
        cancelLabel: "Cancel position stop loss",
        protection: { kind: "sl", position: p },
      });
    if (p.tp !== null)
      lines.push({
        id: "position-tp",
        title: "POSITION TP",
        price: p.tp,
        color: palette.up,
        draggable: active,
        cancelLabel: "Cancel position take profit",
        protection: { kind: "tp", position: p },
      });
  }
  for (const order of game.orders) {
    const prefix = `#${order.id}`;
    const qty = order.qty.toFixed(3);
    lines.push({
      id: `order-${order.id}-entry`,
      title: `${prefix} ${order.side === "long" ? "BUY" : "SELL"} ${orderTypeLabel(order.type)} ${qty}${order.triggered ? " ACTIVE" : ""}`,
      price: order.entry,
      color: palette.accent,
      cancelLabel: `Cancel pending order #${order.id}`,
    });
    if (order.type === "stop-limit")
      lines.push({
        id: `order-${order.id}-limit`,
        title: `${prefix} LIMIT ${qty}`,
        price: order.limit!,
        color: palette.accent,
      });
    lines.push({
      id: `order-${order.id}-sl`,
      title: `${prefix} SL ${qty}`,
      price: order.sl,
      color: palette.down,
    });
    if (order.tp !== null)
      lines.push({
        id: `order-${order.id}-tp`,
        title: `${prefix} TP ${qty}`,
        price: order.tp,
        color: palette.up,
      });
  }
  return lines;
}
