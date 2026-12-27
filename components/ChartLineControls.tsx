"use client";
import type { KeyboardEvent, PointerEvent } from "react";
import type { LinePreview } from "@/lib/line-drag";
import {
  estimateProtectionPnl,
  estimateDraftProtectionPnl,
  formatChartPnl,
  type ChartLine,
} from "@/lib/chart-lines";

export default function ChartLineControls({
  line,
  preview,
  toCoordinate,
  paneHeight,
  axisWidth,
  onCancel,
  onConfirm,
  onAdd,
  onDragStart,
  onPriceKeyDown,
}: {
  line: ChartLine;
  preview: LinePreview | null;
  toCoordinate: (price: number) => number | null | undefined;
  paneHeight: number;
  axisWidth: number;
  onCancel: () => void;
  onConfirm?: () => void;
  onAdd: (kind: "sl" | "tp") => void;
  onDragStart?: (event: PointerEvent<HTMLButtonElement>) => void;
  onPriceKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const livePrice = preview?.id === line.id ? preview.price : line.price;
  const y = toCoordinate(livePrice);
  if (y == null || !Number.isFinite(y) || y < 12 || y > paneHeight - 12)
    return null;
  const protection = line.protection;
  const draft = line.draftProtection;
  const draftPnl = draft
    ? estimateDraftProtectionPnl(
        draft,
        livePrice,
        preview?.id === "draft-sl" ? preview.price : undefined,
      )
    : null;
  const label = draft
    ? `${draft.kind.toUpperCase()} ${draftPnl === null ? "—" : formatChartPnl(draftPnl)}`
    : protection
      ? `${protection.kind.toUpperCase()} ${formatChartPnl(
          estimateProtectionPnl(
            protection.position,
            protection.kind,
            livePrice,
          ),
        )}`
      : line.title;
  const labelHint = draft
    ? "Estimated net P&L of the standalone order in USDT, including entry and exit fees and modeled slippage (no gap)."
    : protection
      ? "Estimated net P&L of the whole trade in USDT, including fees, partial closes, and modeled stop slippage (no gap)."
      : line.title;
  return (
    <div
      className={`chart-line-controls${preview?.id === line.id ? " is-dragging" : ""}`}
      role="group"
      aria-label={line.title}
      style={{ top: y, right: axisWidth + 8, color: line.color }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {line.draggable && onDragStart ? (
        <button
          type="button"
          className="chart-control-label chart-control-drag"
          aria-label={`Drag ${line.title} label`}
          title={`Drag ${line.title} to adjust the price. Escape cancels. Arrow keys fine-tune. ${labelHint}`}
          onPointerDown={(event) => {
            if (event.button === 0) onDragStart(event);
          }}
          onKeyDown={onPriceKeyDown}
        >
          {label}
        </button>
      ) : (
        <span className="chart-control-label" title={labelHint}>
          {label}
        </span>
      )}
      {line.unrealizedPnl !== undefined && (
        <span
          className={`chart-control-pnl ${line.unrealizedPnl >= 0 ? "positive" : "negative"}`}
          title="Gross unrealized P&L in USDT (before fees and exit slippage)"
        >
          {formatChartPnl(line.unrealizedPnl)}
        </span>
      )}
      {line.submitSide && onConfirm && (
        <button
          type="button"
          className={`chart-order-confirm ${line.submitSide}`}
          aria-label={`Confirm ${line.submitSide === "long" ? "buy" : "sell"} order`}
          disabled={preview !== null}
          onClick={(event) => {
            event.stopPropagation();
            onConfirm();
          }}
        >
          {line.submitSide === "long" ? "Buy" : "Sell"}
        </button>
      )}
      {line.addProtection?.map((kind) => (
        <button
          key={kind}
          type="button"
          className={`chart-add-protection ${kind}`}
          aria-label={`Add position ${kind === "sl" ? "stop loss" : "take profit"}`}
          title={`Add ${kind.toUpperCase()} at a default price, then drag or edit to adjust`}
          onClick={(event) => {
            event.stopPropagation();
            onAdd(kind);
          }}
        >
          {kind.toUpperCase()}
        </button>
      ))}
      {line.cancelLabel && (
        <button
          type="button"
          className="chart-line-cancel"
          aria-label={line.cancelLabel}
          title={line.cancelLabel}
          onClick={(event) => {
            event.stopPropagation();
            onCancel();
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}
