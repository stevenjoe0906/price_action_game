import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import ChartDrawings from "../components/ChartDrawings";

async function setup(stored?: string) {
  const dom = new JSDOM('<div id="app"></div>', { url: "https://game.test" });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  if (stored) localStorage.setItem("pa-drawing-toolbar", stored);
  let captured: number | null = null;
  Object.defineProperties(dom.window.Element.prototype, {
    setPointerCapture: {
      value: (id: number) => {
        captured = id;
      },
    },
    hasPointerCapture: { value: (id: number) => id === captured },
    releasePointerCapture: {
      value: () => {
        captured = null;
      },
    },
  });
  Object.defineProperties(dom.window.HTMLElement.prototype, {
    offsetWidth: {
      get() {
        return this.classList.contains("drawing-toolbar") ? 250 : 0;
      },
    },
    offsetHeight: {
      get() {
        return this.classList.contains("drawing-toolbar") ? 42 : 0;
      },
    },
  });
  const { createRoot } = await import("react-dom/client");
  const host = dom.window.document.getElementById("app")!;
  const root = createRoot(host);
  let width = 600,
    height = 400,
    locked = false;
  const chart = {
    paneSize: () => ({ width, height }),
    applyOptions() {},
    timeScale: () => ({
      coordinateToLogical: (x: number) => x / 10,
      logicalToCoordinate: (x: number) => x * 10,
    }),
  } as unknown as IChartApi;
  const series = {
    coordinateToPrice: (y: number) => 100 - y / 10,
    priceToCoordinate: (p: number) => (100 - p) * 10,
  } as unknown as ISeriesApi<"Candlestick">;
  const lock = (value: boolean) => {
    locked = value;
  };
  const render = (w = width, h = height) => {
    width = w;
    height = h;
    act(() =>
      root.render(
        createElement(ChartDrawings, {
          chart,
          series,
          textScale: 1,
          candles: Array.from({ length: 60 }, () => ({
            open: 80,
            high: 90,
            low: 60,
            close: 70,
          })),
          onInteract() {},
          onNavigationLock: lock,
        }),
      ),
    );
  };
  const button = (label: string) => {
    const result = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.getAttribute("aria-label") === label || b.textContent === label,
    );
    assert.ok(result, label);
    return result;
  };
  const click = (label: string) => act(() => button(label).click());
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
      clientX: x,
      clientY: y,
      button: 0,
    });
    Object.defineProperty(event, "pointerId", { value: id });
    act(() => target.dispatchEvent(event));
  };
  const typeText = (text: string) =>
    act(() => {
      const input = host.querySelector<HTMLTextAreaElement>("textarea")!;
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(input, text);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  const key = (target: Element, value: string) =>
    act(() =>
      target.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: value,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
  const close = () => {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  };
  render();
  return {
    dom,
    host,
    render,
    click,
    button,
    pointer,
    typeText,
    setMode,
    key,
    close,
    locked: () => locked,
    svg: host.querySelector(".drawing-overlay")!,
    toolbar: host.querySelector<HTMLElement>(".drawing-toolbar")!,
  };
}

test("text annotations place, edit safely, move, recolor, cancel, and undo as chart objects", async () => {
  const ui = await setup();
  try {
    ui.click("Text");
    ui.pointer(ui.svg, "pointerdown", 100, 100);
    assert.equal(ui.host.querySelectorAll(".drawing-shape").length, 0);
    assert.ok(ui.button("Save text").disabled);
    assert.ok(ui.locked());
    ui.typeText("Breakout\n<script>alert(1)</script>");
    assert.equal(ui.button("Save text").disabled, false);
    ui.click("Save text");
    const text = () => ui.host.querySelector('[data-kind="text"]')!;
    assert.equal(text().querySelectorAll("tspan").length, 2);
    assert.equal(text().querySelector("text")!.getAttribute("font-size"), "24");
    assert.equal(
      text().querySelector("text")!.getAttribute("fill"),
      "var(--drawing-black)",
    );
    assert.equal(text().querySelector("rect")!.getAttribute("fill"), "#f4b8ce");
    assert.equal(
      text().querySelector("rect")!.getAttribute("fill-opacity"),
      null,
    );
    assert.equal(text().querySelector("script"), null);
    assert.equal(text().querySelector("tspan")!.textContent, "Breakout");
    ui.click("Edit text");
    ui.typeText("Changed");
    ui.click("Cancel text");
    assert.equal(text().querySelector("tspan")!.textContent, "Breakout");
    ui.click("Edit text");
    ui.typeText("Pullback");
    ui.click("Save text");
    ui.click("Undo drawing");
    assert.equal(text().querySelector("tspan")!.textContent, "Breakout");
    ui.click("Redo drawing");
    assert.equal(text().querySelector("tspan")!.textContent, "Pullback");
    ui.pointer(text(), "pointerdown", 120, 110);
    ui.pointer(ui.svg, "pointermove", 170, 140);
    ui.pointer(ui.svg, "pointerup", 170, 140);
    assert.equal(
      text().querySelector("g")!.getAttribute("transform"),
      "translate(150, 130)",
    );
    ui.click("red drawing color");
    assert.ok(text().getAttribute("style")!.includes("--drawing-red"));
    ui.click("Text");
    ui.pointer(ui.svg, "pointerdown", 200, 200);
    ui.key(ui.host.querySelector("textarea")!, "Escape");
    assert.equal(ui.host.querySelectorAll('[data-kind="text"]').length, 1);
    assert.equal(ui.host.querySelector("textarea"), null);
    assert.equal(ui.locked(), false);
  } finally {
    ui.close();
  }
});

test("arrow markers have a single OHLC-snapped anchor and support move/hide/delete/undo", async () => {
  const ui = await setup();
  try {
    ui.setMode("strong");
    ui.click("Arrow Up");
    ui.pointer(ui.svg, "pointerdown", 102, 302);
    const up = () => ui.host.querySelector('[data-kind="arrow-up"]')!;
    assert.equal(
      up().querySelector("path")!.getAttribute("transform"),
      "translate(100, 300) scale(1, 1)",
    );
    assert.equal(up().querySelectorAll(".drawing-handle").length, 1);
    assert.equal(
      up().querySelector("path")!.getAttribute("fill"),
      "var(--drawing-green)",
    );
    ui.click("blue drawing color");
    assert.equal(
      up().querySelector("path")!.getAttribute("fill"),
      "var(--drawing-blue)",
    );
    ui.setMode("off");
    ui.pointer(up().querySelector("path")!, "pointerdown", 100, 310);
    ui.pointer(ui.svg, "pointermove", 150, 330);
    ui.pointer(ui.svg, "pointerup", 150, 330);
    assert.equal(
      up().querySelector("path")!.getAttribute("transform"),
      "translate(150, 320) scale(1, 1)",
    );
    ui.click("Arrow Down");
    ui.pointer(ui.svg, "pointerdown", 200, 100);
    assert.equal(
      ui.host
        .querySelector('[data-kind="arrow-down"] path')!
        .getAttribute("fill"),
      "var(--drawing-red)",
    );
    assert.equal(
      up().querySelector("path")!.getAttribute("fill"),
      "var(--drawing-blue)",
    );
    assert.equal(
      ui.host
        .querySelector('[data-kind="arrow-down"] path')!
        .getAttribute("transform"),
      "translate(200, 100) scale(1, -1)",
    );
    ui.click("Hide drawings");
    assert.equal(ui.host.querySelectorAll(".drawing-shape").length, 0);
    ui.click("Show drawings");
    assert.equal(ui.host.querySelectorAll(".drawing-shape").length, 2);
    ui.pointer(up(), "pointerdown", 150, 320);
    ui.pointer(ui.svg, "pointerup", 150, 320);
    ui.click("Delete selected drawing");
    assert.equal(ui.host.querySelectorAll('[data-kind="arrow-up"]').length, 0);
    ui.click("Undo drawing");
    assert.equal(ui.host.querySelectorAll('[data-kind="arrow-up"]').length, 1);
  } finally {
    ui.close();
  }
});

test("floating toolbar clamps, remembers moves, handles cancellation and keyboard positioning", async () => {
  const ui = await setup();
  try {
    const handle = ui.button("Move drawing toolbar");
    ui.pointer(handle, "pointerdown", 10, 50);
    ui.pointer(handle, "pointermove", 1000, 1000);
    ui.pointer(handle, "pointerup", 1000, 1000);
    assert.equal(ui.toolbar.style.left, "350px");
    assert.equal(ui.toolbar.style.top, "358px");
    assert.deepEqual(JSON.parse(localStorage.getItem("pa-drawing-toolbar")!), {
      x: 350,
      y: 358,
    });
    ui.render(300, 200);
    assert.equal(ui.toolbar.style.left, "50px");
    assert.equal(ui.toolbar.style.top, "158px");
    ui.pointer(handle, "pointerdown", 100, 100);
    ui.pointer(handle, "pointermove", 60, 60);
    ui.pointer(handle, "pointercancel", 60, 60);
    assert.equal(ui.toolbar.style.left, "50px");
    assert.equal(ui.toolbar.style.top, "158px");
    ui.key(handle, "Home");
    assert.equal(ui.toolbar.style.left, "8px");
    assert.equal(ui.toolbar.style.top, "48px");
    ui.key(handle, "ArrowRight");
    assert.equal(ui.toolbar.style.left, "13px");
    ui.click("Arrow Up");
    ui.pointer(ui.svg, "pointerdown", 100, 100);
    ui.pointer(handle, "pointerdown", 10, 50);
    ui.pointer(handle, "pointermove", 30, 70);
    ui.key(handle, "Escape");
    assert.equal(ui.toolbar.style.left, "13px");
    assert.equal(
      ui.host.querySelectorAll(".drawing-shape").length,
      1,
      "Moving the toolbar does not create annotations",
    );
  } finally {
    ui.close();
  }
});

test("toolbar position restores from browser preferences and clamps on a smaller chart", async () => {
  const ui = await setup(JSON.stringify({ x: 120, y: 90 }));
  try {
    assert.equal(ui.toolbar.style.left, "120px");
    assert.equal(ui.toolbar.style.top, "90px");
    ui.render(300, 100);
    assert.equal(ui.toolbar.style.left, "50px");
    assert.equal(ui.toolbar.style.top, "58px");
  } finally {
    ui.close();
  }
});

test("ray and both rectangle tools finish only on a second click; filled rectangle remains borderless and editable", async () => {
  const ui = await setup();
  try {
    for (const [tool, kind] of [
      ["Ray", "ray"],
      ["Rectangle", "rectangle"],
      ["Filled rectangle", "highlight-rectangle"],
    ]) {
      ui.click(tool);
      ui.pointer(ui.svg, "pointerdown", 100, 100);
      ui.pointer(ui.svg, "pointermove", 200, 150);
      ui.pointer(ui.svg, "pointerup", 200, 150);
      assert.ok(ui.svg.classList.contains("is-placing"));
      assert.equal(ui.host.querySelectorAll(".drawing-handle").length, 0);
      ui.pointer(ui.svg, "pointermove", 250, 200);
      ui.pointer(ui.svg, "pointerdown", 250, 200);
      ui.pointer(ui.svg, "pointerup", 250, 200);
      assert.equal(ui.svg.classList.contains("is-placing"), false);
      assert.equal(ui.host.querySelectorAll(".drawing-handle").length, 2);
      assert.ok(ui.host.querySelector(`[data-kind="${kind}"]`));
    }
    const outline = ui.host.querySelector('[data-kind="rectangle"] rect')!;
    assert.notEqual(outline.getAttribute("stroke"), "none");
    const highlight = () =>
      ui.host.querySelector('[data-kind="highlight-rectangle"]')!;
    const rectangle = () => highlight().querySelector("rect")!;
    assert.equal(rectangle().getAttribute("stroke"), "none");
    assert.equal(rectangle().getAttribute("fill"), "var(--drawing-amber)");
    assert.equal(rectangle().getAttribute("fill-opacity"), "0.18");
    assert.equal(rectangle().getAttribute("width"), "150");
    assert.equal(rectangle().getAttribute("height"), "100");
    // Select and resize the highlight without turning its outline back on.
    ui.click("green drawing color");
    assert.equal(rectangle().getAttribute("fill"), "var(--drawing-green)");
    ui.pointer(
      highlight().querySelector('[data-handle="to"]')!,
      "pointerdown",
      250,
      200,
    );
    ui.pointer(ui.svg, "pointermove", 300, 240);
    ui.pointer(ui.svg, "pointerup", 300, 240);
    assert.equal(rectangle().getAttribute("width"), "200");
    assert.equal(rectangle().getAttribute("height"), "140");
    assert.equal(rectangle().getAttribute("stroke"), "none");
    ui.click("Undo drawing");
    assert.equal(rectangle().getAttribute("width"), "150");
    ui.click("Redo drawing");
    assert.equal(rectangle().getAttribute("width"), "200");
    ui.click("Hide drawings");
    assert.equal(highlight(), null);
    ui.click("Show drawings");
    assert.equal(rectangle().getAttribute("stroke"), "none");
  } finally {
    ui.close();
  }
});
