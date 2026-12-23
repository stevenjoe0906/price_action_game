import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import type { IChartApi } from "lightweight-charts";
import { captureChartPanel } from "../lib/chart-screenshot";

test("exit screenshot uses the native chart and composites visible annotations, labels and toolbar without replay controls", async () => {
  const dom = new JSDOM(
    `<section id="panel"><header>Hidden market</header><div class="chart-surface"><div id="native"></div><svg class="drawing-overlay" width="300" height="160"><path d="M10 10L50 50" stroke="blue"/><rect x="10" y="10" width="40" height="40" fill="#e8ad70" fill-opacity="0.18" stroke="none"/><text x="12" y="40">Measured move</text></svg><svg class="execution-markers" width="300" height="160"><g class="fill-marker"><circle cx="30" cy="80" r="11" fill="green"/><text>B</text><text>99.1234</text></g><g class="fill-marker"><circle cx="130" cy="20" r="11" fill="red"/><text>S</text><text>102.5678</text></g></svg><button>Weak</button></div><div class="replay-toolbar">Next</div></section>`,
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
  for (const el of [panel, ...panel.querySelectorAll("*")]) {
    (el as HTMLElement).style.opacity = "1";
    el.getBoundingClientRect = () =>
      el === panel
        ? rect(0, 0, 320, 220)
        : el === native
          ? rect(0, 20, 320, 160)
          : el.matches("header")
            ? rect(0, 0, 320, 20)
            : el.matches(".replay-toolbar")
              ? rect(0, 180, 320, 40)
              : rect(0, 20, 300, 160);
  }
  Object.defineProperty(dom.window.Range.prototype, "getBoundingClientRect", {
    value: () => rect(1, 1, 80, 10),
  });
  const nativeCanvas = { width: 640 };
  let dimensions: number[] = [];
  Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "getContext", {
    value: function (this: HTMLCanvasElement) {
      dimensions = [this.width, this.height];
      return {
        scale() {},
        save() {},
        restore() {},
        fillRect() {},
        beginPath() {},
        rect() {},
        clip() {},
        globalAlpha: 1,
        drawImage(image: unknown) {
          drawn.push(image === nativeCanvas ? "native" : "svg");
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
    const chart = {
      takeScreenshot: (top: boolean, crosshair: boolean) => {
        assert.equal(top, true);
        assert.equal(crosshair, false);
        return nativeCanvas;
      },
    } as unknown as IChartApi;
    const result = await captureChartPanel(chart, native, panel);
    assert.equal(result, blob);
    assert.deepEqual(dimensions, [640, 360]);
    assert.ok(drawn.includes("native"));
    assert.ok(drawn.includes("svg"));
    assert.ok(drawn.includes("Hidden market"));
    assert.ok(drawn.includes("Weak"));
    assert.ok(!drawn.includes("Next"));
    const markup = await pictures[0].text();
    assert.match(markup, /Measured move/);
    assert.match(markup, /M10 10L50 50/);
    assert.match(markup, /fill-opacity="0.18" stroke="none"/);
    const executions = await pictures[1].text();
    assert.match(executions, />B<\/text>/);
    assert.match(executions, />S<\/text>/);
    assert.match(executions, /99\.1234/);
    assert.match(executions, /102\.5678/);
  } finally {
    URL.createObjectURL = urlCreate;
    URL.revokeObjectURL = urlRevoke;
    for (const [k, d] of old)
      d
        ? Object.defineProperty(globalThis, k, d)
        : Reflect.deleteProperty(globalThis, k);
    dom.window.close();
  }
});
