import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const html = readFileSync(new URL("../public/ai.html", import.meta.url), "utf8");

function monitor(saved: string | null) {
  const dom = new JSDOM(html, {
    url: "https://game.test/ai.html",
    runScripts: "dangerously",
    beforeParse(window) {
      if (saved !== null) window.localStorage.setItem("pa-settings", saved);
      window.fetch = async () => Response.json([]);
    },
  });
  const window = dom.window;
  const root = window.document.documentElement;
  const color = (name: string) => window.getComputedStyle(root).getPropertyValue(name).trim();
  return { dom, window, root, color };
}

test("AI monitor uses the saved light theme and a readable light chart palette", () => {
  const { dom, window, root, color } = monitor(JSON.stringify({theme: "light"}));
  try {
    assert.equal(root.dataset.theme, "light");
    assert.equal(window.getComputedStyle(root).colorScheme, "light");
    assert.equal(color("--panel"), "#fff");
    assert.equal(color("--chart"), "#fff");
    assert.equal(color("--grid"), "#e5ecef");
    assert.equal(color("--chart-text"), "#536774");
    assert.equal(color("--ema"), "#a86d18");
    assert.equal(color("--green"), "#168368");
    assert.equal(color("--red"), "#c74752");

    // Exercise the chart's actual drawing code with a recording canvas context.
    const strokes: string[] = [], fills: string[] = [];
    const ctx = {
      strokeStyle: "", fillStyle: "", font: "",
      scale() {}, beginPath() {}, moveTo() {}, lineTo() {},
      stroke() { strokes.push(this.strokeStyle); },
      fillText() { fills.push(this.fillStyle); },
      fillRect() { fills.push(this.fillStyle); },
    };
    const canvas = window.document.getElementById("chart") as HTMLCanvasElement;
    Object.defineProperty(canvas, "getContext", { value: () => ctx });
    window.eval('renderChart({candles:[{open:100, close:101, low:99, high:102, ema20:100},{open:101, close:100, low:99, high:102, ema20:100}]})');
    assert.ok(strokes.includes("#e5ecef"));
    assert.ok(strokes.includes("#a86d18"));
    assert.ok(fills.includes("#536774"));
    assert.ok(fills.includes("#168368"));
    assert.ok(fills.includes("#c74752"));

    window.localStorage.setItem("pa-settings", JSON.stringify({theme: "dark"}));
    window.dispatchEvent(new window.StorageEvent("storage", { key: "pa-settings" }));
    assert.equal(root.dataset.theme, "dark");
    assert.equal(window.getComputedStyle(root).colorScheme, "dark");
    assert.equal(color("--chart"), "#0d131e");
    assert.equal(color("--ema"), "#e9b957");

    // Returning to a cached monitor also refreshes the theme.
    window.localStorage.setItem("pa-settings", JSON.stringify({theme: "light"}));
    window.dispatchEvent(new window.Event("pageshow"));
    assert.equal(root.dataset.theme, "light");
    assert.equal(color("--chart"), "#fff");
  } finally { dom.window.close(); }
});

test("AI monitor defaults to dark for missing or corrupt preferences", () => {
  for (const saved of [null, "{broken", JSON.stringify({theme: "invalid"})]) {
    const { dom, root } = monitor(saved);
    try { assert.equal(root.dataset.theme, "dark"); }
    finally { dom.window.close(); }
  }
});
