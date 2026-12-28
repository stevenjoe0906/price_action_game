import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import TradingGame from "../components/TradingGame";
import { setTestProtection } from "./trading-ui-helper";
import { defaults, summarize, type Summary } from "../lib/storage";
import { createGame } from "../lib/engine";

test("Challenge settings synchronize both units, lock active rules, stop replay and separate/clear journal data", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const dom = new JSDOM('<div id="root"></div>', { url: "https://game.test" });
  const doc = dom.window.document;
  const old = new Map<string, PropertyDescriptor | undefined>();
  const interval = 300_000;
  const fakeFetch = async (input: string | URL | Request) => {
    if (String(input) === "/data/index.json")
      return new Response("", { status: 404 });
    const start = new URL(String(input)).searchParams.get("startTime");
    const first = start ? Number(start) : Date.UTC(2024, 0, 1);
    return Response.json(
      Array.from({ length: start ? 40 : 600 }, (_, i) => [
        first + i * interval,
        "100",
        "100.2",
        start && i === 2 ? "99" : "99.99",
        "100",
        "0",
        first + (i + 1) * interval - 1,
      ]),
    );
  };
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: doc,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    localStorage: dom.window.localStorage,
    fetch: fakeFetch,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  localStorage.setItem(
    "pa-settings",
    JSON.stringify({ ...defaults, startingBalance: 5000 }),
  );
  localStorage.setItem(
    "pa-summaries",
    JSON.stringify([
      { ...summarize(createGame(100, 1)), mode: undefined, id: "legacy" },
    ]),
  );
  const root = createRoot(doc.getElementById("root")!);
  const button = (label: string, scope: ParentNode = doc) => {
    const b = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === label,
    );
    assert.ok(b, label);
    return b;
  };
  const dialog = () => doc.querySelector<HTMLElement>('[role="dialog"]')!;
  const click = async (label: string, scope: ParentNode = doc) =>
    act(async () => button(label, scope).click());
  const openSettings = async () => {
    await act(async () =>
      doc.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click(),
    );
    assert.equal(doc.querySelectorAll(".settings-category[open]").length, 0);
    for (const category of ["trade", "mode"]) {
      await act(async () =>
        doc
          .querySelector<HTMLElement>(
            `.settings-category[data-category="${category}"] > summary`,
          )!
          .click(),
      );
    }
  };
  const closeDialog = async () =>
    act(async () =>
      dialog()
        .querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!
        .click(),
    );
  const input = (label: string) => doc.querySelector<HTMLInputElement>(label)!;
  const type = async (label: string, value: string) =>
    act(async () => {
      const field = input(label);
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(field, value);
      field.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  const field = (label: string, unit: string) =>
    `input[aria-label="${label} (${unit})"]`;
  const records = () =>
    JSON.parse(localStorage.getItem("pa-summaries") ?? "[]") as Summary[];
  const row = (label: string) =>
    [...doc.querySelectorAll(".game-status .detail")].find(
      (r) => r.firstElementChild?.textContent === label,
    )?.lastElementChild?.textContent;
  const bars = () =>
    Number.parseInt(doc.querySelector(".bar-count")!.textContent!);
  const tick = async () => act(async () => t.mock.timers.tick(1000));
  try {
    await act(async () => root.render(createElement(TradingGame)));
    await act(async () =>
      input('input[name="start-mode"][value="challenge"]').click(),
    );
    assert.equal(row("Balance"), "$5,000.00");
    await openSettings();
    assert.equal(input("#starting-balance").value, "5000");
    assert.equal(input(field("Max drawdown", "%")).value, "3");
    assert.equal(input(field("Max drawdown", "USDT")).value, "150");
    assert.equal(input(field("Target profit", "%")).value, "10");
    assert.equal(input(field("Target profit", "USDT")).value, "500");
    const modeSettings = dialog().querySelector(
      '[aria-labelledby="challenge-settings-title"]',
    )!;
    assert.equal(
      modeSettings.closest(".settings-category")?.getAttribute("data-category"),
      "mode",
    );
    assert.equal(dialog().querySelector(".mode-picker"), null);
    assert.ok(
      dialog().querySelector(
        '[aria-labelledby="classic-settings-title"] #trade-count',
      ),
    );
    const threshold = (label: string) =>
      input(field(label, "%"))
        .closest("fieldset")!
        .querySelector("legend .challenge-field-threshold")!;
    assert.equal(
      threshold("Max drawdown").textContent,
      "Failure equity $4,850.00",
    );
    assert.equal(
      threshold("Target profit").textContent,
      "Target balance $5,500.00",
    );
    assert.ok(threshold("Max drawdown").querySelector("strong.negative"));
    assert.ok(threshold("Target profit").querySelector("strong.positive"));
    assert.equal(
      threshold("Max drawdown").closest(".mode-settings"),
      modeSettings,
    );
    await type(field("Max drawdown", "USDT"), "25");
    assert.equal(input(field("Max drawdown", "%")).value, "0.5");
    assert.equal(
      threshold("Max drawdown").textContent,
      "Failure equity $4,975.00",
    );
    await type(field("Target profit", "%"), "6");
    assert.equal(input(field("Target profit", "USDT")).value, "300");
    await type(field("Target profit", "USDT"), "250");
    assert.equal(input(field("Target profit", "%")).value, "5");
    await type("#starting-balance", "10000");
    assert.equal(input(field("Max drawdown", "USDT")).value, "50");
    assert.equal(input(field("Target profit", "USDT")).value, "500");
    assert.equal(
      threshold("Max drawdown").textContent,
      "Failure equity $9,950.00",
    );
    assert.equal(
      threshold("Target profit").textContent,
      "Target balance $10,500.00",
    );
    await type("#starting-balance", "5000");
    await type(field("Max drawdown", "%"), "101");
    assert.equal(button("Save settings", dialog()).disabled, true);
    assert.equal(threshold("Max drawdown").textContent, "Failure equity —");
    assert.equal(
      threshold("Target profit").textContent,
      "Target balance $5,250.00",
    );
    await type(field("Max drawdown", "%"), "0.5");
    await click("Save settings", dialog());
    await click("Start a new game");
    assert.equal(row("Drawdown floor"), "$4,975.00");
    assert.equal(row("Target balance"), "$5,250.00");
    // Active game must retain captured thresholds even after Settings are updated.
    await openSettings();
    await type(field("Max drawdown", "%"), "3");
    await click("Save settings", dialog());
    assert.equal(row("Drawdown floor"), "$4,975.00");
    await click("Start trading");
    await click("Market");
    await setTestProtection(doc);
    await click("Open long position");
    assert.ok(doc.querySelector(".position-pnl"));
    await click("Play");
    await tick();
    await tick();
    await tick();
    assert.equal(bars(), 3);
    assert.equal(row("Status"), "Failed");
    assert.equal(records().length, 2);
    assert.equal(records()[0].outcome, "failed");
    assert.equal(records()[0].mode, "challenge");
    assert.equal(records()[0].challenge!.maxDrawdownPercent, 0.5);
    assert.ok(records()[0].trades[0].screenshotId);
    assert.equal(
      doc.querySelector<HTMLButtonElement>(".next-button")!.disabled,
      true,
    );
    await tick();
    assert.equal(bars(), 3);
    assert.equal(records().length, 2);
    assert.match(dialog().textContent!, /Challenge Mode/);
    assert.ok(dialog().classList.contains("statistics-modal"));
    const scroll =
      dialog().querySelector<HTMLDivElement>(".statistics-scroll")!;
    assert.ok(dialog().querySelector(".modal-heading .statistics-back"));
    assert.ok(scroll.querySelector(".summary-overview .summary-account"));
    assert.ok(scroll.querySelector(".summary-overview .equity-chart"));
    assert.ok(scroll.querySelector(".summary-trades[open]"));
    assert.equal(scroll.querySelectorAll(".summary-table tbody tr").length, 1);
    assert.ok(!dialog().textContent!.includes("All completed games"));
    scroll.scrollTop = 500;
    await click("Back", dialog());
    assert.equal(scroll.scrollTop, 0, "Back returns to the top of the journal");
    assert.equal(
      doc.activeElement,
      dialog(),
      "Back keeps focus inside the modal",
    );
    assert.equal(dialog().querySelector(".statistics-back"), null);
    assert.equal(dialog().querySelectorAll(".history-list > button").length, 1);
    scroll.scrollTop = 100;
    await act(async () =>
      dialog()
        .querySelector<HTMLButtonElement>(".history-list > button")!
        .click(),
    );
    assert.equal(scroll.scrollTop, 0, "opening a saved game starts at the top");
    assert.ok(dialog().querySelector(".summary-trades[open]"));
    await click("Back", dialog());
    await click("Classic", dialog());
    assert.equal(dialog().querySelectorAll(".history-list > button").length, 1);
    await click("Clear Statistics", dialog());
    assert.match(dialog().textContent!, /permanently deleted/);
    assert.equal(dialog().classList.contains("statistics-modal"), false);
    await click("Cancel", dialog());
    assert.equal(records().length, 2);
    await closeDialog();
    await click("New game");
    assert.equal(row("Drawdown floor"), "$4,850.00");
    await act(async () =>
      doc.querySelector<HTMLButtonElement>(".history-button")!.click(),
    );
    await click("Clear Statistics", dialog());
    await click("Clear All", dialog());
    assert.equal(records().length, 0);
    assert.equal(row("Status"), "In progress");
    assert.equal(row("Balance"), "$5,000.00");
    assert.equal(
      JSON.parse(localStorage.getItem("pa-settings")!).mode,
      "challenge",
    );
    assert.ok(dialog().classList.contains("statistics-modal"));
    await act(async () =>
      dialog().querySelector<HTMLButtonElement>(".current-summary")!.click(),
    );
    assert.match(dialog().textContent!, /Your game, so far\./);
    assert.ok(dialog().querySelector(".modal-heading .statistics-back"));
    await click("Back", dialog());
    assert.ok(dialog().querySelector(".current-summary"));
    await closeDialog();
    assert.equal(doc.querySelector('[role="dialog"]'), null);
  } finally {
    act(() => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

// JSDOM exercises navigation and DOM state above but does not calculate browser layout.
test("statistics window fills the floating backdrop and keeps its vertical scrolling in the content", () => {
  const css = readFileSync(
    new URL("../app/globals.css", import.meta.url),
    "utf8",
  );
  const rule = (selector: string) => {
    const start = css.lastIndexOf(`${selector} {`);
    assert.notEqual(start, -1, selector);
    return css.slice(start, css.indexOf("}", start));
  };
  const modal = rule(".modal.statistics-modal");
  assert.match(modal, /width: 100%;/);
  assert.match(modal, /height: 100%;/);
  assert.match(modal, /max-height: 100%;/);
  assert.match(modal, /overflow: hidden;/);
  // The main scroll rule precedes the narrow-screen padding override.
  assert.match(
    css,
    /\.statistics-scroll \{[^}]*flex: 1 1 auto;[^}]*overflow: auto;/s,
  );
  assert.match(rule(".statistics-modal .summary-table"), /max-height: none;/);
  assert.match(
    rule(".statistics-modal .summary-overview"),
    /grid-template-columns: minmax\(0, 1\.15fr\) minmax\(0, 1fr\);/,
  );
});
