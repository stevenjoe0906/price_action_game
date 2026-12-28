import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import ChartCrosshair from "../components/ChartCrosshair";

test("touch tap toggles inspection, drag moves guides without panning, and exit restores navigation", () => {
  const dom = new JSDOM(
    '<div id="surface"><div class="chart-canvas"></div><div id="overlay"></div></div>',
  );
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  const doc = dom.window.document;
  const canvas = doc.querySelector<HTMLDivElement>(".chart-canvas")!;
  const surface = doc.getElementById("surface")!;
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20 }) as DOMRect;
  const captures = new Set<number>();
  surface.setPointerCapture = (id) => {
    captures.add(id);
  };
  surface.hasPointerCapture = (id) => captures.has(id);
  surface.releasePointerCapture = (id) => {
    captures.delete(id);
  };
  let locked = false,
    pans = 0;
  let pinchLocked = false;
  let viewportChanges = 0;
  let time = { from: 40, to: 99 };
  let price = { from: 80, to: 120 };
  const transitions: string[] = [];
  const onInspectionChange = (active: boolean) => {
    locked = active;
    transitions.push("inspection:" + active);
  };
  const onTwoFingerChange = (active: boolean) => {
    pinchLocked = active;
    transitions.push("gesture:" + active);
  };
  canvas.addEventListener("pointermove", () => {
    if (!locked && !pinchLocked) pans++;
  });
  const chart = {
    paneSize: () => ({ width: 600, height: 400 }),
    timeScale: () => ({
      coordinateToLogical: (x: number) => x / 10,
      logicalToCoordinate: (x: number) => x * 10,
      options: () => ({ minBarSpacing: 0.5, maxBarSpacing: 0 }),
      getVisibleLogicalRange: () => time,
      setVisibleLogicalRange: (r: typeof time) => {
        time = r;
      },
    }),
    priceScale: () => ({
      getVisibleRange: () => price,
      setVisibleRange: (r: typeof price) => {
        price = r;
      },
    }),
  } as unknown as IChartApi;
  const series = {
    coordinateToPrice: (y: number) => 100 - y / 10,
    priceToCoordinate: (p: number) =>
      340 - ((p - price.from) * 300) / (price.to - price.from),
  } as unknown as ISeriesApi<"Candlestick">;
  const root = createRoot(doc.getElementById("overlay")!);
  const render = (blocked = false) =>
    act(() =>
      root.render(
        createElement(ChartCrosshair, {
          chart,
          series,
          canvas,
          anchor: 10,
          theme: "dark",
          textScale: 1,
          blocked,
          onInspectionChange,
          onTwoFingerChange,
          onTwoFingerViewportChange: () => {
            viewportChanges++;
          },
        }),
      ),
    );
  const pointer = (
    target: Element,
    type: string,
    x: number,
    y: number,
    id = 1,
  ) => {
    const event = new dom.window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x + 10,
      clientY: y + 20,
    });
    Object.defineProperties(event, {
      pointerType: { value: "touch" },
      pointerId: { value: id },
    });
    act(() => target.dispatchEvent(event));
    return event;
  };
  const tap = (target: Element, x: number, y: number) => {
    pointer(target, "pointerdown", x, y);
    pointer(target, "pointerup", x, y);
  };
  const target = () => doc.querySelector(".touch-crosshair-target")!;
  try {
    render();
    pointer(canvas, "pointerdown", 100, 100);
    pointer(canvas, "pointermove", 160, 130);
    pointer(canvas, "pointerup", 160, 130);
    assert.equal(pans, 1, "Ordinary dragging pans and never enters inspection");
    assert.equal(target(), null);
    tap(canvas, 200, 100);
    assert.equal(locked, true);
    assert.ok(target());
    assert.equal(doc.querySelector(".crosshair-price")?.textContent, "90.0000");
    assert.equal(doc.querySelector(".crosshair-bar")?.textContent, "Bar 11");
    assert.ok(pointer(target(), "pointerdown", 200, 100).defaultPrevented);
    assert.deepEqual([...captures], [1]);
    assert.ok(pointer(surface, "pointermove", 300, 150).defaultPrevented);
    pointer(surface, "pointerup", 300, 150);
    assert.equal(captures.size, 0);
    assert.equal(locked, true, "Releasing a drag keeps inspection active");
    assert.equal(pans, 1, "Inspection dragging never reaches the chart canvas");
    assert.equal(doc.querySelector(".crosshair-price")?.textContent, "85.0000");
    assert.equal(doc.querySelector(".crosshair-bar")?.textContent, "Bar 21");
    act(() => surface.dispatchEvent(new dom.window.Event("pointerleave")));
    assert.ok(target(), "Crosshair remains after the finger lifts/leaves");
    pointer(target(), "pointerdown", 120, 90);
    assert.equal(
      doc.querySelector(".chart-crosshair"),
      null,
      "Exit tap hides guides immediately instead of moving them",
    );
    assert.ok(target(), "Capture target stays mounted through pointer release");
    pointer(surface, "pointermove", 122, 91);
    assert.equal(
      doc.querySelector(".chart-crosshair"),
      null,
      "Small tap jitter does not move or restore guides",
    );
    pointer(surface, "pointerup", 122, 91);
    assert.equal(locked, false);
    assert.equal(doc.querySelector(".chart-crosshair"), null);
    pointer(canvas, "pointerdown", 100, 100);
    pointer(canvas, "pointermove", 150, 100);
    pointer(canvas, "pointerup", 150, 100);
    assert.equal(pans, 2, "Normal chart panning is restored");
    // Two-finger plot interaction owns both contacts, bypassing native
    // panning, and uses the same scale on time and price.
    pointer(canvas, "pointerdown", 200, 150);
    assert.ok(pointer(canvas, "pointerdown", 400, 250, 2).defaultPrevented);
    assert.equal(pinchLocked, true);
    assert.deepEqual([...captures], [1, 2]);
    const nativeMove = new dom.window.Event("touchmove", {
      bubbles: true,
      cancelable: true,
    });
    act(() => canvas.dispatchEvent(nativeMove));
    assert.ok(nativeMove.defaultPrevented);
    pointer(surface, "pointermove", 100, 100);
    pointer(surface, "pointermove", 500, 300, 2);
    assert.ok(Math.abs(time.to - time.from + 1 - 30) < 1e-8);
    assert.ok(Math.abs(price.to - price.from - 20) < 1e-8);
    assert.equal(viewportChanges, 2);
    assert.equal(target(), null);
    const beforePan = { time, price };
    pointer(surface, "pointermove", 140, 130);
    pointer(surface, "pointermove", 540, 330, 2);
    assert.ok(Math.abs(time.from - beforePan.time.from + 2) < 1e-8);
    assert.ok(Math.abs(price.from - beforePan.price.from - 2) < 1e-8);
    // A third contact cannot change the active transform or create a tap.
    const final = { time, price };
    pointer(canvas, "pointerdown", 300, 100, 3);
    pointer(surface, "pointermove", 310, 120, 3);
    assert.deepEqual({ time, price }, final);
    pointer(surface, "pointerup", 540, 330, 2);
    assert.equal(pinchLocked, true);
    assert.ok(pointer(surface, "pointermove", 180, 160).defaultPrevented);
    assert.deepEqual({ time, price }, final);
    pointer(surface, "pointerup", 180, 160);
    assert.equal(pinchLocked, true);
    pointer(surface, "pointerup", 310, 120, 3);
    assert.equal(pinchLocked, false);
    assert.equal(captures.size, 0);
    assert.equal(target(), null);
    const menu = new dom.window.MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    act(() => canvas.dispatchEvent(menu));
    assert.ok(menu.defaultPrevented);
    assert.equal(pans, 2);

    // Begin a pinch from inspection without briefly enabling native panning.
    tap(canvas, 100, 100);
    pointer(target(), "pointerdown", 100, 100);
    pointer(target(), "pointerdown", 200, 100, 2);
    assert.deepEqual(transitions.slice(-2), [
      "gesture:true",
      "inspection:false",
    ]);
    assert.equal(target(), null);
    assert.equal(pinchLocked, true);
    pointer(surface, "pointercancel", 200, 100, 2);
    assert.equal(pinchLocked, true);
    act(() => dom.window.dispatchEvent(new dom.window.Event("blur")));
    assert.equal(pinchLocked, false);
    assert.equal(captures.size, 0);

    tap(canvas, 100, 100);
    pointer(target(), "pointerdown", 100, 100);
    pointer(surface, "pointercancel", 100, 100, 2);
    assert.equal(locked, true);
    pointer(surface, "pointercancel", 100, 100);
    assert.equal(locked, false);
    assert.equal(captures.size, 0);
    tap(canvas, 100, 100);
    render(true);
    assert.equal(locked, false, "Drawing/order gestures cancel inspection");
    tap(canvas, 100, 100);
    assert.equal(
      target(),
      null,
      "Tap inspection is disabled while drawing or editing orders",
    );
    pointer(canvas, "pointerdown", 100, 100);
    pointer(canvas, "pointerdown", 200, 100, 2);
    assert.equal(pinchLocked, false);
    pointer(canvas, "pointerup", 200, 100, 2);
    pointer(canvas, "pointerup", 100, 100);
    render();
    tap(canvas, 100, 100);
    act(() =>
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape" }),
      ),
    );
    assert.equal(locked, false);
    tap(canvas, 100, 100);
    act(() => root.unmount());
    assert.equal(locked, false, "Unmount cannot leave chart navigation locked");
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
