export type GameMode = "classic" | "challenge";
export type ChallengeOutcome = "passed" | "failed" | "abandoned";
export type ChallengeRules = {
  maxDrawdownPercent: number;
  targetProfitPercent: number;
};
export type ChallengeConfig = ChallengeRules & { startingBalance: number };

export const DEFAULT_CHALLENGE: ChallengeConfig = {
  startingBalance: 5000,
  maxDrawdownPercent: 3,
  targetProfitPercent: 10,
};

export const modeOf = (record: { mode?: GameMode }): GameMode =>
  record.mode === "challenge" ? "challenge" : "classic";

export function validChallenge(config: ChallengeConfig): boolean {
  const { startingBalance, maxDrawdownPercent, targetProfitPercent } = config;
  return (
    Number.isInteger(startingBalance) &&
    startingBalance >= 10 &&
    startingBalance <= 100000 &&
    Number.isFinite(maxDrawdownPercent) &&
    maxDrawdownPercent > 0 &&
    maxDrawdownPercent <= 100 &&
    Number.isFinite(targetProfitPercent) &&
    targetProfitPercent > 0 &&
    Number.isFinite(
      startingBalance + (startingBalance * targetProfitPercent) / 100,
    ) &&
    startingBalance - (startingBalance * maxDrawdownPercent) / 100 <
      startingBalance &&
    startingBalance + (startingBalance * targetProfitPercent) / 100 >
      startingBalance
  );
}

export const percentToMoney = (balance: number, percent: number) =>
  (balance * percent) / 100;
export const moneyToPercent = (balance: number, amount: number) =>
  balance > 0 ? (amount / balance) * 100 : NaN;

export const drawdownFloor = (config: ChallengeConfig) =>
  config.startingBalance -
  percentToMoney(config.startingBalance, config.maxDrawdownPercent);
export const profitTarget = (config: ChallengeConfig) =>
  config.startingBalance +
  percentToMoney(config.startingBalance, config.targetProfitPercent);

export function challengeStats(
  records: {
    outcome?: ChallengeOutcome;
    trades: unknown[];
    maxEquityDrawdown?: number;
  }[],
) {
  const passed = records.filter((s) => s.outcome === "passed");
  const failed = records.filter((s) => s.outcome === "failed").length;
  const abandoned = records.filter((s) => s.outcome === "abandoned").length;
  return {
    total: records.length,
    passed: passed.length,
    failed,
    abandoned,
    passRate:
      passed.length + failed
        ? (100 * passed.length) / (passed.length + failed)
        : null,
    averageTradesToPass: passed.length
      ? passed.reduce((n, s) => n + s.trades.length, 0) / passed.length
      : null,
    averageMaxDrawdown: records.length
      ? records.reduce((n, s) => n + (s.maxEquityDrawdown ?? 0), 0) /
        records.length
      : null,
  };
}
