import { INTERVALS, type Interval } from "./market";
import type { Theme } from "./theme";
import {
  INITIAL_BALANCE,
  validStartingBalance,
  startingBalanceOf,
  type Game,
  type Trade,
  type TradeSource,
} from "./engine";
export const DISPLAY_SIZES = {
  half: 0.5,
  small: 0.7,
  compact: 0.85,
  comfortable: 1,
  large: 1.15,
  "extra-large": 1.3,
  huge: 1.5,
} as const;
export type DisplaySize = keyof typeof DISPLAY_SIZES;
export type Settings = {
  startingBalance: number;
  risk: number;
  interval: Interval;
  displaySize: DisplaySize;
  theme: Theme;
};
type LegacyTurn = {
  number: number;
  balance: number;
  net: number;
  fees: number;
  bars: number;
  trades: number;
  factor?: number;
  interval?: string;
  symbol?: TradeSource["symbol"];
};
export type Summary = {
  startingBalance?: number;
  id: string;
  date: string;
  balance: number;
  net: number;
  fees: number;
  liquidated: boolean;
  restarted?: boolean;
  /** Read compatibility for summaries saved before trade-based games. */
  turns?: LegacyTurn[];
  trades: Trade[];
};
export const defaults: Settings = {
  startingBalance: INITIAL_BALANCE,
  risk: 1,
  interval: "5m",
  displaySize: "comfortable",
  theme: "dark",
};
export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem("pa-settings") ?? "null");
    if (
      !s ||
      !Number.isFinite(s.risk) ||
      s.risk <= 0 ||
      s.risk > 100 ||
      !INTERVALS.includes(s.interval)
    )
      return defaults;
    return {
      startingBalance: validStartingBalance(s.startingBalance)
        ? s.startingBalance
        : defaults.startingBalance,
      risk: s.risk,
      interval: s.interval,
      theme:
        s.theme === "light" || s.theme === "dark" ? s.theme : defaults.theme,
      displaySize: Object.hasOwn(DISPLAY_SIZES, s.displaySize)
        ? s.displaySize
        : defaults.displaySize,
    };
  } catch {
    return defaults;
  }
}
export function loadSummaries(): Summary[] {
  try {
    const s = JSON.parse(localStorage.getItem("pa-summaries") ?? "[]");
    return Array.isArray(s)
      ? s
          .filter(
            (x) =>
              x &&
              typeof x.id === "string" &&
              Array.isArray(x.trades) &&
              Number.isFinite(x.balance),
          )
          .slice(0, 10)
          .map(upgradeSummary)
      : [];
  } catch {
    return [];
  }
}
export function saveSettings(s: Settings) {
  if (!validStartingBalance(s.startingBalance))
    throw new Error(
      "Starting balance must be a whole number from 10 to 100,000 USDT.",
    );
  localStorage.setItem("pa-settings", JSON.stringify(s));
}
export function summarize(g: Game): Summary {
  return {
    id:
      globalThis.crypto?.randomUUID?.() ??
      `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    date: new Date().toISOString(),
    startingBalance: startingBalanceOf(g),
    balance: g.balance,
    net: g.balance - startingBalanceOf(g),
    fees: g.fees,
    liquidated: g.liquidated,
    trades: g.trades,
  };
}
/** Map old chart metadata to individual trades without discarding history. */
export function upgradeSummary(s: Summary): Summary {
  if (!Array.isArray(s.turns)) return s;
  const { turns, ...rest } = s;
  const sources = turns.flatMap((t) =>
    Array.from({ length: t.trades }, () => t),
  );
  let balance = startingBalanceOf(s);
  return {
    ...rest,
    trades: s.trades.map((t, i) => {
      const record = sources[i];
      balance += t.net;
      return {
        ...t,
        balance:
          t.balance ??
          (s.liquidated && i === s.trades.length - 1 ? s.balance : balance),
        source:
          t.source ??
          (record
            ? {
                symbol: record.symbol ?? "BTCUSDT",
                factor: record.factor,
                interval: record.interval,
              }
            : undefined),
      };
    }),
  };
}
export function saveSummary(s: Summary) {
  const all = [s, ...loadSummaries()].slice(0, 10);
  localStorage.setItem("pa-summaries", JSON.stringify(all));
  return all;
}
