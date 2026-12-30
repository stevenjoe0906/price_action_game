import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import ChartDrawings from "../components/ChartDrawings";
import type { DrawingHistory } from "../lib/drawings";

async function setup(stored?: string, initialHistory?: DrawingHistory) {
  let committed: DrawingHistory | undefined;
  const onHistoryChange = (history: DrawingHistory) => {
    committed = history;
  };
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
          initialHistory,
          onHistoryChange,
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
    pointerType = "mouse",
    timeStamp?: number,
  ) => {
    const event = new dom.window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
    });
    Object.defineProperties(event, {
      pointerId: { value: id },
      pointerType: { value: pointerType },
      ...(timeStamp === undefined ? {} : { timeStamp: { value: timeStamp } }),
    });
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
    committed: () => committed,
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

test("double-click and double-tap edit existing text through the captured pointer sequence", async () => {
  const ui = await setup();
  try {
    ui.click("Text");
    ui.pointer(ui.svg, "pointerdown", 100, 100);
    ui.typeText("Breakout");
    ui.click("Save text");
    const text = () => ui.host.querySelector('[data-kind="text"]')!;
    const editor = () => ui.host.querySelector<HTMLTextAreaElement>("textarea");
    const anchor = () => text().querySelector("g")!.getAttribute("transform");
    const tap = (time: number, pointerType = "mouse", x = 130, y = 110) => {
      ui.pointer(
        text().querySelector("rect")!,
        "pointerdown",
        x,
        y,
        1,
        pointerType,
        time,
      );
      // In a browser the SVG has capture, so the up target is the overlay and
      // a native dblclick on the annotation is not guaranteed to occur.
      ui.pointer(ui.svg, "pointerup", x, y, 1, pointerType, time + 20);
    };
    tap(100);
    assert.equal(editor(), null, "single click selects, but does not edit");
    tap(300);
    assert.equal(editor()?.value, "Breakout");
    ui.typeText("Reversal\nSecond entry");
    ui.click("Save text");
    assert.equal(text().querySelector("tspan")!.textContent, "Reversal");
    assert.equal(anchor(), "translate(100, 100)");
    assert.equal(ui.host.querySelectorAll('[data-kind="text"]').length, 1);
    assert.equal(ui.locked(), false);

    tap(1000, "touch");
    assert.equal(editor(), null);
    tap(1200, "touch", 135, 113);
    assert.equal(editor()?.value, "Reversal\nSecond entry");
    ui.typeText("Canceled");
    ui.click("Cancel text");
    assert.equal(text().querySelector("tspan")!.textContent, "Reversal");
    tap(2000);
    tap(3000);
    assert.equal(
      editor(),
      null,
      "slow consecutive clicks do not open the editor",
    );
    ui.pointer(text(), "pointerdown", 130, 110, 1, "mouse", 3100);
    ui.pointer(ui.svg, "pointermove", 150, 140, 1, "mouse", 3150);
    ui.pointer(ui.svg, "pointerup", 150, 140, 1, "mouse", 3200);
    assert.equal(
      editor(),
      null,
      "a drag must not be interpreted as a double-click",
    );
    assert.equal(anchor(), "translate(120, 130)");
    tap(3300, "mouse", 150, 140);
    assert.equal(editor(), null, "a preceding drag must not count as a click");
    tap(3500, "mouse", 150, 140);
    assert.equal(editor()?.value, "Reversal\nSecond entry");
    ui.click("Save text");
    ui.click("Undo drawing");
    assert.equal(
      anchor(),
      "translate(100, 100)",
      "unchanged save adds no history entry",
    );
    assert.equal(text().querySelector("tspan")!.textContent, "Reversal");
  } finally {
    ui.close();
  }
});

test("drawing tools have independent defaults and remember only their own explicitly chosen colors", async () => {
  const ui = await setup();
  try {
    const palette = (color: string) => ui.button(`${color} drawing color`);
    const active = (color: string) =>
      assert.equal(palette(color).getAttribute("aria-pressed"), "true");
    const drawnColor = (shape: Element, color: string) =>
      assert.ok(shape.getAttribute("style")?.includes(`--drawing-${color}`));
    const clickAnchor = (x: number, y: number, touch = false) => {
      ui.pointer(ui.svg, "pointerdown", x, y, 1, touch ? "touch" : "mouse");
      ui.pointer(ui.svg, "pointerup", x, y, 1, touch ? "touch" : "mouse");
    };
    const selected = (kind: string) => {
      const shape = ui.host.querySelector(
        `.drawing-shape.selected[data-kind="${kind}"]`,
      );
      assert.ok(shape, kind);
      return shape;
    };
    const place = (name: string, kind: string, color: string, anchors = 2) => {
      ui.click(name);
      active(color);
      clickAnchor(100, 100);
      if (kind === "text") {
        ui.typeText("Chart note");
        ui.click("Save text");
      } else {
        if (anchors > 1) clickAnchor(220, 180);
        if (anchors > 2) clickAnchor(170, 140);
      }
      const shape = selected(kind);
      drawnColor(shape, color);
      return shape;
    };

    const blueTrendline = place("Trendline", "trend", "blue");
    const blackText = place("Text", "text", "black", 1);
    place("Trendline", "trend", "blue");
    for (const [name, kind, color, anchors] of [
      ["Ray", "ray", "blue", 2],
      ["Rectangle", "rectangle", "blue", 2],
      ["Filled rectangle", "highlight-rectangle", "amber", 2],
      ["Horizontal line", "horizontal", "blue", 1],
      ["Vertical line", "vertical", "blue", 1],
      ["Fibonacci retracement", "fib", "blue", 2],
      ["Trend-Based Fib Extension", "fib-extension", "blue", 3],
      ["Gann Box", "gann-box", "blue", 2],
      ["Price range / percentage ruler", "measure", "blue", 2],
      ["Arrow Up", "arrow-up", "green", 1],
      ["Arrow Down", "arrow-down", "red", 1],
    ] as const)
      place(name, kind, color, anchors);

    ui.click("Trendline");
    ui.click("red drawing color");
    clickAnchor(100, 120);
    clickAnchor(230, 200);
    drawnColor(selected("trend"), "red");
    ui.click("Ray");
    active("blue");
    clickAnchor(100, 160);
    ui.click("green drawing color");
    drawnColor(selected("ray"), "green"); // update the in-progress draft
    clickAnchor(240, 200);
    drawnColor(selected("ray"), "green");
    place("Trendline", "trend", "red");
    place("Ray", "ray", "green");
    place("Rectangle", "rectangle", "blue");

    // Selecting an older blue line shows its color but does not change the
    // last explicit preference for new trendlines.
    ui.pointer(blueTrendline, "pointerdown", 160, 140);
    ui.pointer(ui.svg, "pointerup", 160, 140);
    active("blue");
    place("Trendline", "trend", "red");
    ui.pointer(blueTrendline, "pointerdown", 160, 140);
    ui.pointer(ui.svg, "pointerup", 160, 140);
    ui.click("amber drawing color");
    drawnColor(blueTrendline, "amber");
    place("Trendline", "trend", "amber");
    place("Ray", "ray", "green");

    // A canceled color edit must not change either the drawing or its tool.
    ui.pointer(blackText, "pointerdown", 130, 110);
    ui.pointer(ui.svg, "pointerup", 130, 110);
    ui.click("Edit text");
    ui.click("green drawing color");
    ui.click("Cancel text");
    drawnColor(blackText, "black");
    ui.click("Text");
    active("black");
    clickAnchor(300, 150);
    ui.typeText("Custom note");
    ui.click("accent drawing color");
    ui.click("Save text");
    drawnColor(selected("text"), "accent");
    ui.pointer(blackText, "pointerdown", 130, 110, 1, "mouse", 3000);
    ui.pointer(ui.svg, "pointerup", 130, 110, 1, "mouse", 3020);
    ui.click("Edit text");
    ui.typeText("Changed wording");
    ui.click("Save text");
    drawnColor(blackText, "black");
    place("Text", "text", "accent", 1);
    place("Horizontal line", "horizontal", "blue", 1);

    ui.click("Arrow Up");
    active("green");
    ui.click("amber drawing color");
    clickAnchor(250, 200, true);
    drawnColor(selected("arrow-up"), "amber");
    place("Arrow Down", "arrow-down", "red", 1);
    place("Arrow Up", "arrow-up", "amber", 1);
    place("Filled rectangle", "highlight-rectangle", "amber");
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

test("Gann Box previews five bounded quarter levels, resizes all corners, moves and supports drawing history", async () => {
  const ui = await setup();
  const box = () => ui.host.querySelector('[data-kind="gann-box"]')!;
  const handle = (name: string) =>
    box().querySelector(`[data-handle="${name}"]`)!;
  const levels = () => [...box().querySelectorAll("[data-level]")];
  const coordinates = () =>
    levels().map((level) => {
      const line = level.querySelector("line")!;
      return ["x1", "x2", "y1", "y2"].map(
        (attribute) => +line.getAttribute(attribute)!,
      );
    });
  const checkLevels = (
    left: number,
    right: number,
    first: number,
    last: number,
  ) => {
    assert.deepEqual(
      levels().map((l) => Number(l.getAttribute("data-level"))),
      [0, 0.25, 0.5, 0.75, 1],
    );
    for (const [i, [x1, x2, y1, y2]] of coordinates().entries()) {
      assert.equal(x1, left);
      assert.equal(x2, right);
      const expected = first + ((last - first) * i) / 4;
      assert.ok(Math.abs(y1 - expected) < 1e-8, `${y1} != ${expected}`);
      assert.equal(y1, y2);
    }
  };
  const drag = (
    target: Element,
    x: number,
    y: number,
    nx: number,
    ny: number,
  ) => {
    ui.pointer(target, "pointerdown", x, y);
    ui.pointer(ui.svg, "pointermove", nx, ny);
    ui.pointer(ui.svg, "pointerup", nx, ny);
  };
  try {
    ui.click("Gann Box");
    assert.ok(ui.locked());
    ui.pointer(ui.svg, "pointerdown", 100, 100);
    ui.pointer(ui.svg, "pointermove", 300, 300);
    checkLevels(100, 300, 100, 300);
    ui.pointer(ui.svg, "pointerup", 300, 300);
    assert.ok(ui.svg.classList.contains("is-placing"));
    assert.equal(box().querySelectorAll(".drawing-handle").length, 0);
    ui.pointer(ui.svg, "pointerdown", 300, 300);
    ui.pointer(ui.svg, "pointerup", 300, 300);
    assert.equal(ui.svg.classList.contains("is-placing"), false);
    assert.equal(box().querySelectorAll(".drawing-handle").length, 4);
    assert.deepEqual(
      levels().map((l) => l.querySelector("text")!.textContent),
      ["0%", "25%", "50%", "75%", "100%"],
    );
    assert.equal(
      box().querySelector("rect"),
      null,
      "no shaded fill or extra box borders",
    );

    drag(handle("from-x-to-y"), 100, 300, 80, 320);
    checkLevels(80, 300, 100, 320);
    drag(handle("to-x-from-y"), 300, 100, 340, 80);
    checkLevels(80, 340, 80, 320);
    drag(handle("from"), 80, 80, 60, 60);
    checkLevels(60, 340, 60, 320);
    drag(handle("to"), 340, 320, 360, 340);
    checkLevels(60, 360, 60, 340);

    // Every level stays attached to the two logical/time anchors when moved.
    drag(
      levels()[2].querySelector('line[stroke="transparent"]')!,
      200,
      200,
      220,
      220,
    );
    checkLevels(80, 380, 80, 360);
    ui.click("Undo drawing");
    checkLevels(60, 360, 60, 340);
    ui.click("Redo drawing");
    checkLevels(80, 380, 80, 360);
    ui.pointer(
      levels()[2].querySelector('line[stroke="transparent"]')!,
      "pointerdown",
      200,
      220,
    );
    ui.pointer(ui.svg, "pointerup", 200, 220);
    ui.click("red drawing color");
    assert.equal(
      levels()[2].querySelector("line")!.getAttribute("stroke"),
      "var(--drawing-red)",
    );
    ui.click("Delete selected drawing");
    assert.equal(box(), null);
    ui.click("Undo drawing");
    checkLevels(80, 380, 80, 360);
    ui.click("Hide drawings");
    assert.equal(box(), null);
    ui.click("Show drawings");
    checkLevels(80, 380, 80, 360);

    // A reverse time/price swing has the same bounded width; the first click remains 0%.
    ui.click("Clear drawings");
    ui.click("Gann Box");
    ui.pointer(ui.svg, "pointerdown", 400, 300);
    ui.pointer(ui.svg, "pointerup", 400, 300);
    ui.pointer(ui.svg, "pointerdown", 150, 100);
    ui.pointer(ui.svg, "pointerup", 150, 100);
    checkLevels(150, 400, 300, 100);
    ui.click("Gann Box");
    ui.pointer(ui.svg, "pointerdown", 300, 200);
    ui.pointer(ui.svg, "pointerup", 300, 200);
    ui.key(ui.dom.window.document.body, "Escape");
    assert.equal(ui.host.querySelectorAll('[data-kind="gann-box"]').length, 1);
    checkLevels(150, 400, 300, 100);
  } finally {
    ui.close();
  }
});

test("recovered drawings retain text, undo/redo history and unique IDs on new edits", async () => {
  const d = {
    id: "drawing-12",
    kind: "text" as const,
    color: "black" as const,
    text: "Recovered review",
    from: { logical: 10, price: 90 },
    to: { logical: 10, price: 90 },
  };
  const later = { ...d, id: "drawing-19", text: "Previous undo" };
  const initial = { past: [[]], present: [d], future: [[d, later]] };
  const ui = await setup(undefined, initial);
  try {
    assert.match(
      ui.host.querySelector(".drawing-overlay")!.textContent!,
      /Recovered review/,
    );
    assert.deepEqual(ui.committed(), initial);
    ui.click("Redo drawing");
    assert.deepEqual(ui.committed()!.present, [d, later]);
    ui.click("Undo drawing");
    assert.deepEqual(ui.committed()!.present, [d]);
    ui.click("Text");
    ui.pointer(ui.svg, "pointerdown", 200, 150);
    ui.typeText("New note");
    ui.click("Save text");
    assert.equal(ui.committed()!.present[1].id, "drawing-20");
    assert.equal(ui.committed()!.present[1].text, "New note");
    assert.equal(ui.committed()!.future.length, 0);
  } finally {
    ui.close();
  }
});
