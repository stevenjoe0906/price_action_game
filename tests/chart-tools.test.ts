import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import ChartDrawings from "../components/ChartDrawings";

test("drawing toolbar places, previews, edits, hides, deletes, undoes, and measures through DOM pointer events", () => {
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="app"></div></body></html>',
    { url: "http://localhost" },
  );
  const values: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(values)) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  let captured: number | null = null;
  Object.defineProperties(dom.window.SVGElement.prototype, {
    setPointerCapture: {
      value: (id: number) => {
        captured = id;
      },
    },
    hasPointerCapture: { value: (id: number) => captured === id },
    releasePointerCapture: {
      value: () => {
        captured = null;
      },
    },
  });
  const host = dom.window.document.getElementById("app")!;
  const root = createRoot(host);
  let pauses = 0;
  const docBody = () => dom.window.document.body;
  const chart = {
    paneSize: () => ({ width: 600, height: 400 }),
    applyOptions: () => {},
    timeScale: () => ({
      coordinateToLogical: (x: number) => x / 10,
      logicalToCoordinate: (x: number) => x * 10,
      setVisibleLogicalRange: () => {},
    }),
  } as unknown as IChartApi;
  let magnetBars: {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
  }[] = [];
  const series = {
    coordinateToPrice: (y: number) => 100 - y / 10,
    priceToCoordinate: (p: number) => (100 - p) * 10,
    priceScale: () => ({ applyOptions: () => {} }),
    data: () => magnetBars,
  } as unknown as ISeriesApi<"Candlestick">;
  const button = (name: string) => {
    const b = [...host.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === name,
    );
    assert.ok(b, `Button ${name} exists`);
    return b;
  };
  const click = (name: string) => act(() => button(name).click());
  const pointer = (
    target: Element,
    type: string,
    x: number,
    y: number,
    pointerId = 1,
    options: MouseEventInit = {},
    pointerType = "mouse",
  ) => {
    const event = new dom.window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      ...options,
    });
    Object.defineProperties(event, {
      pointerId: { value: pointerId },
      pointerType: { value: pointerType },
    });
    act(() => target.dispatchEvent(event));
    return event;
  };
  const touch = (
    target: Element,
    type: string,
    x: number,
    y: number,
    id = 1,
    options: MouseEventInit = {},
  ) => pointer(target, type, x, y, id, options, "touch");
  const key = (value: string) =>
    act(() =>
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: value,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
  try {
    act(() =>
      root.render(
        createElement(ChartDrawings, {
          chart,
          series,
          candles: magnetBars,
          textScale: 1,
          onInteract: () => {
            pauses++;
          },
        }),
      ),
    );
    const svg = host.querySelector("svg.drawing-overlay")!;
    const lens = () => host.querySelector<SVGSVGElement>(".drawing-magnifier");
    const focus = () => [
      Number(lens()?.getAttribute("data-focus-x")),
      Number(lens()?.getAttribute("data-focus-y")),
    ];
    let menuOpens = 0;
    host.addEventListener("contextmenu", () => menuOpens++);
    const contextAt = (target: Element) => {
      const event = new dom.window.MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
      });
      act(() => target.dispatchEvent(event));
      return event;
    };
    click("Trendline");
    touch(svg, "pointerdown", 100, 100);
    assert.ok(lens(), "Magnifier opens on touch preview");
    assert.deepEqual(focus(), [100, 100]);
    const nativeTouch = new dom.window.Event("touchstart", {
      bubbles: true,
      cancelable: true,
    });
    svg.dispatchEvent(nativeTouch);
    assert.ok(
      nativeTouch.defaultPrevented,
      "Native long-press callout is prevented",
    );
    assert.ok(
      contextAt(svg).defaultPrevented,
      "Long press cannot open the trading menu",
    );
    assert.ok(lens(), "Long press must not cancel the magnifier");
    assert.equal(menuOpens, 0);
    assert.match(button("Drawing magnet mode").textContent!, /Weak/);
    touch(svg, "pointermove", 200, 50);
    assert.deepEqual(focus(), [200, 50]);
    let line = host.querySelector(".drawing-shape line")!;
    assert.equal(line.getAttribute("x2"), "200");
    touch(svg, "pointerup", 200, 50);
    assert.equal(lens(), null);
    assert.ok(
      !svg.classList.contains("is-placing"),
      "A swipe completes the drawing",
    );
    assert.equal(host.querySelectorAll(".drawing-handle").length, 2);
    assert.equal(button("Undo drawing").disabled, false);
    assert.equal(captured, null);
    assert.ok(
      contextAt(svg).defaultPrevented,
      "A delayed long-press menu is also blocked",
    );
    touch(svg, "pointerdown", 350, 60);
    touch(svg, "pointerup", 350, 60);
    assert.equal(
      line.getAttribute("x2"),
      "200",
      "Blank tap cannot move a completed endpoint",
    );
    assert.equal(line.getAttribute("y2"), "50");
    assert.equal(host.querySelectorAll(".drawing-shape").length, 1);
    // A new blank-chart gesture must still be able to open the trading menu.
    touch(host, "pointerdown", 350, 60);
    assert.equal(contextAt(host).defaultPrevented, false);
    assert.equal(menuOpens, 1);
    const endpoint = (name: string) =>
      host.querySelector(`.drawing-handle[data-handle="${name}"]`)!;
    assert.ok(
      +endpoint("from").getAttribute("r")! >= 22,
      "Endpoint grab area is at least 44px wide",
    );
    for (const type of ["mouse", "pen"]) {
      pointer(endpoint("from"), "pointerdown", 100, 100, 1, {}, type);
      assert.equal(lens(), null, `${type} does not open the magnifier`);
      pointer(svg, "pointerup", 100, 100, 1, {}, type);
    }
    assert.ok(
      touch(endpoint("from"), "pointerdown", 112, 104).defaultPrevented,
    );
    assert.equal(captured, 1);
    assert.deepEqual(
      focus(),
      [100, 100],
      "Lens follows the actual anchor, not an offset finger",
    );
    assert.equal(docBody().style.overflow, "hidden");
    assert.equal(
      host.style.touchAction,
      "none",
      "HTML chart ancestor blocks native touch scrolling",
    );
    touch(svg, "pointermove", 142, 124);
    assert.deepEqual(focus(), [130, 120]);
    line = host.querySelector(".drawing-shape line")!;
    assert.equal(
      line.getAttribute("x1"),
      "130",
      "Start endpoint retains the finger grab offset",
    );
    assert.equal(line.getAttribute("y1"), "120");
    assert.equal(
      line.getAttribute("x2"),
      "200",
      "Resizing never moves the opposite endpoint",
    );
    const touchMove = new dom.window.Event("touchmove", { cancelable: true });
    dom.window.dispatchEvent(touchMove);
    assert.ok(
      touchMove.defaultPrevented,
      "Page scrolling is prevented during a drag",
    );
    touch(svg, "pointerup", 152, 134);
    assert.equal(lens(), null);
    assert.equal(
      line.getAttribute("x1"),
      "140",
      "Release coordinates commit even without a final move event",
    );
    assert.equal(captured, null);
    assert.equal(docBody().style.overflow, "");
    click("Undo drawing");
    touch(host.querySelector(".drawing-shape")!, "pointerdown", 150, 75);
    touch(svg, "pointerup", 150, 75);
    touch(endpoint("to"), "pointerdown", 205, 55);
    touch(svg, "pointermove", 265, 95);
    line = host.querySelector(".drawing-shape line")!;
    assert.equal(line.getAttribute("x2"), "260");
    assert.equal(line.getAttribute("y2"), "90");
    assert.equal(line.getAttribute("x1"), "100");
    touch(svg, "pointercancel", 265, 95, 2);
    assert.ok(lens(), "Secondary pointer cannot close the active magnifier");
    assert.equal(
      docBody().style.overflow,
      "hidden",
      "A second pointer cannot cancel the active drag",
    );
    touch(svg, "pointercancel", 265, 95);
    assert.ok(
      contextAt(svg).defaultPrevented,
      "A menu arriving after cancellation is still blocked",
    );
    assert.equal(lens(), null);
    assert.equal(
      line.getAttribute("x2"),
      "200",
      "Cancellation restores the endpoint",
    );
    assert.equal(docBody().style.overflow, "");
    touch(endpoint("to"), "pointerdown", 205, 55);
    touch(svg, "pointermove", 230, 80);
    touch(svg, "lostpointercapture", 230, 80);
    assert.equal(lens(), null);
    assert.equal(
      line.getAttribute("x2"),
      "200",
      "Losing pointer capture cancels the preview",
    );
    assert.equal(docBody().style.overflow, "");
    touch(endpoint("to"), "pointerdown", 205, 55);
    touch(svg, "pointermove", 255, 85);
    touch(svg, "pointerup", 255, 85);
    assert.equal(line.getAttribute("x2"), "250");
    assert.equal(line.getAttribute("y2"), "80");
    click("Undo drawing");
    touch(host.querySelector(".drawing-shape")!, "pointerdown", 150, 75);
    touch(svg, "pointermove", 200, 50);
    touch(svg, "pointerup", 200, 50);
    line = host.querySelector(".drawing-shape line")!;
    assert.equal(line.getAttribute("x1"), "150");
    assert.equal(line.getAttribute("y1"), "75");
    click("Undo drawing");
    assert.equal(
      host.querySelector(".drawing-shape line")!.getAttribute("x1"),
      "100",
    );
    click("Redo drawing");
    assert.equal(
      host.querySelector(".drawing-shape line")!.getAttribute("x1"),
      "150",
    );
    click("Hide drawings");
    assert.equal(host.querySelectorAll(".drawing-shape").length, 0);
    click("Show drawings");
    assert.equal(host.querySelectorAll(".drawing-shape").length, 1);
    click("Price range / percentage ruler");
    pointer(svg, "pointerdown", 100, 100);
    pointer(svg, "pointerup", 100, 100);
    pointer(svg, "pointermove", 300, 200);
    assert.match(
      host.querySelector(".drawing-shape:last-child text")!.textContent!,
      /-11\.11%.*20 bars/,
    );
    pointer(svg, "pointerdown", 300, 200);
    pointer(svg, "pointerup", 300, 200);
    assert.equal(host.querySelectorAll(".drawing-shape").length, 2);
    click("Delete selected drawing");
    assert.equal(host.querySelectorAll(".drawing-shape").length, 1);
    click("Undo drawing");
    assert.equal(host.querySelectorAll(".drawing-shape").length, 2);
    click("Rectangle");
    pointer(svg, "pointerdown", 50, 50);
    pointer(svg, "pointermove", 100, 100);
    assert.equal(host.querySelectorAll(".drawing-shape").length, 3);
    key("Escape");
    assert.equal(
      host.querySelectorAll(".drawing-shape").length,
      2,
      "Escape discards an unfinished drawing",
    );
    assert.ok(pauses >= 4, "Drawing interactions pause replay");
    click("Trendline");
    pointer(svg, "pointerdown", 300, 200);
    pointer(svg, "pointermove", 320, 200);
    pointer(svg, "pointerup", 320, 200);
    pointer(svg, "pointerdown", 320, 200);
    pointer(svg, "pointerup", 320, 200);
    // Both enlarged targets cover this point; the nearest endpoint must win.
    pointer(endpoint("to"), "pointerdown", 302, 200);
    pointer(svg, "pointermove", 302, 220);
    pointer(svg, "pointerup", 302, 220);
    const shortLine = host.querySelector(".drawing-shape.selected line")!;
    for (const [axis, value] of Object.entries({
      x1: 300,
      y1: 220,
      x2: 320,
      y2: 200,
    })) {
      assert.ok(Math.abs(Number(shortLine.getAttribute(axis)) - value) < 1e-7);
    }
    const beforeFib = host.querySelectorAll(".drawing-shape").length;
    click("Fibonacci retracement");
    pointer(svg, "pointerdown", 100, 80);
    pointer(svg, "pointermove", 300, 180);
    pointer(svg, "pointerup", 300, 180);
    pointer(svg, "pointerdown", 300, 180);
    pointer(svg, "pointerup", 300, 180);
    assert.equal(
      host.querySelectorAll('[data-kind="fib"] [data-level]').length,
      5,
    );
    const fibText = (level: string) =>
      host.querySelector(`[data-kind="fib"] [data-level="${level}"] text`)!
        .textContent;
    assert.equal(fibText("1"), "100% · 82.0000");
    assert.equal(fibText("0"), "0% · 92.0000");
    pointer(endpoint("from"), "pointerdown", 100, 80);
    pointer(svg, "pointermove", 120, 100);
    pointer(svg, "pointerup", 120, 100);
    assert.equal(fibText("0"), "0% · 90.0000");
    assert.equal(
      fibText("1"),
      "100% · 82.0000",
      "Opposite Fibonacci anchor stays fixed",
    );
    const fib = host.querySelector('[data-kind="fib"]')!;
    pointer(fib, "pointerdown", 400, 130);
    pointer(svg, "pointermove", 420, 140);
    pointer(svg, "pointerup", 420, 140);
    assert.equal(fibText("1"), "100% · 81.0000");
    assert.equal(fibText("0"), "0% · 89.0000");
    click("Undo drawing");
    assert.equal(fibText("1"), "100% · 82.0000");
    click("Redo drawing");
    assert.equal(fibText("1"), "100% · 81.0000");
    click("Undo drawing");
    pointer(fib, "pointerdown", 400, 130);
    pointer(svg, "pointerup", 400, 130);
    pointer(endpoint("to"), "pointerdown", 300, 180);
    pointer(svg, "pointermove", 350, 200);
    assert.equal(fibText("1"), "100% · 80.0000");
    pointer(svg, "pointercancel", 350, 200);
    assert.equal(fibText("1"), "100% · 82.0000");
    assert.equal(docBody().style.overflow, "");
    act(() =>
      root.render(
        createElement(ChartDrawings, {
          chart,
          series,
          candles: magnetBars,
          textScale: 1,
          revealFactor: 0.01,
          onInteract: () => {
            pauses++;
          },
        }),
      ),
    );
    assert.equal(
      fibText("1"),
      "100% · 8200.00",
      "Completed-turn labels convert without changing drawing geometry",
    );
    pointer(fib, "pointerdown", 400, 130);
    pointer(svg, "pointerup", 400, 130);
    click("Delete selected drawing");
    assert.equal(host.querySelectorAll(".drawing-shape").length, beforeFib);
    click("Undo drawing");
    assert.equal(host.querySelectorAll('[data-kind="fib"]').length, 1);
    click("Fibonacci retracement");
    pointer(svg, "pointerdown", 50, 50);
    pointer(svg, "pointerup", 50, 50);
    pointer(svg, "pointermove", 150, 150);
    pointer(svg, "pointerdown", 150, 150);
    assert.equal(
      host.querySelectorAll('[data-kind="fib"]').length,
      2,
      "Two-click placement works on Fibonacci drawings",
    );
    click("Fibonacci retracement");
    pointer(svg, "pointerdown", 60, 60);
    key("Escape");
    assert.equal(
      host.querySelectorAll('[data-kind="fib"]').length,
      2,
      "Escape discards an unfinished retracement",
    );
    assert.equal(fibText("2"), "200% · 7400.00");
    const countBeforeExtension = host.querySelectorAll(".drawing-shape").length;
    const extension = () => host.querySelector('[data-kind="fib-extension"]')!;
    const extensionY = (level: number) =>
      Number(
        extension()
          .querySelector(`[data-level="${level}"] line`)!
          .getAttribute("y1"),
      );
    const extHandle = (handle: string) =>
      extension().querySelector(`[data-handle="${handle}"]`)!;
    click("Trend-Based Fib Extension");
    pointer(svg, "pointerdown", 100, 300);
    pointer(svg, "pointerup", 100, 300);
    pointer(svg, "pointermove", 200, 100);
    assert.equal(
      extension().querySelectorAll("[data-level]").length,
      0,
      "No target before the pullback stage",
    );
    pointer(svg, "pointerdown", 200, 100);
    pointer(svg, "pointerup", 200, 100);
    assert.match(
      host.querySelector('[role="status"]')!.textContent!,
      /pullback/,
    );
    pointer(svg, "pointermove", 300, 200);
    assert.equal(extensionY(0), 200);
    assert.equal(extensionY(1), 0);
    pointer(svg, "pointerdown", 300, 200);
    pointer(svg, "pointerup", 300, 200);
    assert.equal(extension().querySelectorAll(".drawing-handle").length, 3);
    assert.equal(
      extension().querySelector('[data-level="1"] text')!.textContent,
      "100% · 10000.00",
    );
    // One undo removes the complete three-anchor drawing.
    click("Undo drawing");
    assert.equal(
      host.querySelectorAll('[data-kind="fib-extension"]').length,
      0,
    );
    click("Redo drawing");
    assert.equal(extensionY(1), 0);
    // Reselect after undo/redo and edit C without changing the first leg.
    pointer(extension(), "pointerdown", 350, 200);
    pointer(svg, "pointerup", 350, 200);
    pointer(extHandle("third"), "pointerdown", 300, 200);
    pointer(svg, "pointermove", 400, 250);
    pointer(svg, "pointerup", 400, 250);
    assert.equal(extensionY(0), 250);
    assert.equal(extensionY(1), 50);
    pointer(extHandle("to"), "pointerdown", 200, 100);
    pointer(svg, "pointermove", 200, 150);
    pointer(svg, "pointerup", 200, 150);
    assert.equal(extensionY(0), 250);
    assert.equal(extensionY(1), 100);
    pointer(extHandle("from"), "pointerdown", 100, 300);
    pointer(svg, "pointermove", 100, 320);
    pointer(svg, "pointerup", 100, 320);
    assert.equal(extensionY(0), 250);
    assert.equal(extensionY(1), 80);
    click("Undo drawing");
    assert.equal(extensionY(1), 100);
    pointer(extension(), "pointerdown", 350, 200);
    pointer(svg, "pointerup", 350, 200);
    pointer(extHandle("third"), "pointerdown", 400, 250);
    pointer(svg, "pointermove", 420, 270);
    pointer(svg, "pointercancel", 420, 270);
    assert.equal(
      extensionY(0),
      250,
      "Cancelled C edit restores the pullback anchor",
    );
    assert.equal(extensionY(1), 100);
    pointer(extension().querySelector("polyline")!, "pointerdown", 450, 150);
    pointer(svg, "pointermove", 460, 160);
    pointer(svg, "pointerup", 460, 160);
    assert.equal(extensionY(0), 260);
    assert.equal(extensionY(1), 110);
    click("Undo drawing");
    assert.equal(extensionY(1), 100);
    click("Trend-Based Fib Extension");
    pointer(svg, "pointerdown", 100, 300);
    pointer(svg, "pointermove", 200, 100);
    pointer(svg, "pointerup", 200, 100);
    assert.match(
      host.querySelector('[role="status"]')!.textContent!,
      /end of Leg 1/,
    );
    pointer(svg, "pointerdown", 200, 100);
    pointer(svg, "pointerup", 200, 100);
    assert.match(
      host.querySelector('[role="status"]')!.textContent!,
      /pullback/,
    );
    pointer(svg, "pointermove", 300, 200);
    key("Escape");
    assert.equal(
      host.querySelectorAll(".drawing-shape").length,
      countBeforeExtension + 1,
    );
    click("Trend-Based Fib Extension");
    pointer(svg, "pointerdown", 100, 300);
    pointer(svg, "pointerup", 100, 300);
    pointer(svg, "pointermove", 200, 100);
    pointer(svg, "pointerdown", 200, 100);
    pointer(svg, "pointerup", 200, 100);
    pointer(svg, "pointermove", 300, 200);
    pointer(svg, "pointerdown", 300, 200);
    pointer(svg, "pointerup", 300, 200);
    assert.equal(
      host.querySelectorAll('[data-kind="fib-extension"]').length,
      2,
      "Three clicks complete the extension",
    );
    click("Delete selected drawing");
    assert.equal(
      host.querySelectorAll('[data-kind="fib-extension"]').length,
      1,
    );
    // Exercise snapping through the same pointer handlers as mouse/touch drawing.
    magnetBars.push(
      ...Array.from({ length: 60 }, (_, time) => ({
        time,
        open: 80,
        high: 90,
        low: 60,
        close: 70,
      })),
    );
    const setMode = (value: string) => {
      click("Drawing magnet mode");
      const label =
        value === "off"
          ? "Magnet off"
          : `${value[0].toUpperCase()}${value.slice(1)} magnet`;
      act(() =>
        dom.window.document
          .querySelector<HTMLButtonElement>(
            `[role="menuitemradio"][aria-label="${label}"]`,
          )!
          .click(),
      );
    };
    setMode("weak");
    click("Trendline");
    pointer(svg, "pointerdown", 102, 102);
    pointer(svg, "pointermove", 202, 202);
    assert.ok(host.querySelector(".drawing-snap-target"));
    pointer(svg, "pointerup", 202, 202);
    pointer(svg, "pointerdown", 202, 202);
    pointer(svg, "pointerup", 202, 202);
    let snappedLine = host.querySelector(".drawing-shape.selected line")!;
    assert.equal(snappedLine.getAttribute("x1"), "100");
    assert.equal(snappedLine.getAttribute("y1"), "100");
    assert.equal(snappedLine.getAttribute("x2"), "200");
    assert.equal(snappedLine.getAttribute("y2"), "200");
    touch(endpoint("to"), "pointerdown", 200, 200);
    touch(svg, "pointermove", 302, 318);
    assert.ok(
      contextAt(svg).defaultPrevented,
      "Long press cannot interrupt editing",
    );
    assert.deepEqual(
      focus(),
      [300, 300],
      "Lens follows the snapped OHLC anchor",
    );
    assert.ok(
      lens()?.querySelector("g > g > rect"),
      "Revealed candles are rendered in the lens",
    );
    assert.equal(lens()?.querySelector("text")?.textContent, "7000.00");
    touch(svg, "pointerup", 302, 318);
    assert.equal(lens(), null);
    snappedLine = host.querySelector(".drawing-shape.selected line")!;
    assert.equal(snappedLine.getAttribute("x2"), "300");
    assert.equal(snappedLine.getAttribute("y2"), "300");
    // Translating the drawing snaps its first anchor and preserves the vector.
    pointer(snappedLine, "pointerdown", 200, 200);
    pointer(svg, "pointermove", 242, 202);
    pointer(svg, "pointerup", 242, 202);
    snappedLine = host.querySelector(".drawing-shape.selected line")!;
    assert.equal(snappedLine.getAttribute("x1"), "140");
    assert.equal(snappedLine.getAttribute("y1"), "100");
    assert.equal(snappedLine.getAttribute("x2"), "340");
    assert.equal(snappedLine.getAttribute("y2"), "300");
    setMode("strong");
    click("Horizontal line");
    pointer(svg, "pointerdown", 102, 360);
    assert.equal(
      host.querySelector(".drawing-shape.selected line")!.getAttribute("y1"),
      "400",
    );
    setMode("off");
    click("Horizontal line");
    pointer(svg, "pointerdown", 102, 360);
    assert.equal(
      host.querySelector(".drawing-shape.selected line")!.getAttribute("y1"),
      "360",
    );
    click("Horizontal line");
    const modified = new dom.window.MouseEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      clientX: 102,
      clientY: 360,
      button: 0,
      ctrlKey: true,
    });
    Object.defineProperty(modified, "pointerId", { value: 1 });
    act(() => svg.dispatchEvent(modified));
    assert.equal(
      host.querySelector(".drawing-shape.selected line")!.getAttribute("y1"),
      "400",
    );
    setMode("strong");
    click("Trend-Based Fib Extension");
    pointer(svg, "pointerdown", 102, 302);
    pointer(svg, "pointerup", 102, 302);
    pointer(svg, "pointerdown", 202, 102);
    pointer(svg, "pointerup", 202, 102);
    pointer(svg, "pointermove", 302, 202);
    pointer(svg, "pointerdown", 302, 202);
    const snappedExtension = [
      ...host.querySelectorAll('[data-kind="fib-extension"]'),
    ].at(-1)!;
    for (const [handle, x, y] of [
      ["from", 100, 300],
      ["to", 200, 100],
      ["third", 300, 200],
    ] as const) {
      const anchor = snappedExtension.querySelector(
        `[data-handle="${handle}"]`,
      )!;
      assert.equal(Number(anchor.getAttribute("cx")), x);
      assert.equal(Number(anchor.getAttribute("cy")), y);
    }
    setMode("off");
    const selectedLine = () =>
      host.querySelector(".drawing-shape.selected line")!;
    const lineCoordinate = (axis: string) =>
      Number(selectedLine().getAttribute(axis));
    const shift = (type: "keydown" | "keyup") =>
      act(() =>
        dom.window.dispatchEvent(
          new dom.window.KeyboardEvent(type, {
            key: "Shift",
            shiftKey: type === "keydown",
            bubbles: true,
          }),
        ),
      );
    // Shift can toggle a stationary draft without needing another pointer move.
    click("Trendline");
    pointer(svg, "pointerdown", 100, 100);
    pointer(svg, "pointermove", 200, 130);
    assert.equal(lineCoordinate("y2"), 130);
    shift("keydown");
    assert.equal(lineCoordinate("y2"), 100);
    shift("keyup");
    assert.equal(lineCoordinate("y2"), 130);
    shift("keydown");
    pointer(svg, "pointerup", 200, 130, 1, { shiftKey: true });
    pointer(svg, "pointerdown", 200, 130, 1, { shiftKey: true });
    pointer(svg, "pointerup", 200, 130, 1, { shiftKey: true });
    assert.equal(lineCoordinate("x2"), 200);
    assert.equal(lineCoordinate("y2"), 100);
    shift("keyup");
    // Shift during endpoint edits constrains against the fixed opposite endpoint.
    pointer(endpoint("to"), "pointerdown", 200, 100);
    pointer(svg, "pointermove", 115, 280, 1, { shiftKey: true });
    pointer(svg, "pointerup", 115, 280, 1, { shiftKey: true });
    assert.equal(lineCoordinate("x1"), 100);
    assert.equal(lineCoordinate("x2"), 100);
    assert.equal(lineCoordinate("y2"), 280);
    click("Undo drawing");
    const lastLine = () =>
      [...host.querySelectorAll(".drawing-shape")]
        .at(-1)!
        .querySelector("line")!;
    assert.equal(Number(lastLine().getAttribute("x2")), 200);
    assert.equal(Number(lastLine().getAttribute("y2")), 100);
    // Two-click placement supports the vertical constraint too.
    click("Trendline");
    pointer(svg, "pointerdown", 200, 100);
    pointer(svg, "pointerup", 200, 100);
    pointer(svg, "pointermove", 220, 250, 1, { shiftKey: true });
    assert.equal(lineCoordinate("x2"), 200);
    pointer(svg, "pointerdown", 220, 250, 1, { shiftKey: true });
    assert.equal(lineCoordinate("x2"), 200);
    assert.equal(lineCoordinate("y2"), 250);
    // Releasing Shift before completing leaves the final point unconstrained.
    click("Trendline");
    pointer(svg, "pointerdown", 100, 100);
    pointer(svg, "pointermove", 200, 130, 1, { shiftKey: true });
    assert.equal(lineCoordinate("y2"), 100);
    shift("keyup");
    pointer(svg, "pointerup", 200, 130);
    pointer(svg, "pointerdown", 200, 130);
    pointer(svg, "pointerup", 200, 130);
    assert.equal(lineCoordinate("y2"), 130);
    // Strong magnet may change price, but must never break the horizontal lock.
    setMode("strong");
    click("Trendline");
    pointer(svg, "pointerdown", 100, 100);
    pointer(svg, "pointermove", 260, 145, 1, { shiftKey: true });
    pointer(svg, "pointerup", 260, 145, 1, { shiftKey: true });
    pointer(svg, "pointerdown", 260, 145, 1, { shiftKey: true });
    pointer(svg, "pointerup", 260, 145, 1, { shiftKey: true });
    assert.equal(lineCoordinate("y2"), 100);
    setMode("off");
    // Axis choice uses pixel distance, even if price and time scales differ.
    const project = series.priceToCoordinate;
    const inverse = series.coordinateToPrice;
    series.priceToCoordinate = ((p: number) =>
      (100 - p) * 100) as typeof project;
    series.coordinateToPrice = ((y: number) => 100 - y / 100) as typeof inverse;
    click("Trendline");
    pointer(svg, "pointerdown", 100, 100);
    pointer(svg, "pointermove", 120, 300, 1, { shiftKey: true });
    pointer(svg, "pointerup", 120, 300, 1, { shiftKey: true });
    pointer(svg, "pointerdown", 120, 300, 1, { shiftKey: true });
    pointer(svg, "pointerup", 120, 300, 1, { shiftKey: true });
    assert.equal(lineCoordinate("x2"), 100);
    assert.ok(Math.abs(lineCoordinate("y2") - 300) < 1e-8);
    series.priceToCoordinate = project;
    series.coordinateToPrice = inverse;
    // Shift on a ray always locks the price, even when the pointer moves
    // primarily vertically. Both keyboard transitions update a stationary draft.
    click("Ray");
    pointer(svg, "pointerdown", 100, 100);
    pointer(svg, "pointerup", 100, 100);
    pointer(svg, "pointermove", 140, 290);
    assert.notEqual(lineCoordinate("y2"), 100);
    shift("keydown");
    assert.equal(lineCoordinate("x2"), 600);
    assert.equal(lineCoordinate("y2"), 100);
    shift("keyup");
    assert.notEqual(lineCoordinate("y2"), 100);
    shift("keydown");
    pointer(svg, "pointerdown", 140, 290, 1, { shiftKey: true });
    pointer(svg, "pointerup", 140, 290, 1, { shiftKey: true });
    assert.equal(endpoint("to").getAttribute("cx"), "140");
    assert.equal(endpoint("to").getAttribute("cy"), "100");
    shift("keyup");
    // Shift also keeps a ray horizontal when resizing in the opposite direction.
    pointer(endpoint("to"), "pointerdown", 140, 100);
    pointer(svg, "pointermove", 50, 300, 1, { shiftKey: true });
    pointer(svg, "pointerup", 50, 300, 1, { shiftKey: true });
    assert.equal(lineCoordinate("x1"), 100);
    assert.equal(lineCoordinate("x2"), 0);
    assert.equal(lineCoordinate("y1"), 100);
    assert.equal(lineCoordinate("y2"), 100);
    // The toolbar lock updates a stationary preview and toggles off to freely
    // place the endpoint again (without a stale Shift state).
    click("Trendline");
    pointer(svg, "pointerdown", 100, 100);
    pointer(svg, "pointerup", 100, 100);
    pointer(svg, "pointermove", 140, 250);
    click("Horizontal lock");
    assert.equal(
      button("Horizontal lock").getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(lineCoordinate("y2"), 100);
    click("Horizontal lock");
    assert.equal(
      button("Horizontal lock").getAttribute("aria-pressed"),
      "false",
    );
    assert.equal(lineCoordinate("y2"), 250);
    pointer(svg, "pointerdown", 140, 250);
    pointer(svg, "pointerup", 140, 250);
    // Touch taps still place individual anchors, and the second held tap can be
    // moved with the magnifier before release.
    setMode("off");
    click("Trendline");
    touch(svg, "pointerdown", 100, 100);
    assert.ok(
      contextAt(svg).defaultPrevented,
      "Holding the first anchor cannot cancel it",
    );
    assert.ok(lens());
    touch(svg, "pointerup", 100, 100);
    assert.ok(svg.classList.contains("is-placing"));
    touch(svg, "pointerdown", 200, 150);
    assert.ok(lens());
    assert.ok(contextAt(svg).defaultPrevented);
    touch(svg, "pointermove", 220, 170);
    touch(svg, "pointerup", 225, 175);
    assert.equal(lineCoordinate("x2"), 225);
    assert.equal(lineCoordinate("y2"), 175);
    assert.ok(!svg.classList.contains("is-placing"));
    // The explicit Off choice remains free, even close to candle OHLC.
    assert.match(button("Drawing magnet mode").textContent!, /Off/);
    // A touch on an unselected stroke close to its end edits that end instead
    // of shifting the whole object. All candles have OHLC at 200/100/400/300.
    const touchLine = selectedLine();
    key("Escape");
    setMode("weak");
    touch(touchLine, "pointerdown", 223, 175);
    assert.ok(lens());
    assert.ok(contextAt(svg).defaultPrevented);
    touch(svg, "pointermove", 300, 118);
    assert.deepEqual(
      focus(),
      [300, 100],
      "Unselected endpoint snaps to candle high",
    );
    touch(svg, "pointerup", 300, 118);
    assert.equal(touchLine.getAttribute("x1"), "100");
    assert.equal(touchLine.getAttribute("y1"), "100");
    assert.equal(touchLine.getAttribute("x2"), "300");
    assert.equal(touchLine.getAttribute("y2"), "100");
    // All four OHLC points remain available when a touch endpoint is dragged.
    for (const [x, y] of [
      [310, 200],
      [320, 300],
      [330, 400],
      [340, 100],
    ]) {
      const previousX = Number(touchLine.getAttribute("x2"));
      const previousY = Number(touchLine.getAttribute("y2"));
      touch(endpoint("to"), "pointerdown", previousX, previousY);
      const near = y === 400 ? y - 16 : y + 16;
      touch(svg, "pointermove", x, near);
      assert.deepEqual(focus(), [x, y]);
      touch(svg, "pointerup", x, near);
      assert.equal(Number(touchLine.getAttribute("x2")), x);
      assert.equal(Number(touchLine.getAttribute("y2")), y);
    }
    setMode("off");
    // Touch users can force horizontal trendlines even when strong magnet
    // would otherwise pull the endpoint to a different OHLC.
    setMode("strong");
    click("Trendline");
    click("Horizontal lock");
    touch(svg, "pointerdown", 100, 101);
    touch(svg, "pointermove", 120, 378);
    assert.deepEqual(focus(), [120, 100]);
    assert.equal(lineCoordinate("y2"), 100);
    assert.equal(
      host.querySelector(".drawing-snap-target"),
      null,
      "Do not show a false snap ring",
    );
    touch(svg, "pointerup", 120, 378);
    assert.ok(!svg.classList.contains("is-placing"));
    assert.equal(lineCoordinate("x2"), 120);
    assert.equal(lineCoordinate("y2"), 100);
    assert.equal(
      button("Horizontal lock").getAttribute("aria-pressed"),
      "true",
      "The lock stays enabled until toggled off",
    );
    click("Horizontal lock");
    // Enable H after placing the first ray anchor using a tap. The leftward
    // ray locks to that candle's close even while the finger is near the high.
    click("Ray");
    touch(svg, "pointerdown", 200, 302);
    touch(svg, "pointerup", 200, 302);
    click("Horizontal lock");
    touch(svg, "pointerdown", 150, 102);
    assert.deepEqual(focus(), [150, 300]);
    touch(svg, "pointerup", 150, 102);
    assert.equal(lineCoordinate("x1"), 200);
    assert.equal(lineCoordinate("x2"), 0);
    assert.equal(lineCoordinate("y1"), 300);
    assert.equal(lineCoordinate("y2"), 300);
    // Endpoint resizing respects H on touch without changing the ray origin.
    touch(endpoint("to"), "pointerdown", 150, 300);
    touch(svg, "pointermove", 250, 120);
    assert.deepEqual(focus(), [250, 300]);
    touch(svg, "pointerup", 250, 120);
    assert.equal(lineCoordinate("x1"), 200);
    assert.equal(lineCoordinate("x2"), 600);
    assert.equal(lineCoordinate("y2"), 300);
    click("Horizontal lock");
    assert.equal(
      button("Horizontal lock").getAttribute("aria-pressed"),
      "false",
    );
    setMode("off");
    click("Trend-Based Fib Extension");
    touch(svg, "pointerdown", 100, 300);
    touch(svg, "pointermove", 200, 100);
    touch(svg, "pointerup", 200, 100);
    assert.ok(
      svg.classList.contains("is-placing"),
      "A/B swipe still requires the third anchor",
    );
    touch(svg, "pointerdown", 300, 200);
    touch(svg, "pointerup", 300, 200);
    assert.equal(
      host
        .querySelector('.drawing-shape.selected[data-kind="fib-extension"]')
        ?.querySelectorAll(".drawing-handle").length,
      3,
    );
    assert.ok(!svg.classList.contains("is-placing"));
    click("Gann Box");
    touch(svg, "pointerdown", 100, 100);
    touch(svg, "pointermove", 220, 200);
    touch(svg, "pointerup", 220, 200);
    assert.equal(
      host
        .querySelector('.drawing-shape.selected[data-kind="gann-box"]')
        ?.querySelectorAll(".drawing-handle").length,
      4,
    );
    assert.ok(!svg.classList.contains("is-placing"));
    // A single-anchor tool can be positioned with a touch drag too.
    click("Horizontal line");
    touch(svg, "pointerdown", 50, 50);
    touch(svg, "pointermove", 60, 75);
    touch(svg, "pointerup", 60, 80);
    assert.equal(lineCoordinate("y1"), 80);
    assert.ok(!svg.classList.contains("is-placing"));
    pointer(host, "pointerdown", 250, 250, 1, { button: 2 });
    assert.equal(
      contextAt(host).defaultPrevented,
      false,
      "Desktop right-click is not suppressed",
    );
    click("Trendline");
    touch(svg, "pointerdown", 50, 50);
    assert.ok(lens());
    key("Escape");
    assert.equal(lens(), null, "Escape hides the lens");
    click("Trendline");
    touch(svg, "pointerdown", 50, 50);
    assert.ok(lens());
    act(() => dom.window.dispatchEvent(new dom.window.Event("blur")));
    assert.equal(lens(), null, "Window blur hides the lens");
    click("Trendline");
    touch(svg, "pointerdown", 50, 50);
    assert.equal(docBody().style.overflow, "hidden");
    act(() => root.unmount());
    assert.equal(
      docBody().style.overflow,
      "",
      "Unmount restores page scrolling",
    );
    assert.equal(host.style.touchAction, "");
    const afterUnmount = new dom.window.Event("touchmove", {
      cancelable: true,
    });
    dom.window.dispatchEvent(afterUnmount);
    assert.equal(
      afterUnmount.defaultPrevented,
      false,
      "Touch listener is removed",
    );
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
