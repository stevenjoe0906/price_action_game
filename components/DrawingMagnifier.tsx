import type { DrawingPoint } from "@/lib/drawings";
import {
  MAGNIFIER_ZOOM,
  magnifierCandles,
  magnifierPlacement,
} from "@/lib/drawing-magnifier";
import { CHART_THEMES, type Theme } from "@/lib/theme";
import { chartPrice } from "@/lib/chart-display";

type Pixel = { x: number; y: number };

export default function DrawingMagnifier({
  pane,
  finger,
  point,
  candles,
  screen,
  logicalAt,
  theme,
  revealFactor,
}: {
  pane: { width: number; height: number };
  finger: Pixel;
  point: DrawingPoint;
  candles: readonly {
    open: number;
    high: number;
    low: number;
    close: number;
  }[];
  screen: (point: DrawingPoint) => Pixel | null;
  logicalAt: (x: number) => number | null;
  theme: Theme;
  revealFactor: number | null;
}) {
  const focus = screen(point);
  const placement = magnifierPlacement(pane, finger);
  if (
    !focus ||
    !placement ||
    !Number.isFinite(focus.x) ||
    !Number.isFinite(focus.y)
  )
    return null;
  const { size, left, top } = placement;
  const labelHeight = size >= 110 ? 20 : 0;
  const plotHeight = size - labelHeight;
  const centerX = size / 2;
  const centerY = plotHeight / 2;
  const palette = CHART_THEMES[theme];
  const bars = magnifierCandles(candles, focus, size, logicalAt, screen);
  return (
    <svg
      className="drawing-magnifier"
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{
        left,
        top,
        background: palette.background,
        outlineColor: palette.border,
      }}
      data-focus-x={focus.x}
      data-focus-y={focus.y}
    >
      <svg
        className="drawing-magnifier-plot"
        width={size}
        height={plotHeight}
        viewBox={`0 0 ${size} ${plotHeight}`}
        overflow="hidden"
      >
        {/* Guides must be painted below the candles. An opaque vertical
            guide at the snapped x-coordinate would cover the entire wick. */}
        <g className="drawing-magnifier-guides" fill="none">
          <path
            d={`M0 ${centerY}H${size} M${centerX} 0V${plotHeight}`}
            stroke={palette.text}
            strokeWidth={1}
            strokeDasharray="4 3"
            opacity={0.75}
          />
          <circle
            cx={centerX}
            cy={centerY}
            r={6}
            stroke={palette.accent}
            strokeWidth={1.5}
          />
        </g>
        <g
          className="drawing-magnifier-candles"
          transform={`translate(${centerX} ${centerY}) scale(${MAGNIFIER_ZOOM}) translate(${-focus.x} ${-focus.y})`}
        >
          {bars.map((bar) => (
            <g
              key={bar.index}
              fill={bar.rising ? palette.up : palette.down}
              stroke={bar.rising ? palette.up : palette.down}
            >
              <line
                x1={bar.x}
                x2={bar.x}
                y1={bar.high}
                y2={bar.low}
                strokeWidth={1}
              />
              <rect
                x={bar.x - bar.width / 2}
                y={bar.bodyTop}
                width={bar.width}
                height={bar.bodyHeight}
                stroke="none"
              />
            </g>
          ))}
        </g>
      </svg>
      {labelHeight > 0 && (
        <>
          <rect
            x={0}
            y={plotHeight}
            width={size}
            height={labelHeight}
            fill={palette.background}
            stroke="none"
          />
          <text
            x={centerX}
            y={size - 6}
            fontSize={12}
            fontFamily="monospace"
            textAnchor="middle"
            fill={palette.text}
          >
            {chartPrice(point.price, revealFactor)}
          </text>
        </>
      )}
    </svg>
  );
}
