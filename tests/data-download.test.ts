import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  symlink,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { zipSync, strToU8 } from "fflate";
const run = promisify(execFile);

test("downloader migrates BTC manifest, adds ETH, reuses archives and excludes unpublished months", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "market-downloader-"));
  try {
    await mkdir(path.join(root, "scripts"));
    await mkdir(path.join(root, "lib"));
    await writeFile(
      path.join(root, "lib/markets.json"),
      await readFile("lib/markets.json"),
    );
    await mkdir(path.join(root, "public/data"), { recursive: true });
    await symlink(
      path.resolve("node_modules"),
      path.join(root, "node_modules"),
      "dir",
    );
    await writeFile(
      path.join(root, "scripts/download-data.mjs"),
      await readFile("scripts/download-data.mjs"),
    );
    const bytes = zipSync({
      "rows.csv": strToU8(
        Array.from(
          { length: 2000 },
          (_, i) =>
            `${Date.UTC(2024, 0, 1) + i * 300000},${100 + i},${102 + i},${99 + i},${101 + i}`,
        ).join("\n"),
      ),
    });
    await writeFile(
      path.join(root, "public/data/BTCUSDT-5m-2024-01.zip"),
      bytes,
    );
    await writeFile(
      path.join(root, "public/data/index.json"),
      JSON.stringify({ symbol: "BTCUSDT", months: ["2024-01"] }),
    );
    const mock = path.join(root, "mock.mjs");
    await writeFile(
      mock,
      `import {readFile} from 'node:fs/promises'; const bytes=await readFile(new URL('./public/data/BTCUSDT-5m-2024-01.zip',import.meta.url)); globalThis.fetch=async url=>{console.log('FETCH '+url);return String(url).includes('2024-02')?new Response('',{status:404}):new Response(bytes);};`,
    );
    const args = [
      "--import",
      mock,
      path.join(root, "scripts/download-data.mjs"),
      "--from=2024-01",
      "--to=2024-02",
    ];
    const first = await run(process.execPath, args, { timeout: 10000 });
    assert.ok(first.stdout.includes("Cached BTCUSDT 2024-01"));
    assert.ok(first.stdout.includes("Downloaded ETHUSDT 2024-01"));
    assert.ok(
      first.stdout.includes("/klines/ETHUSDT/5m/ETHUSDT-5m-2024-01.zip"),
    );
    const manifest = JSON.parse(
      await readFile(path.join(root, "public/data/index.json"), "utf8"),
    );
    assert.deepEqual(manifest.months, ["2024-01"]);
    assert.deepEqual(manifest.symbols, {
      BTCUSDT: { months: ["2024-01"] },
      ETHUSDT: { months: ["2024-01"] },
    });
    const second = await run(
      process.execPath,
      [...args.slice(0, -2), "--from=2024-01", "--to=2024-01"],
      { timeout: 10000 },
    );
    assert.ok(second.stdout.includes("Cached ETHUSDT 2024-01"));
    assert.ok(!second.stdout.includes("FETCH"), "Second run needs no network");
    assert.ok(!first.stdout.includes("XAUUSDT"), "Skip pre-listing months");

    const added = await run(
      process.execPath,
      [
        ...args.slice(0, -2),
        "--symbols=XAUUSDT,XAGUSDT,QQQUSDT,SPYUSDT",
        "--from=2025-12",
        "--to=2026-04",
      ],
      { timeout: 10000 },
    );
    assert.ok(added.stdout.includes("Downloaded XAUUSDT 2026-01"));
    assert.ok(added.stdout.includes("Downloaded XAGUSDT 2026-01"));
    assert.ok(added.stdout.includes("Downloaded QQQUSDT 2026-04"));
    assert.ok(added.stdout.includes("Downloaded SPYUSDT 2026-04"));
    assert.ok(!added.stdout.includes("2025-12"));
    assert.ok(!added.stdout.includes("QQQUSDT 2026-03"));
    assert.ok(!added.stdout.includes("SPYUSDT 2026-03"));
    const expanded = JSON.parse(
      await readFile(path.join(root, "public/data/index.json"), "utf8"),
    );
    assert.deepEqual(Object.keys(expanded.symbols), [
      "BTCUSDT",
      "ETHUSDT",
      "XAUUSDT",
      "XAGUSDT",
      "QQQUSDT",
      "SPYUSDT",
    ]);
    assert.deepEqual(expanded.symbols.BTCUSDT, manifest.symbols.BTCUSDT);
    assert.deepEqual(expanded.symbols.ETHUSDT, manifest.symbols.ETHUSDT);
    assert.deepEqual(expanded.symbols.QQQUSDT.months, ["2026-04"]);
    assert.deepEqual(expanded.symbols.SPYUSDT.months, ["2026-04"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
