import { calculateEMA } from "../lib/indicators";
import type { Candle, Fill, Trade } from "../lib/engine";
import type { Interval } from "../lib/market";
import type { Session } from "./session";

export type ReviewBar = Omit<Candle, "time"> & { bar: number };
export type ReviewFill = Omit<Fill, "time"> & { bar: number };
export type ReviewRef = { chartNumber: number; revision: number; endBar?: number; startBar?: number };
export type ReviewIndex = {
  fillStart: number;
  trades: Record<string, ReviewRef>;
  // Unique CAS write identity used to atomically append D1 events.
  writeId?: string;
};
/** Events contain only normalized, already revealed OHLC and executed fills.
 * Each chart starts with its initial history and appends exactly once per revision. */
export type ChartEvent = ReviewRef & {
  interval: Interval;
  candles: ReviewBar[];
  executions: ReviewFill[];
};
export type ReviewChart = {
  chartNumber: number;
  interval: Interval;
  candles: (ReviewBar & { ema20: number })[];
  executions: ReviewFill[];
  focus?: { startBar:number; endBar:number };
};

export function revealedBars(s: Session): ReviewBar[] {
  const first = s.game.bars - s.visible.length + 1;
  return s.visible.map(({ open, high, low, close }, i) => ({ bar: first + i, open, high, low, close }));
}
export function chartExecutions(s: Session, from = s.review?.fillStart ?? (s.chartNumber === 1 ? 0 : s.game.fills.length)): ReviewFill[] {
  const index = new Map(s.visible.map((b, i) => [b.time, s.game.bars - s.visible.length + 1 + i]));
  return s.game.fills.slice(from).flatMap(({ time, side, action, qty, price, fee }) => {
    const bar = index.get(time);
    return bar === undefined ? [] : [{bar,side,action,qty,price,fee}];
  });
}
export function eventOf(s: Session, candles: ReviewBar[], executions: ReviewFill[]): ChartEvent {
  return { chartNumber:s.chartNumber, revision:s.revision, interval:s.market.interval, candles, executions };
}
export function combineEvents(events: ChartEvent[], endBar = Infinity): ReviewChart | null {
  if (!events.length) return null;
  const candles = events.flatMap(e => e.candles).filter(c=>c.bar<=endBar);
  if(!candles.length) return null;
  const ema = calculateEMA(candles.map(({bar,...c})=>({...c,time:bar})));
  return {
    chartNumber:events[0].chartNumber, interval:events[0].interval,
    candles:candles.map((c,i)=>({...c,ema20:ema[i].value})),
    executions:events.flatMap(e=>e.executions).filter(f=>f.bar<=endBar)
  };
}
/** Find the exit bar at the selected trade's saved revision, then identify the
 * associated execution cycle without exposing original market timestamps. */
export function reviewFocus(events:ChartEvent[],ref:ReviewRef,trade:Trade):ReviewChart["focus"] {
  const cutoff=ref.endBar ?? events.findLast(e=>e.revision<=ref.revision && e.candles.length>0)?.candles.at(-1)?.bar;
  if(cutoff===undefined)return undefined;
  if(ref.startBar!==undefined)return {startBar:ref.startBar,endBar:cutoff};
  let qty=0,startBar=cutoff,entryQty=0;
  let candidates:number[]=[];
  for(const event of events) {
    if(event.revision>ref.revision)break;
    for(const f of event.executions) {
      if(f.bar>cutoff)break;
      const delta=f.side==="long"?f.qty:-f.qty;
      if(Math.abs(qty)<1e-8){startBar=f.bar;entryQty=0;}
      if(f.action==="Entry")entryQty+=f.qty;
      qty+=delta;
      if(Math.abs(qty)<1e-8) {
        if(f.bar===cutoff && f.side!==trade.side && f.price===trade.exit &&
          Math.abs(entryQty-trade.qty)<=Math.max(1e-8,trade.qty*1e-10)) candidates.push(startBar);
        qty=0;
      }
    }
  }
  // Old archives did not record entry bar IDs explicitly. If a cycle cannot be
  // identified reliably, center the exit rather than associating a wrong entry.
  return {startBar:candidates.length===1?candidates[0]:cutoff,endBar:cutoff};
}
export function legacyReview(s:Session, trade:Trade): ReviewChart | null {
  // Before the archive existed, only an unrefreshed chart can be safely
  // attributed to its original executions. Do not mix fills from different replays.
  if (s.chartNumber !== 1) return null;
  const open = s.visible.findIndex(c=>c.time===trade.opened);
  const close = s.visible.findIndex(c=>c.time===trade.closed);
  if(open<0 || close<open) return null;
  const candles=revealedBars(s);
  const review=combineEvents([eventOf(s,candles,chartExecutions(s,0))]);
  return review && {...review,focus:{startBar:candles[open].bar,endBar:candles[close].bar}};
}
export function hasLegacyReview(s:Session, trade:Trade) {
  return s.chartNumber===1 && s.visible.some(c=>c.time===trade.opened) && s.visible.some(c=>c.time===trade.closed);
}
