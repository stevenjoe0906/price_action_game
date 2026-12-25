import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  challengeConfigOf,
  DISPLAY_SIZES,
  loadSettings,
  saveSettings,
} from "../lib/storage";
function storage(
  t: { after: (fn: () => void) => void },
  value: string | null = null,
) {
  const descriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  let stored = value;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, v: string) => {
        stored = v;
      },
    },
  });
  t.after(() => {
    if (descriptor)
      Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
}
test("old settings retain risk and interval when adding display-size preference", (t) => {
  storage(t, JSON.stringify({ risk: 2.5, interval: "15m" }));
  assert.deepEqual(loadSettings(), {
    ...defaults,
    startingBalance: defaults.startingBalance,
    risk: 2.5,
    interval: "15m",
    displaySize: "comfortable",
    theme: "dark",
    fillSound: true,
  });
});
test("all display sizes round-trip through saved settings", (t) => {
  storage(t);
  for (const displaySize of Object.keys(
    DISPLAY_SIZES,
  ) as (keyof typeof DISPLAY_SIZES)[]) {
    const settings = {
      ...defaults,
      startingBalance: defaults.startingBalance,
      risk: 1,
      interval: "5m" as const,
      displaySize,
      theme: "dark" as const,
      fillSound: true,
    };
    saveSettings(settings);
    assert.deepEqual(loadSettings(), settings);
  }
});
test("unknown display sizes fall back without resetting valid trading settings", (t) => {
  storage(
    t,
    JSON.stringify({ risk: 3, interval: "4h", displaySize: "invalid" }),
  );
  assert.deepEqual(loadSettings(), {
    ...defaults,
    startingBalance: defaults.startingBalance,
    risk: 3,
    interval: "4h",
    displaySize: "comfortable",
    theme: "dark",
    fillSound: true,
  });
});
test("malformed settings still fall back safely", (t) => {
  storage(t, "{invalid");
  assert.deepEqual(loadSettings(), defaults);
});

test("light and dark appearance survive reload without changing risk or sizing", (t) => {
  storage(t);
  for (const theme of ["light", "dark"] as const) {
    const settings = {
      ...defaults,
      startingBalance: defaults.startingBalance,
      risk: 2,
      interval: "1h" as const,
      displaySize: "large" as const,
      theme,
      fillSound: true,
    };
    saveSettings(settings);
    assert.deepEqual(loadSettings(), settings);
  }
});
test("invalid themes preserve prior display and trading preferences", (t) => {
  storage(
    t,
    JSON.stringify({
      startingBalance: defaults.startingBalance,
      risk: 4,
      interval: "1d",
      displaySize: "extra-large",
      theme: "sepia",
    }),
  );
  assert.deepEqual(loadSettings(), {
    ...defaults,
    startingBalance: defaults.startingBalance,
    risk: 4,
    interval: "1d",
    displaySize: "extra-large",
    theme: "dark",
    fillSound: true,
  });
});

test("display size choices include -50%, -30%, -15%, and +50% without changing existing presets", () => {
  assert.deepEqual(
    Object.values(DISPLAY_SIZES),
    [0.5, 0.7, 0.85, 1, 1.15, 1.3, 1.5],
  );
  assert.equal(DISPLAY_SIZES.comfortable, 1);
  assert.equal(DISPLAY_SIZES.large, 1.15);
  assert.equal(DISPLAY_SIZES["extra-large"], 1.3);
});

test("fill sound defaults on for old or invalid preferences and preserves an explicit off setting", (t) => {
  storage(t, JSON.stringify({ ...defaults, fillSound: "off" }));
  assert.equal(loadSettings().fillSound, true);
  saveSettings({ ...defaults, fillSound: false });
  assert.equal(loadSettings().fillSound, false);
  saveSettings({ ...defaults, fillSound: true });
  assert.equal(loadSettings().fillSound, true);
});

test("legacy balances migrate from the selected mode and then remain shared across mode switches", (t) => {
  storage(
    t,
    JSON.stringify({
      mode: "challenge",
      risk: 0.5,
      interval: "5m",
      startingBalance: 12000,
      challenge: {
        startingBalance: 6500,
        maxDrawdownPercent: 4,
        targetProfitPercent: 12,
      },
    }),
  );
  const migrated = loadSettings();
  assert.equal(migrated.startingBalance, 6500);
  assert.equal(migrated.tradeLimit, 30);
  assert.deepEqual(migrated.challenge, {
    maxDrawdownPercent: 4,
    targetProfitPercent: 12,
  });
  saveSettings({ ...migrated, mode: "classic", tradeLimit: 12 });
  assert.equal(loadSettings().startingBalance, 6500);
  saveSettings({ ...loadSettings(), mode: "challenge", startingBalance: 8000 });
  assert.equal(loadSettings().startingBalance, 8000);
  assert.equal(loadSettings().tradeLimit, 12);
  assert.deepEqual(challengeConfigOf(loadSettings()), {
    startingBalance: 8000,
    maxDrawdownPercent: 4,
    targetProfitPercent: 12,
  });
});

test("legacy classic balance wins over the inactive challenge balance", (t) => {
  storage(
    t,
    JSON.stringify({
      mode: "classic",
      risk: 1,
      interval: "5m",
      startingBalance: 12345,
      challenge: {
        startingBalance: 5000,
        maxDrawdownPercent: 3,
        targetProfitPercent: 10,
      },
    }),
  );
  assert.equal(loadSettings().startingBalance, 12345);
  assert.equal(loadSettings().tradeLimit, 30);
});

test("trade count validates inclusive integer limits and invalid storage falls back to default", (t) => {
  storage(
    t,
    JSON.stringify({ ...defaults, tradeLimit: 101, startingBalance: 6000 }),
  );
  assert.equal(loadSettings().tradeLimit, 30);
  assert.equal(loadSettings().startingBalance, 6000);
  for (const tradeLimit of [5, 30, 100]) {
    saveSettings({ ...defaults, tradeLimit });
    assert.equal(loadSettings().tradeLimit, tradeLimit);
  }
  for (const tradeLimit of [0, 4, 5.5, 101, NaN]) {
    assert.throws(
      () => saveSettings({ ...defaults, tradeLimit }),
      /Trade count/,
    );
  }
});
