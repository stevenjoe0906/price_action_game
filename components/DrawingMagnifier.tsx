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
  const center = size / 2;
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
      <g
        transform={`translate(${center} ${center}) scale(${MAGNIFIER_ZOOM}) translate(${-focus.x} ${-focus.y})`}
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
      <g stroke={palette.background} strokeWidth={3} fill="none">
        <path d={`M0 ${center}H${size} M${center} 0V${size}`} />
      </g>
      <path
        d={`M0 ${center}H${size} M${center} 0V${size}`}
        fill="none"
        stroke={palette.text}
        strokeWidth={1}
        strokeDasharray="4 3"
      />
      <circle
        cx={center}
        cy={center}
        r={5}
        stroke={palette.background}
        strokeWidth={3}
        fill="none"
      />
      <circle
        cx={center}
        cy={center}
        r={5}
        stroke={palette.accent}
        strokeWidth={1.5}
        fill="none"
      />
      {size >= 110 && (
        <>
          <rect
            x={0}
            y={size - 20}
            width={size}
            height={20}
            fill={palette.background}
            fillOpacity={0.94}
          />
          <text
            x={center}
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
