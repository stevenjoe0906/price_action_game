import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

test("chart button hover and keyboard focus use dark fills, white text and unchanged borders in either theme", () => {
  // JSDOM has no real pointer hover; substitute state markers in the actual
  // stylesheet so its computed cascade still verifies the hover/focus rules.
  const css = readFileSync("app/globals.css", "utf8")
    .replaceAll(":hover", "[data-hover]")
    .replaceAll(":focus-visible", "[data-focus]");
  const controls = [
    ["chart-order-confirm long", "rgb(17, 102, 79)"],
    ["chart-order-confirm short", "rgb(167, 55, 68)"],
    ["chart-add-protection chart-draft-protection tp", "rgb(17, 102, 79)"],
    ["chart-add-protection chart-draft-protection sl", "rgb(167, 55, 68)"],
    ["chart-add-protection tp", "rgb(17, 102, 79)"],
    ["chart-line-cancel", "rgb(64, 83, 91)"],
    ["chart-control-label chart-control-drag", "rgb(64, 83, 91)"],
  ] as const;
  const dom = new JSDOM(`<style>${css}</style><div class="chart-line-controls">
    ${controls.map(([classes]) => `<button class="${classes}">Action</button>`).join("")}
    <button class="chart-order-confirm short" disabled>Disabled</button>
  </div>`);
  try {
    const doc = dom.window.document;
    const buttons = [...doc.querySelectorAll("button")];
    const metrics = (style: CSSStyleDeclaration) => [
      style.height,
      style.minHeight,
      style.minWidth,
      style.width,
      style.borderTopWidth,
      style.borderRightWidth,
      style.borderBottomWidth,
      style.borderLeftWidth,
      style.fontWeight,
    ];
    const luminance = (rgb: string) => {
      const channels = rgb
        .match(/\d+/g)!
        .slice(0, 3)
        .map((value) => {
          const channel = +value / 255;
          return channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    for (const theme of ["dark", "light"]) {
      doc.documentElement.dataset.theme = theme;
      for (const [i, [, fill]] of controls.entries()) {
        const button = buttons[i];
        const styleBefore = dom.window.getComputedStyle(button);
        if (button.classList.contains("chart-order-confirm"))
          assert.equal(styleBefore.minWidth, "64px");
        if (button.classList.contains("chart-add-protection"))
          assert.equal(styleBefore.minWidth, "44px");
        assert.equal(styleBefore.height, "24px");
        const resting = metrics(styleBefore);
        for (const state of ["data-hover", "data-focus"]) {
          button.setAttribute(state, "");
          const style = dom.window.getComputedStyle(button);
          assert.equal(style.backgroundColor, fill);
          assert.equal(style.color, "rgb(255, 255, 255)");
          assert.equal(style.outline, "none");
          assert.equal(style.filter, "none");
          assert.deepEqual(
            metrics(style),
            resting,
            "button size, borders and weight must not change",
          );
          assert.ok(
            1.05 / (luminance(fill) + 0.05) >= 4.5,
            "white text meets contrast",
          );
          button.removeAttribute(state);
        }
      }
      const disabled = buttons.at(-1)!;
      const resting = dom.window.getComputedStyle(disabled).color;
      disabled.setAttribute("data-hover", "");
      assert.equal(dom.window.getComputedStyle(disabled).color, resting);
      disabled.removeAttribute("data-hover");
    }
  } finally {
    dom.window.close();
  }
});

test("R multiple and its hidden placeholder retain identical fixed width as the value changes", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const dom = new JSDOM(`<style>${css}</style><div class="chart-line-controls">
    <span class="chart-control-ratio">1R</span>
    <span class="chart-control-ratio-placeholder" aria-hidden="true"></span>
  </div>`);
  try {
    const ratio = dom.window.document.querySelector(".chart-control-ratio")!;
    const placeholder = dom.window.document.querySelector(
      ".chart-control-ratio-placeholder",
    )!;
    for (const value of ["1R", "0.5R", "12.34R", "123456789R"]) {
      ratio.textContent = value;
      const style = dom.window.getComputedStyle(ratio);
      assert.equal(style.width, "76px");
      assert.equal(style.flexBasis, "76px");
      assert.equal(style.flexShrink, "0");
      assert.equal(style.textAlign, "center");
      assert.equal(style.textOverflow, "ellipsis");
    }
    const empty = dom.window.getComputedStyle(placeholder);
    assert.equal(empty.width, "76px");
    assert.equal(empty.flexBasis, "76px");
    assert.equal(empty.flexShrink, "0");
    assert.equal(empty.visibility, "hidden");
  } finally {
    dom.window.close();
  }
});

test("modal action buttons have aligned tops and matching dimensions in confirmation and journal", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const dom = new JSDOM(`<style>${css}</style><div class="modal">
    <div class="restart-actions"><button class="secondary-button">Cancel</button><button class="primary-button">Start game</button></div>
    <div class="summary-export"><button class="primary-button">Export journal (ZIP)</button><button class="secondary-button">Share card</button><button class="secondary-button">Export CSVs</button></div>
  </div>`);
  try {
    for (const row of dom.window.document.querySelectorAll(
      ".restart-actions, .summary-export",
    )) {
      assert.equal(dom.window.getComputedStyle(row).alignItems, "stretch");
      for (const button of row.querySelectorAll("button")) {
        const style = dom.window.getComputedStyle(button);
        assert.equal(style.marginTop, "0px");
        assert.equal(style.marginBottom, "0px");
        assert.equal(style.minHeight, "44px");
        assert.equal(style.fontSize, "15px");
        assert.equal(style.lineHeight, "1.25");
        assert.equal(style.paddingTop, "10px");
        assert.equal(style.paddingBottom, "10px");
      }
    }
  } finally {
    dom.window.close();
  }
});
