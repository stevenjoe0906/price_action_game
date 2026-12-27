"use client";
import type { KeyboardEvent, PointerEvent } from "react";
import type { LinePreview } from "@/lib/line-drag";
import {
  estimateProtectionPnl,
  estimateDraftProtectionPnl,
  formatChartPnl,
  type ChartLine,
  type DraftProtectionKind,
} from "@/lib/chart-lines";
import { formatRiskMultiple } from "@/lib/trade-ratio";

export default function ChartLineControls({
  line,
  preview,
  keepActiveDraftHandle = false,
  toCoordinate,
  paneHeight,
  axisWidth,
  onCancel,
  onConfirm,
  onAdd,
  onDragStart,
  onPriceKeyDown,
  onDraftProtectionDrag,
  onDraftProtectionClick,
  onDraftProtectionKeyDown,
  onPositionProtectionDrag,
  onPositionProtectionKeyDown,
}: {
  line: ChartLine;
  preview: LinePreview | null;
  keepActiveDraftHandle?: boolean;
  toCoordinate: (price: number) => number | null | undefined;
  paneHeight: number;
  axisWidth: number;
  onCancel: () => void;
  onConfirm?: () => void;
  onAdd: (kind: "sl" | "tp") => void;
  onDragStart?: (event: PointerEvent<HTMLButtonElement>) => void;
  onPriceKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onDraftProtectionDrag?: (
    kind: DraftProtectionKind,
    event: PointerEvent<HTMLButtonElement>,
  ) => void;
  onDraftProtectionClick?: (kind: DraftProtectionKind) => void;
  onDraftProtectionKeyDown?: (
    kind: DraftProtectionKind,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => void;
  onPositionProtectionDrag?: (
    kind: DraftProtectionKind,
    event: PointerEvent<HTMLButtonElement>,
  ) => void;
  onPositionProtectionKeyDown?: (
    kind: DraftProtectionKind,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => void;
}) {
  if (line.hidden) return null;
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
  const labelControl =
    line.draggable && onDragStart ? (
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
    );
  const isPosition = line.unrealizedPnl !== undefined;
  const pnlControl = line.unrealizedPnl !== undefined && (
    <span
      className={`chart-control-pnl ${line.unrealizedPnl >= 0 ? "positive" : "negative"}`}
      title="Gross unrealized P&L in USDT (before fees and exit slippage)"
    >
      {formatChartPnl(line.unrealizedPnl)}
    </span>
  );
  return (
    <div
      className={`chart-line-controls${line.submitSide || isPosition ? " actions-first" : ""}${preview?.id === line.id ? " is-dragging" : ""}`}
      role="group"
      aria-label={line.title}
      style={{ top: y, right: axisWidth + 8, color: line.color }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {!line.submitSide && !isPosition && labelControl}
      {line.plannedRatio != null ? (
        <span
          className="chart-control-ratio"
          title={`Planned gross reward-to-risk: ${formatRiskMultiple(line.plannedRatio)} (before fees and slippage)`}
          aria-label={`Planned reward-to-risk ratio: ${formatRiskMultiple(line.plannedRatio)}`}
        >
          {formatRiskMultiple(line.plannedRatio)}
        </span>
      ) : line.submitSide && line.draftProtectionHandles?.length === 0 ? (
        // Both exit lines are set. Reserve the same width when the entry
        // temporarily crosses either exit, without displaying an invalid ratio.
        <span className="chart-control-ratio-placeholder" aria-hidden="true" />
      ) : null}
      {line.submitSide &&
        onDraftProtectionDrag &&
        (["tp", "sl"] as const)
          .filter(
            (kind) =>
              line.draftProtectionHandles?.includes(kind) ||
              // Keep the grabbed button mounted until pointerup/cancel so
              // revealing its line cannot break pointer capture mid-drag.
              (keepActiveDraftHandle && preview?.id === `draft-${kind}`),
          )
          .map((kind) => (
            <button
              key={kind}
              type="button"
              className={`chart-add-protection chart-draft-protection ${kind}`}
              aria-label={`Drag order ${kind === "tp" ? "take profit" : "stop loss"} from entry`}
              title={`Drag ${kind.toUpperCase()} from the entry line to set its price. Use arrow keys to set a price, or Enter to focus the price input.`}
              onPointerDown={(event) => {
                if (event.button === 0) onDraftProtectionDrag(kind, event);
              }}
              onClick={(event) => {
                event.stopPropagation();
                // Keyboard activation focuses the price input without creating
                // an implicit exit. Pointer placement requires a drag.
                if (event.detail === 0) onDraftProtectionClick?.(kind);
              }}
              onKeyDown={(event) => onDraftProtectionKeyDown?.(kind, event)}
            >
              {kind.toUpperCase()}
            </button>
          ))}
      {line.submitSide && onConfirm && (
        <button
          type="button"
          className={`chart-order-confirm ${line.submitSide}`}
          aria-label={`Confirm ${line.submitSide === "long" ? "buy" : "sell"} order`}
          disabled={preview !== null || line.submitDisabled}
          onClick={(event) => {
            event.stopPropagation();
            onConfirm();
          }}
        >
          {line.submitSide === "long" ? "Buy" : "Sell"}
        </button>
      )}
      {line.submitSide && labelControl}
      {line.addProtection?.map((kind) => (
        <button
          key={kind}
          type="button"
          className={`chart-add-protection chart-position-protection ${kind}`}
          aria-label={`Add position ${kind === "sl" ? "stop loss" : "take profit"}`}
          title={`Drag ${kind.toUpperCase()} from the average price to set protection, or click to enter a price manually`}
          onPointerDown={(event) => {
            if (event.button === 0) onPositionProtectionDrag?.(kind, event);
          }}
          onKeyDown={(event) => onPositionProtectionKeyDown?.(kind, event)}
          onClick={(event) => {
            event.stopPropagation();
            onAdd(kind);
          }}
        >
          {kind.toUpperCase()}
        </button>
      ))}
      {isPosition && pnlControl}
      {isPosition && labelControl}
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
