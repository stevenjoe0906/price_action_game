import { test } from "node:test";
import assert from "node:assert/strict";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import { followsLatest, keepLatestPriceVisible, tradeFocusRange } from "../lib/chart-price-follow";

test("live price scale automatically recovers from upward and downward breakouts, but leaves manual review alone",()=>{
  let resets=0;
  const chart={paneSize:()=>({height:400,width:800}),priceScale:()=>({applyOptions:(o:{autoScale:boolean})=>{
    assert.equal(o.autoScale,true);resets++;
  }})} as unknown as IChartApi;
  const series={priceToCoordinate:(p:number)=>200-(p-100)*10} as unknown as ISeriesApi<"Candlestick">;
  assert.equal(keepLatestPriceVisible(chart,series,{high:101,low:99},true),false);
  assert.equal(keepLatestPriceVisible(chart,series,{high:125,low:100},true),true);
  assert.equal(keepLatestPriceVisible(chart,series,{high:100,low:75},true),true);
  assert.equal(keepLatestPriceVisible(chart,series,{high:125,low:100},false),false);
  assert.equal(resets,2);
  assert.equal(followsLatest({from:50,to:100},100),true);
  assert.equal(followsLatest({from:30,to:80},100),false);
});
test("trade focus can show earlier and later candles while keeping both executions visible",()=>{
  const range=tradeFocusRange(-499,19583,17285,17295);
  assert.ok(range.from<17285+499);assert.ok(range.to>17295+499);
  const long=tradeFocusRange(-499,19583,5,1700);
  assert.ok(long.from<504&&long.to>2199);
  const early=tradeFocusRange(-499,19583,-499,-493);
  assert.equal(early.from,-2);
});
