"use client";
import { useLayoutEffect, useRef, useState } from "react";

export default function ChartTextAnnotation({
  text,
  color,
  fontSize,
  selected,
}: {
  text: string;
  color: string;
  fontSize: number;
  selected: boolean;
}) {
  const element = useRef<SVGTextElement>(null);
  const [measured, setMeasured] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const lines = text.split("\n");
  const lineHeight = fontSize * 1.25;
  useLayoutEffect(() => {
    // Measure rendered glyphs so wide letters and multiline notes fit their background.
    if (!element.current?.getBBox) return;
    const box = element.current.getBBox();
    if ([box.x, box.y, box.width, box.height].every(Number.isFinite))
      setMeasured({ x: box.x, y: box.y, width: box.width, height: box.height });
  }, [text, fontSize]);
  const box = measured ?? {
    x: 0,
    y: 0,
    width: Math.max(20, ...lines.map((line) => line.length * fontSize * 0.6)),
    height: lines.length * lineHeight,
  };
  return (
    <>
      <rect
        x={box.x - 5}
        y={box.y - 5}
        width={box.width + 10}
        height={box.height + 10}
        fill="#f4b8ce"
        stroke={selected ? color : "none"}
        strokeDasharray="3 3"
        pointerEvents="all"
      />
      <text
        ref={element}
        fill={color}
        fontSize={fontSize}
        fontFamily="Arial, sans-serif"
        dominantBaseline="hanging"
        pointerEvents="all"
        style={{ userSelect: "none" }}
      >
        {lines.map((line, index) => (
          <tspan key={index} x={0} dy={index === 0 ? 0 : lineHeight}>
            {line || " "}
          </tspan>
        ))}
      </text>
    </>
  );
}
