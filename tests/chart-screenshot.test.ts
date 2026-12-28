import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import ChartExecutionMarkers from "../components/ChartExecutionMarkers";
import type { Candle, Fill } from "../lib/engine";
import { captureChartSurface } from "../lib/chart-screenshot";

test("exit screenshot crops to the native chart and preserves annotations, fill markers and labels without toolbars or game UI", async () => {
  const dom = new JSDOM(
    `<section id="panel">
      <header>Hidden market</header><div class="ohlc-bar">OHLC details</div>
      <div class="chart-surface"><div id="native"><a href="https://www.tradingview.com/">Chart attribution</a></div>
        <svg class="drawing-overlay" width="300" height="160"><path d="M10 10L50 50" stroke="blue"/><rect x="10" y="10" width="40" height="40" fill="#e8ad70" fill-opacity="0.18" stroke="none"/><text x="12" y="40">Measured move</text></svg>
        <div id="execution-root"></div>
        <div class="chart-line-controls"><span class="chart-control-label">Position label</span></div>
        <div class="oscillator-labels">MACD (12, 26, 9)</div>
        <div class="drawing-toolbar"><button>Weak</button><svg><text>Toolbar icon</text></svg></div>
        <details class="chart-indicators" open><summary>Indicators</summary><label>EMA 20 checkbox</label></details>
        <div class="drawing-magnet-menu">Magnet menu</div>
        <div class="chart-crosshair"><svg><text>Crosshair</text></svg></div>
        <div class="touch-crosshair-target">Inspection target</div>
        <div class="drawing-magnifier"><svg><text>Magnifier</text></svg></div>
        <div class="chart-order-menu">Place order</div>
        <form class="drawing-text-editor">Edit text</form>
        <span class="tooltip">Tooltip</span>
      </div>
      <div class="replay-toolbar">Next</div><footer>Game footer</footer>
    </section>`,
  );
  const { document } = dom.window;
  const old = new Map<string, PropertyDescriptor | undefined>();
  const pictures: Blob[] = [];
  const drawn: string[] = [];
  const blob = new Blob(["png"], { type: "image/png" });
  class ImageMock {
    onload?: () => void;
    onerror?: () => void;
    set src(_url: string) {
      this.onload?.();
    }
  }
  const set = (key: string, value: unknown) => {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  };
  for (const [k, v] of Object.entries({
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
    document,
    Element: dom.window.Element,
    Node: dom.window.Node,
    SVGSVGElement: dom.window.SVGSVGElement,
    XMLSerializer: dom.window.XMLSerializer,
    Image: ImageMock,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  }))
    set(k, v);
  const urlCreate = URL.createObjectURL,
    urlRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (b: Blob) => {
    pictures.push(b);
    return "blob:chart-svg";
  };
  URL.revokeObjectURL = () => {};
  const rect = (x: number, y: number, width: number, height: number) =>
    ({
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
      width,
      height,
      x,
      y,
      toJSON() {
        return {};
      },
    }) as DOMRect;
  const panel = document.getElementById("panel")!;
  const native = document.getElementById("native")!;
  const surface = document.querySelector<HTMLElement>(".chart-surface")!;
  const candles: Candle[] = [
    { time: 1, open: 100, high: 101, low: 99, close: 100 },
    { time: 2, open: 101, high: 103, low: 100, close: 102 },
  ];
  const fills: Fill[] = [
    { time: 1, side: "long", qty: 1, fee: 0, price: 99.1234, action: "Entry" },
    {
      time: 2,
      side: "short",
      qty: 1,
      fee: 0,
      price: 102.5678,
      action: "Take profit",
    },
  ];
  let nativePainted = false;
  const nativeCanvas = { width: 640 };
  const chart = {
    takeScreenshot: (top: boolean, crosshair: boolean) => {
      assert.equal(top, true);
      assert.equal(crosshair, false);
      nativePainted = true;
      return nativeCanvas;
    },
    paneSize: () => ({ width: 300, height: 150 }),
    timeScale: () => ({
      // Until the native draw, the old bar is one bar too far right and
      // the new exit bar has no coordinate. This recreates the reported bug.
      timeToCoordinate: (time: number) =>
        nativePainted ? (time === 1 ? 30 : 130) : time === 1 ? 50 : null,
    }),
  } as unknown as IChartApi;
  const series = {
    priceToCoordinate: (price: number) =>
      ((nativePainted ? 112 : 113) - price) * 6,
  } as unknown as ISeriesApi<"Candlestick">;
  let redraw: () => void = () => {};
  function LiveMarkers() {
    const [, setRevision] = useState(0);
    redraw = () => setRevision((n) => n + 1);
    return createElement(ChartExecutionMarkers, {
      chart,
      series,
      candles,
      fills,
      revealFactor: null,
      textScale: 1,
      theme: "light",
    });
  }
  const markerHost = document.getElementById("execution-root")!;
  const markerRoot = createRoot(markerHost);
  act(() => markerRoot.render(createElement(LiveMarkers)));
  const liveSvg = markerHost.querySelector("svg")!;
  assert.equal(liveSvg.querySelectorAll(".fill-marker").length, 1);
  assert.equal(liveSvg.querySelector("circle")?.getAttribute("cx"), "50");
  for (const el of [panel, ...panel.querySelectorAll("*")]) {
    (el as HTMLElement).style.opacity = "1";
    el.getBoundingClientRect = () =>
      el === panel
        ? rect(10, 15, 350, 260)
        : el === surface
          ? rect(15, 55, 340, 170)
          : el === native
            ? rect(20, 60, 320, 160)
            : el.matches("header, .ohlc-bar")
              ? rect(10, 15, 350, 20)
              : el.matches(".replay-toolbar, footer")
                ? rect(10, 225, 350, 40)
                : rect(22, 65, 300, 150);
  }
  Object.defineProperty(dom.window.Range.prototype, "getBoundingClientRect", {
    value: () => rect(25, 70, 80, 10),
  });
  let dimensions: number[] = [];
  let scale: number[] = [];
  const drawBoxes: number[][] = [];
  Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "getContext", {
    value: function (this: HTMLCanvasElement) {
      dimensions = [this.width, this.height];
      return {
        scale(x: number, y: number) {
          scale = [x, y];
        },
        save() {},
        restore() {},
        fillRect() {},
        beginPath() {},
        rect() {},
        clip() {},
        globalAlpha: 1,
        drawImage(image: unknown, ...box: number[]) {
          drawn.push(image === nativeCanvas ? "native" : "svg");
          drawBoxes.push(box);
        },
        fillText(text: string) {
          drawn.push(text);
        },
      };
    },
  });
  Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "toBlob", {
    value: (cb: (b: Blob) => void) => cb(blob),
  });
  try {
    const toolbarMarkup = surface.querySelector(".drawing-toolbar")!.outerHTML;
    let result: Blob | undefined;
    await act(async () => {
      result = await captureChartSurface(chart, native, surface, () => {
        assert.equal(
          nativePainted,
          true,
          "Refresh overlays after the synchronous chart paint",
        );
        flushSync(redraw);
      });
    });
    assert.equal(result, blob);
    assert.deepEqual(
      dimensions,
      [640, 320],
      "PNG uses the native chart rectangle, not panel or surface margins",
    );
    assert.deepEqual(scale, [2, 2]);
    assert.deepEqual(drawBoxes, [
      [0, 0, 320, 160],
      [2, 5, 300, 150],
      [2, 5, 300, 150],
    ]);
    assert.ok(drawn.includes("native"));
    assert.ok(drawn.includes("svg"));
    assert.ok(drawn.includes("Chart attribution"));
    assert.ok(drawn.includes("Position label"));
    assert.ok(drawn.includes("MACD (12, 26, 9)"));
    for (const hidden of [
      "Hidden market",
      "OHLC details",
      "Weak",
      "Toolbar icon",
      "Indicators",
      "EMA 20 checkbox",
      "Magnet menu",
      "Crosshair",
      "Inspection target",
      "Magnifier",
      "Place order",
      "Edit text",
      "Tooltip",
      "Next",
      "Game footer",
    ]) {
      assert.ok(!drawn.includes(hidden), `${hidden} must be excluded`);
    }
    assert.equal(
      pictures.length,
      2,
      "Only the chart drawings and execution marker SVGs are composited",
    );
    assert.equal(
      surface.querySelector(".drawing-toolbar")!.outerHTML,
      toolbarMarkup,
      "Screenshot leaves live controls untouched",
    );
    const markup = await pictures[0].text();
    assert.match(markup, /Measured move/);
    assert.match(markup, /M10 10L50 50/);
    assert.match(markup, /fill-opacity="0.18" stroke="none"/);
    const executions = await pictures[1].text();
    assert.match(executions, />B<\/text>/);
    assert.match(executions, />S<\/text>/);
    assert.match(executions, /99\.1234/);
    assert.match(executions, /102\.5678/);
    const exported = new JSDOM(executions, { contentType: "image/svg+xml" });
    try {
      const exportedMarkers = [
        ...exported.window.document.querySelectorAll(".fill-marker"),
      ];
      const liveMarkers = [...liveSvg.querySelectorAll(".fill-marker")];
      assert.deepEqual(
        exportedMarkers.map((m) => m.getAttribute("data-side")),
        ["buy", "sell"],
      );
      assert.equal(liveMarkers.length, 2);
      for (const [i, marker] of exportedMarkers.entries()) {
        const live = liveMarkers[i];
        const circle = marker.querySelector("circle")!;
        const liveCircle = live.querySelector("circle")!;
        for (const attr of [
          "cx",
          "cy",
          "r",
          "fill",
          "stroke",
          "stroke-width",
        ]) {
          assert.equal(
            circle.getAttribute(attr),
            liveCircle.getAttribute(attr),
            attr,
          );
        }
        const texts = marker.querySelectorAll("text");
        const liveTexts = live.querySelectorAll("text");
        for (const [j, text] of [...texts].entries()) {
          for (const attr of [
            "x",
            "y",
            "font-size",
            "font-weight",
            "fill",
            "stroke",
            "paint-order",
          ])
            assert.equal(
              text.getAttribute(attr),
              liveTexts[j].getAttribute(attr),
              attr,
            );
          assert.equal(text.textContent, liveTexts[j].textContent);
        }
      }
      assert.equal(
        exportedMarkers[0].querySelector("circle")!.getAttribute("cx"),
        "30",
      );
      assert.equal(
        exportedMarkers[1].querySelector("circle")!.getAttribute("cx"),
        "130",
      );
      assert.equal(
        exportedMarkers[0].querySelector("circle")!.getAttribute("cy"),
        "97",
      );
      assert.equal(
        exportedMarkers[1].querySelector("circle")!.getAttribute("cy"),
        "35",
      );
    } finally {
      exported.window.close();
    }
  } finally {
    act(() => markerRoot.unmount());
    URL.createObjectURL = urlCreate;
    URL.revokeObjectURL = urlRevoke;
    for (const [k, d] of old)
      d
        ? Object.defineProperty(globalThis, k, d)
        : Reflect.deleteProperty(globalThis, k);
    dom.window.close();
  }
});
