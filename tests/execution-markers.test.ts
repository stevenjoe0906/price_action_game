import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import ChartExecutionMarkers, {
  executionMarkerMetrics,
} from "../components/ChartExecutionMarkers";
import {
  createGame,
  submitOrder,
  closePosition,
  type Candle,
  type Fill,
} from "../lib/engine";

const candles: Candle[] = [
  { time: 1, open: 100, high: 102, low: 98, close: 100 },
  { time: 2, open: 101, high: 103, low: 99, close: 100 },
  { time: 3, open: 100, high: 102, low: 98, close: 100 },
];
const chart = {
  paneSize(index: number) {
    assert.equal(index, 0);
    return { width: 400, height: 500 };
  },
  timeScale: () => ({
    timeToCoordinate: (t: number) => (t === 3 ? 450 : t * 100),
  }),
} as unknown as IChartApi;
const project = (price: number) => (110 - price) * 20;
const series = {
  priceToCoordinate: project,
} as unknown as ISeriesApi<"Candlestick">;
const render = (fills: Fill[], revealFactor: number | null = null) => {
  const markup = renderToStaticMarkup(
    createElement(ChartExecutionMarkers, {
      chart,
      series,
      candles,
      fills,
      revealFactor,
      textScale: 1,
      theme: "light",
    }),
  );
  return new JSDOM(markup);
};

test("execution circles use the actual fill side, wick gap, and correctly positioned execution price", () => {
  const entry = { type: "market" as const, entry: 100, leverage: 10, risk: 1 };
  const long = closePosition(
    submitOrder(createGame(100, 1), {
      ...entry,
      side: "long",
      sl: 98,
      tp: 104,
    }),
  );
  const short = closePosition(
    submitOrder(createGame(100, 2), {
      ...entry,
      side: "short",
      sl: 102,
      tp: 96,
    }),
  );
  const fills = [...long.fills, ...short.fills];
  const dom = render(fills);
  try {
    const elements = [...dom.window.document.querySelectorAll(".fill-marker")];
    assert.equal(elements.length, 4);
    assert.deepEqual(
      elements.map((marker) => marker.querySelector("text")!.textContent),
      ["B", "S", "S", "B"],
    );
    for (const [i, marker] of elements.entries()) {
      const fill = fills[i];
      const buy = fill.side === "long";
      const candle = candles.find((c) => c.time === fill.time)!;
      const circle = marker.querySelector("circle")!;
      const [letter, label] = marker.querySelectorAll("text");
      const y = Number(circle.getAttribute("cy"));
      const r = Number(circle.getAttribute("r"));
      const labelY = Number(label.getAttribute("y"));
      const gap = buy
        ? y - r - project(candle.low)
        : project(candle.high) - (y + r);
      assert.equal(gap, executionMarkerMetrics(1).gap);
      assert.equal(Number(circle.getAttribute("cx")), fill.time * 100);
      assert.equal(Number(letter.getAttribute("y")), y);
      assert.ok(buy ? labelY > y + r : labelY < y - r);
      assert.equal(label.textContent, fill.price.toFixed(4));
      assert.equal(circle.getAttribute("fill"), buy ? "#168368" : "#c74752");
    }
  } finally {
    dom.window.close();
  }
});

test("same-side fills on a candle stack outward, prices reveal in chart units, off-chart fills stay hidden", () => {
  const fill = {
    time: 1,
    side: "long" as const,
    qty: 1,
    fee: 0,
    price: 99.1234,
    action: "Entry",
  };
  const dom = render(
    [
      fill,
      { ...fill, price: 99.9 },
      { ...fill, time: 3 },
      { ...fill, time: 9 },
    ],
    0.002,
  );
  try {
    const markers = [...dom.window.document.querySelectorAll(".fill-marker")];
    assert.equal(markers.length, 2);
    const y = (marker: Element) =>
      Number(marker.querySelector("circle")!.getAttribute("cy"));
    assert.equal(
      y(markers[1]) - y(markers[0]),
      executionMarkerMetrics(1).height,
    );
    assert.equal(
      markers[0].querySelectorAll("text")[1].textContent,
      "49561.70",
    );
    assert.equal(
      markers[1].querySelectorAll("text")[1].textContent,
      "49950.00",
    );
  } finally {
    dom.window.close();
  }
});
