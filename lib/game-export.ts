import { modeOf, percentToMoney } from "./challenge";
import { averageRatio } from "./trade-ratio";
import { startingBalanceOf, tradeLimitOf } from "./engine";
import { upgradeSummary, type Summary } from "./storage";

export function tradeBalances(s: Summary) {
  let balance = startingBalanceOf(s);
  return [
    balance,
    ...upgradeSummary(s).trades.map((t) => {
      balance = t.balance ?? balance + t.net;
      return balance;
    }),
  ];
}
export function summaryMetrics(s: Summary) {
  const wins = s.trades.filter((t) => t.net > 0).length;
  const profits = s.trades.reduce((sum, t) => sum + Math.max(0, t.net), 0);
  const losses = s.trades.reduce((sum, t) => sum + Math.max(0, -t.net), 0);
  let peak = startingBalanceOf(s),
    drawdown = 0;
  for (const balance of tradeBalances(s)) {
    peak = Math.max(peak, balance);
    drawdown = Math.max(drawdown, ((peak - balance) / peak) * 100);
  }
  return {
    wins,
    losses: s.trades.filter((t) => t.net < 0).length,
    breakeven: s.trades.filter((t) => t.net === 0).length,
    winRate: s.trades.length ? (wins / s.trades.length) * 100 : null,
    profitFactor: losses ? profits / losses : profits ? Infinity : null,
    drawdown,
    returnPercent: (s.net / startingBalanceOf(s)) * 100,
  };
}

// BOM and CRLF support spreadsheet imports; quote and guard text formulas.
export function csv(rows: (string | number | null | undefined)[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            let text = value == null ? "" : String(value);
            if (typeof value === "string" && /^\s*[=+\-@]/.test(text))
              text = "'" + text;
            return '"' + text.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n") +
    "\r\n"
  );
}
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
export function summaryCsv(s: Summary) {
  const m = summaryMetrics(s);
  return csv([
    [
      "game_id",
      "exported_summary_date_utc",
      "status",
      "initial_balance_usdt",
      "balance_usdt",
      "net_pnl_usdt",
      "return_percent",
      "fees_usdt",
      "trade_target",
      "closed_trades",
      "wins",
      "losses",
      "breakeven",
      "win_rate_percent",
      "profit_factor",
      "trade_close_drawdown_percent",
      "liquidated",
      "avg_planned_tp_sl_ratio",
      "game_mode",
      "challenge_outcome",
      "max_drawdown_limit_percent",
      "max_drawdown_limit_usdt",
      "target_profit_percent",
      "target_profit_usdt",
      "max_equity_drawdown_percent",
      "challenge_seed",
      "chart_seeds",
    ],
    [
      s.id,
      s.date,
      s.id === "current"
        ? "in_progress"
        : (s.outcome ?? (s.restarted ? "restarted" : "completed")),
      startingBalanceOf(s),
      s.balance,
      s.net,
      m.returnPercent,
      s.fees,
      modeOf(s) === "classic" ? tradeLimitOf(s) : null,
      s.trades.length,
      m.wins,
      m.losses,
      m.breakeven,
      m.winRate,
      m.profitFactor === Infinity ? "Infinity" : m.profitFactor,
      m.drawdown,
      String(s.liquidated),
      averageRatio(s.trades),
      modeOf(s),
      s.outcome,
      s.challenge?.maxDrawdownPercent,
      s.challenge
        ? percentToMoney(startingBalanceOf(s), s.challenge.maxDrawdownPercent)
        : null,
      s.challenge?.targetProfitPercent,
      s.challenge
        ? percentToMoney(startingBalanceOf(s), s.challenge.targetProfitPercent)
        : null,
      s.maxEquityDrawdown,
      s.seed,
      s.chartSeeds?.join(";"),
    ],
  ]);
}
export const screenshotFilename = (index: number) =>
  `charts/trade-${String(index + 1).padStart(2, "0")}.png`;
export function tradesCsv(s: Summary) {
  s = upgradeSummary(s);
  return csv([
    [
      "game_id",
      "trade_id",
      "trade_number",
      "symbol",
      "interval",
      "side",
      "opened_utc",
      "closed_utc",
      "entry_normalized",
      "final_exit_normalized",
      "initial_quantity_normalized",
      "normalization_factor",
      "entry_usdt",
      "final_exit_usdt",
      "initial_quantity_btc",
      "gross_pnl_usdt",
      "fees_usdt",
      "net_pnl_usdt",
      "exit_reason",
      "planned_tp_sl_ratio",
      "initial_quantity_asset",
      "balance_after_exit_usdt",
      "screenshot",
      "game_mode",
    ],
    ...s.trades.map((t, i) => {
      const source = t.source;
      const f = source?.factor;
      return [
        s.id,
        t.id,
        i + 1,
        source?.symbol,
        source?.interval,
        t.side,
        iso(t.opened),
        iso(t.closed),
        t.entry,
        t.exit,
        t.qty,
        f,
        f ? t.entry / f : null,
        f ? t.exit / f : null,
        f && source?.symbol === "BTCUSDT" ? t.qty * f : null,
        t.gross,
        t.fees,
        t.net,
        t.reason,
        t.plannedRatio,
        f ? t.qty * f : null,
        t.balance,
        t.screenshotId ? screenshotFilename(i) : null,
        modeOf(s),
      ];
    }),
  ]);
}
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const number = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export function summaryCardSvg(s: Summary) {
  const m = summaryMetrics(s),
    color = s.net >= 0 ? "#72d7b0" : "#e98080";
  const values = tradeBalances(s);
  const low = Math.min(...values),
    span = Math.max(...values) - low || 1;
  const points = values
    .map(
      (v, i) =>
        `${48 + (i / Math.max(1, values.length - 1)) * 984},${660 - ((v - low) / span) * 100}`,
    )
    .join(" ");
  const metrics = [
    ["NET P&L", `${s.net >= 0 ? "+" : "-"}$${number(Math.abs(s.net))}`],
    ["RETURN", `${m.returnPercent >= 0 ? "+" : ""}${number(m.returnPercent)}%`],
    ["WIN RATE", m.winRate === null ? "—" : `${m.winRate.toFixed(1)}%`],
    ["CLOSED TRADES", String(s.trades.length)],
    [
      "PROFIT FACTOR",
      m.profitFactor === null
        ? "—"
        : m.profitFactor === Infinity
          ? "∞"
          : m.profitFactor.toFixed(2),
    ],
    ["TOTAL FEES", `$${number(s.fees)}`],
    ["TRADE-CLOSE DRAWDOWN", `${m.drawdown.toFixed(2)}%`],
    [
      "PROGRESS",
      s.challenge
        ? `${((m.returnPercent / s.challenge.targetProfitPercent) * 100).toFixed(1)}% of target`
        : `${s.trades.length} / ${tradeLimitOf(s)}`,
    ],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="780" viewBox="0 0 1080 780"><rect width="1080" height="780" rx="24" fill="#101619"/><g font-family="Arial, sans-serif" fill="#e5edef"><text x="48" y="62" font-size="22" letter-spacing="3" fill="#72d7b0">PRICE ACTION · PRACTICE JOURNAL</text><text x="48" y="106" font-size="18" fill="#97a5ab">${escape(s.date.slice(0, 10))} · ${modeOf(s) === "challenge" ? "Challenge" : "Classic"} · ${s.outcome ? escape(s.outcome.toUpperCase()) : s.id === "current" ? "Game in progress · realized results" : s.liquidated ? "Game completed · liquidated" : s.restarted ? "Game restarted · record saved" : "Game completed"}</text><text x="48" y="163" font-size="18" fill="#97a5ab">${s.id === "current" ? "CURRENT" : "FINAL"} BALANCE</text><text x="48" y="230" font-size="60" font-weight="700">$${number(s.balance)}</text>${metrics
    .map(([label, value], i) => {
      const x = 48 + (i % 4) * 252,
        y = 295 + Math.floor(i / 4) * 116;
      return `<text x="${x}" y="${y}" font-size="14" fill="#97a5ab">${escape(label)}</text><text x="${x}" y="${y + 42}" font-size="28" fill="${i < 2 ? color : "#e5edef"}">${escape(value)}</text>`;
    })
    .join(
      "",
    )}<text x="48" y="526" font-size="16" fill="#97a5ab">BALANCE BY COMPLETED TRADE</text><path d="M48 560H1032M48 610H1032M48 660H1032" stroke="#283438" stroke-dasharray="4 6"/><polyline points="${points}" fill="none" stroke="${color}" stroke-width="4"/><text x="48" y="704" font-size="16" fill="#97a5ab">START · $${number(startingBalanceOf(s))}</text><text x="1032" y="704" text-anchor="end" font-size="16" fill="#97a5ab">TRADE ${s.trades.length} · $${number(values[values.length - 1])}</text>${s.challenge ? `<text x="48" y="731" font-size="15" fill="#97a5ab">Static drawdown limit: ${number(s.challenge.maxDrawdownPercent)}% · Profit target: ${number(s.challenge.targetProfitPercent)}% · Max equity drawdown: ${number(s.maxEquityDrawdown ?? 0)}%</text>` : ""}<text x="48" y="750" font-size="15" fill="#97a5ab">Trading simulation · Net results include fees · For practice</text></g></svg>`;
}
