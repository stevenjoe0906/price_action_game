import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { chartPrice } from "@/lib/chart-display";
import type { Candle, Fill } from "@/lib/engine";
import { CHART_THEMES, type Theme } from "@/lib/theme";

/** Screen-sized execution badges are anchored to the wick, not the fill price. */
export function executionMarkerMetrics(textScale: number) {
  const radius = Math.max(10, 11 * textScale);
  const fontSize = Math.max(11, 12 * textScale);
  const gap = Math.max(6, 8 * textScale);
  const labelGap = Math.max(3, 4 * textScale);
  return {
    radius,
    fontSize,
    gap,
    labelGap,
    height: gap + 2 * radius + labelGap + fontSize,
  };
}

export default function ChartExecutionMarkers({
  chart,
  series,
  candles,
  fills,
  revealFactor,
  textScale,
  theme,
}: {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  candles: readonly Candle[];
  fills: readonly Fill[];
  revealFactor: number | null;
  textScale: number;
  theme: Theme;
}) {
  if (!chart || !series || !fills.length) return null;
  const { width, height } = chart.paneSize(0);
  if (width <= 0 || height <= 0) return null;
  const metrics = executionMarkerMetrics(textScale);
  const { radius, fontSize, gap, labelGap } = metrics;
  const byTime = new Map(candles.map((candle) => [candle.time, candle]));
  const stacks = new Map<string, number>();
  const palette = CHART_THEMES[theme];
  return (
    <svg
      className="execution-markers"
      aria-label="Trade executions"
      role="group"
      width={width}
      height={height}
    >
      {fills.map((fill, index) => {
        const candle = byTime.get(fill.time);
        if (!candle) return null;
        const buy = fill.side === "long";
        const x = chart.timeScale().timeToCoordinate(fill.time as UTCTimestamp);
        const wick = series.priceToCoordinate(buy ? candle.low : candle.high);
        if (
          x == null ||
          wick == null ||
          x < 0 ||
          x > width ||
          wick < 0 ||
          wick > height
        )
          return null;
        const key = `${fill.time}-${fill.side}`;
        const level = stacks.get(key) ?? 0;
        stacks.set(key, level + 1);
        const direction = buy ? 1 : -1;
        const y = wick + direction * (gap + radius + level * metrics.height);
        const labelY = y + direction * (radius + labelGap + fontSize / 2);
        const price = chartPrice(fill.price, revealFactor);
        const labelHalf = Math.min(
          width / 2,
          price.length * fontSize * 0.32 + 3,
        );
        const labelX = Math.max(labelHalf, Math.min(width - labelHalf, x));
        const label = `${buy ? "Buy" : "Sell"} · ${price} · ${fill.action}`;
        return (
          <g
            key={`${key}-${index}`}
            className="fill-marker"
            data-side={buy ? "buy" : "sell"}
            aria-label={label}
          >
            <title>{label}</title>
            <circle
              cx={x}
              cy={y}
              r={radius}
              fill={buy ? "#168368" : "#c74752"}
              stroke={palette.background}
              strokeWidth="1"
            />
            <text
              x={x}
              y={y}
              dominantBaseline="central"
              textAnchor="middle"
              fontFamily="Arial, sans-serif"
              fontSize={Math.max(12, 14 * textScale)}
              fontWeight="700"
              fill="#ffffff"
            >
              {buy ? "B" : "S"}
            </text>
            <text
              x={labelX}
              y={labelY}
              dominantBaseline="central"
              textAnchor="middle"
              fontFamily="monospace"
              fontSize={fontSize}
              fontWeight="600"
              fill={buy ? palette.up : palette.down}
              stroke={palette.background}
              strokeWidth="3"
              strokeLinejoin="round"
              paintOrder="stroke fill"
            >
              {price}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
