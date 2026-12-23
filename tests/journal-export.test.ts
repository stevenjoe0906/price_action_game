import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  createGame,
  submitOrder,
  closePosition,
  refreshChart,
} from "../lib/engine";
import { summarize } from "../lib/storage";
import { exportJournal } from "../lib/journal-export";
import { screenshotFilename } from "../lib/game-export";

test("journal filenames use the completed trade number only", () => {
  const paths = Array.from({ length: 30 }, (_, i) => screenshotFilename(i));
  assert.equal(paths[0], "charts/trade-01.png");
  assert.equal(paths[29], "charts/trade-30.png");
  assert.equal(new Set(paths).size, 30);
});

test("journal ZIP matches chart images to trade records and identifies missing images", async () => {
  const input = {
    side: "long" as const,
    type: "market" as const,
    entry: 100,
    sl: 98,
    tp: 104,
    leverage: 10,
    risk: 1,
  };
  let game = createGame(100, 1, 10000, {
    factor: 0.002,
    interval: "5m",
    symbol: "BTCUSDT",
  });
  game = closePosition(submitOrder(game, input));
  game = refreshChart(game, 100, 2, {
    factor: 0.05,
    interval: "15m",
    symbol: "ETHUSDT",
  });
  game = closePosition(submitOrder(game, input));
  const summary = summarize(game);
  summary.trades[0].screenshotId = "one";
  summary.trades[1].screenshotId = "missing";
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const { bytes, missingCharts } = await exportJournal(summary, async (id) =>
    id === "one" ? new Blob([png], { type: "image/png" }) : null,
  );
  const files = unzipSync(bytes);
  assert.deepEqual(missingCharts, [2]);
  const journal = JSON.parse(strFromU8(files["journal.json"]));
  assert.equal(journal.trades[0].source.symbol, "BTCUSDT");
  assert.equal(journal.trades[1].source.symbol, "ETHUSDT");
  assert.equal(journal.trades[0].id, summary.trades[0].id);
  assert.equal(journal.trades[0].screenshot, "charts/trade-01.png");
  assert.deepEqual(files["charts/trade-01.png"], png);
  assert.equal(journal.trades[1].screenshot, null);
  assert.ok(
    strFromU8(files["trades.csv"]).includes(journal.trades[0].screenshot),
  );
  assert.equal(Object.keys(files).length, 4);
  const secondOnly = await exportJournal(summary, async (id) =>
    id === "missing" ? new Blob([png], { type: "image/png" }) : null,
  );
  const secondFiles = unzipSync(secondOnly.bytes);
  const secondJournal = JSON.parse(strFromU8(secondFiles["journal.json"]));
  assert.deepEqual(secondOnly.missingCharts, [1]);
  assert.equal(secondJournal.trades[1].screenshot, "charts/trade-02.png");
  assert.deepEqual(secondFiles["charts/trade-02.png"], png);
  assert.ok(
    strFromU8(secondFiles["trades.csv"]).includes("charts/trade-02.png"),
  );
});
