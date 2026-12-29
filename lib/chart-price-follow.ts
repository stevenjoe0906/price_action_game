import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type { Candle } from "./engine";

export function followsLatest(range:{from:number;to:number}|null,previousCount:number) {
  return previousCount===0||!range||range.to>=previousCount-2;
}

/** Preserve manual scaling until a new live candle would disappear offscreen.
 * Do not change the user's scale while they are reviewing past bars. */
export function keepLatestPriceVisible(
  chart:IChartApi,series:ISeriesApi<"Candlestick">,
  candle:Pick<Candle,"high"|"low">,following:boolean
) {
  if(!following)return false;
  const height=chart.paneSize(0).height;
  const top=series.priceToCoordinate(candle.high),bottom=series.priceToCoordinate(candle.low);
  if(height<=0||top===null||bottom===null||!Number.isFinite(top)||!Number.isFinite(bottom))return false;
  if(top>=2 && bottom<=height-2)return false;
  chart.priceScale("right").applyOptions({autoScale:true});
  return true;
}

/** Logical viewport centered on a selected entry and exit, with context. */
export function tradeFocusRange(firstBar:number,count:number,startBar:number,endBar:number) {
  const start=Math.max(0,Math.min(count-1,Math.min(startBar,endBar)-firstBar));
  const end=Math.max(start,Math.min(count-1,Math.max(startBar,endBar)-firstBar));
  const span=end-start, width=Math.max(110,span+50);
  const center=(start+end)/2;
  const from=Math.max(-2,Math.min(center-width/2,count+4-width));
  return {from,to:from+width};
}
