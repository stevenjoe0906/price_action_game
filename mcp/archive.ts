// Both runtimes use the same archive format and market replay implementation.
import markets from "../lib/markets.json";
import { MARKET_SYMBOLS } from "../lib/market";

export function archiveCatalog(now = new Date()) {
  // Allow a full month for publication delays; never advertise the current month.
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  const symbols = Object.fromEntries(MARKET_SYMBOLS.map(symbol => {
    const months: string[] = [];
    for (let d = new Date(markets[symbol].slice(0, 7) + "-01T00:00:00Z");
        d <= end; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
    return [symbol, { months }];
  }));
  return { version: 2, symbol: "BTCUSDT", symbols, months: symbols.BTCUSDT.months };
}
export async function remoteArchive(path: string): Promise<Response> {
  if (path === "/data/index.json")
    return Response.json(archiveCatalog(), {headers: {"cache-control": "no-cache"}});
  const match = /^\/data\/([A-Z]+)-5m-(20\d{2}-(?:0[1-9]|1[0-2]))\.zip$/.exec(path);
  if (!match || !MARKET_SYMBOLS.includes(match[1] as typeof MARKET_SYMBOLS[number]))
    return new Response("Not found", {status: 404});
  const [, symbol, month] = match;
  const catalog = archiveCatalog();
  if (!catalog.symbols[symbol]?.months.includes(month)) return new Response("Not found", {status: 404});
  const file = `${symbol}-5m-${month}.zip`;
  const response = await fetch(`https://data.binance.vision/data/futures/um/monthly/klines/${symbol}/5m/${file}`, {
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) return new Response("Historical archive unavailable", {status: response.status});
  return new Response(response.body, {headers: {
    "content-type": "application/zip", "cache-control": "public, max-age=86400"
  }});
}
