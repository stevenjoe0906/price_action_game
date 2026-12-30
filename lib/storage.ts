import {
  DEFAULT_CHALLENGE,
  modeOf,
  validChallenge,
  type GameMode,
  type ChallengeConfig,
  type ChallengeRules,
  type ChallengeOutcome,
} from "./challenge";
import {
  INTERVALS,
  MARKET_SYMBOLS,
  normalizeMarketSelection,
  validMarketSelection,
  type Interval,
  type MarketSymbol,
} from "./market";
import type { Theme } from "./theme";
import {
  INITIAL_BALANCE,
  TRADES_PER_GAME,
  validTradeLimit,
  tradeLimitOf,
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
  mode: GameMode;
  challenge: ChallengeRules;
  tradeLimit: number;
  startingBalance: number;
  risk: number;
  interval: Interval;
  enabledMarkets: MarketSymbol[];
  displaySize: DisplaySize;
  theme: Theme;
  fillSound: boolean;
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
  seed?: string;
  seeded?: boolean;
  chartSeeds?: string[];
  mode?: GameMode;
  challenge?: ChallengeConfig;
  outcome?: ChallengeOutcome;
  maxEquityDrawdown?: number;
  startingBalance?: number;
  tradeLimit?: number;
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
  mode: "classic",
  tradeLimit: TRADES_PER_GAME,
  challenge: {
    maxDrawdownPercent: DEFAULT_CHALLENGE.maxDrawdownPercent,
    targetProfitPercent: DEFAULT_CHALLENGE.targetProfitPercent,
  },
  startingBalance: INITIAL_BALANCE,
  risk: 1,
  interval: "5m",
  enabledMarkets: [...MARKET_SYMBOLS],
  displaySize: "comfortable",
  theme: "dark",
  fillSound: true,
};
/** Capture the common balance in a new Challenge game, never in the preferences. */
export function challengeConfigOf(
  settings: Pick<Settings, "startingBalance" | "challenge">,
): ChallengeConfig {
  return {
    startingBalance: settings.startingBalance,
    maxDrawdownPercent: settings.challenge.maxDrawdownPercent,
    targetProfitPercent: settings.challenge.targetProfitPercent,
  };
}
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
    const mode = modeOf(s);
    // Legacy settings had separate balances. Preserve the selected mode's
    // balance once, then use a single common balance for both modes.
    const legacy = !Object.hasOwn(s, "tradeLimit");
    const startingBalance =
      legacy && mode === "challenge"
        ? validStartingBalance(s.challenge?.startingBalance)
          ? s.challenge.startingBalance
          : DEFAULT_CHALLENGE.startingBalance
        : validStartingBalance(s.startingBalance)
          ? s.startingBalance
          : defaults.startingBalance;
    const challenge = {
      maxDrawdownPercent: s.challenge?.maxDrawdownPercent,
      targetProfitPercent: s.challenge?.targetProfitPercent,
    };
    const enabledMarkets = normalizeMarketSelection(s.enabledMarkets);
    return {
      mode,
      startingBalance,
      tradeLimit: tradeLimitOf(s),
      challenge: validChallenge({ ...challenge, startingBalance })
        ? challenge
        : { ...defaults.challenge },
      risk: s.risk,
      interval: s.interval,
      enabledMarkets: enabledMarkets.length
        ? enabledMarkets
        : [...MARKET_SYMBOLS],
      theme:
        s.theme === "light" || s.theme === "dark" ? s.theme : defaults.theme,
      fillSound:
        typeof s.fillSound === "boolean" ? s.fillSound : defaults.fillSound,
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
      ? retainSummaries(
          s
            .filter(
              (x) =>
                x &&
                typeof x.id === "string" &&
                Array.isArray(x.trades) &&
                Number.isFinite(x.balance),
            )
            .map(upgradeSummary),
        )
      : [];
  } catch {
    return [];
  }
}
export function saveSettings(s: Settings) {
  if (!validMarketSelection(s.enabledMarkets))
    throw new Error("Select at least one supported asset in Settings.");
  if (!validStartingBalance(s.startingBalance))
    throw new Error(
      "Starting balance must be a whole number from 10 to 100,000 USDT.",
    );
  if (!validTradeLimit(s.tradeLimit))
    throw new Error("Trade count must be a whole number from 5 to 100.");
  if (!validChallenge(challengeConfigOf(s)))
    throw new Error("Invalid challenge configuration.");
  // Write only the mode-specific thresholds, not a second balance.
  const { maxDrawdownPercent, targetProfitPercent } = s.challenge;
  localStorage.setItem(
    "pa-settings",
    JSON.stringify({
      ...s,
      challenge: { maxDrawdownPercent, targetProfitPercent },
    }),
  );
}
export function summarize(g: Game, id?: string): Summary {
  return {
    id:
      id ??
      globalThis.crypto?.randomUUID?.() ??
      `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    date: new Date().toISOString(),
    mode: modeOf(g),
    ...(g.seed ? { seed: g.seed, seeded: !!g.seeded, chartSeeds: g.chartSeeds } : {}),
    ...(g.challenge
      ? {
          challenge: { ...g.challenge },
          outcome: g.outcome,
          maxEquityDrawdown: g.maxEquityDrawdown,
        }
      : { tradeLimit: tradeLimitOf(g) }),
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
  s = { ...s, mode: modeOf(s) };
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
/** Preserve the existing ten-game history independently for each mode. */
export function retainSummaries(summaries: Summary[]): Summary[] {
  const count = { classic: 0, challenge: 0 };
  return summaries.filter((s) => ++count[modeOf(s)] <= 10);
}
export function clearSummaries() {
  localStorage.removeItem("pa-summaries");
}
export function saveSummary(s: Summary) {
  const all = retainSummaries([
    s,
    ...loadSummaries().filter((old) => old.id !== s.id),
  ]);
  localStorage.setItem("pa-summaries", JSON.stringify(all));
  return all;
}
