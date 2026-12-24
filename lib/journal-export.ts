import { strToU8, zipSync } from "fflate";
import { screenshotFilename, summaryCsv, tradesCsv } from "./game-export";
import { modeOf } from "./challenge";
import type { Summary } from "./storage";
import { readTradeScreenshot } from "./trade-screenshots";

/** A portable, self-contained journal; CSV paths match the actual files in the ZIP. */
export async function exportJournal(
  summary: Summary,
  read = readTradeScreenshot,
) {
  const files: Record<string, Uint8Array> = {};
  const missingCharts: number[] = [];
  const trades = await Promise.all(
    summary.trades.map(async (trade, index) => {
      const image = trade.screenshotId ? await read(trade.screenshotId) : null;
      if (image)
        files[screenshotFilename(index)] = new Uint8Array(
          await image.arrayBuffer(),
        );
      else missingCharts.push(index + 1);
      return { ...trade, screenshotId: image ? trade.screenshotId : undefined };
    }),
  );
  const exported = { ...summary, mode: modeOf(summary), trades };
  missingCharts.sort((a, b) => a - b);
  files["summary.csv"] = strToU8(summaryCsv(exported));
  files["trades.csv"] = strToU8(tradesCsv(exported));
  files["journal.json"] = strToU8(
    JSON.stringify(
      {
        ...exported,
        missingCharts,
        trades: trades.map((t, i) => ({
          ...t,
          screenshot: t.screenshotId ? screenshotFilename(i) : null,
        })),
      },
      null,
      2,
    ),
  );
  return { bytes: zipSync(files, { level: 0 }), missingCharts };
}
