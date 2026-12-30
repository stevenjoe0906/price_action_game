import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { GameService, monitorState, type ReplaySource, type Session, type SessionStore } from "../mcp/session";
import { SqliteStore } from "../mcp/sqlite";
import { D1Store,type Database } from "../mcp/d1";
import { apiRequest } from "../mcp/http";
import type { MarketSession } from "../lib/market";

const startTime=1700000000;
const candle=(i:number,close=100)=>({time:startTime+i*300,open:100,close,low:Math.min(99.9,close),high:Math.max(100.1,close)});
const initial=Array.from({length:500},(_,i)=>candle(i));
const future=Array.from({length:2200},(_,i)=>candle(i+500,i===2199?105:100));
const replay:ReplaySource={
  async start(interval){return {symbol:"ETHUSDT",factor:0.012345,cursor:initial.at(-1)!.time,interval,source:"local",months:["2023-11"],endTime:future.at(-1)!.time,candles:structuredClone(initial)} as MarketSession;},
  async future(_,time){return future.filter(b=>b.time>time).slice(0,1000);}
};
async function makeTrade(service:GameService,gameId:string,side:"long"|"short"="long"){
  await service.run("one","place_order",{gameId,side,stopLoss:side==="long"?98:102,riskPercent:.5,comment:"Entry setup on the revealed chart."});
  await service.run("one","next_bar",{gameId});
  await service.run("one","close_position",{gameId,fraction:.5,comment:"Reduce exposure."});
  await service.run("one","next_bar",{gameId});
  await service.run("one","close_position",{gameId,comment:"Setup invalidated."});
}
function safe(s:unknown){
  const text=JSON.stringify(s);
  for(const secret of ["ETHUSDT","0.012345","1700000000","2023-11","buffer","cursor","endTime"])assert.ok(!text.includes(secret),secret);
}
// Exercise precisely the same D1 SQL, including the atomic batch and CAS guard,
// using SQLite as an in-process test adapter.
function d1Fixture():D1Store {
  const db=new DatabaseSync(":memory:");
  for(const name of ["0000_ai_games.sql","0001_ai_chart_events.sql"])db.exec(readFileSync(new URL("../drizzle/"+name,import.meta.url),"utf8"));
  const wrap=(sql:string,args:unknown[]=[]):any=>({
    bind(...params:unknown[]){return wrap(sql,params);},
    async first(){return db.prepare(sql).get(...args as any[])??null;},
    async all(){return {meta:{},results:db.prepare(sql).all(...args as any[])};},
    async run(){return {meta:{changes:Number(db.prepare(sql).run(...args as any[]).changes)}};}
  });
  const adapter:Database={prepare:sql=>wrap(sql),async batch(statements){
    db.exec("BEGIN");try{const results=[];for(const stmt of statements)results.push(await stmt.run());db.exec("COMMIT");return results;}
    catch(e){db.exec("ROLLBACK");throw e;}
  }};
  return new D1Store(adapter);
}
for(const [name,store] of [["SQLite",()=>new SqliteStore(":memory:")],["D1",d1Fixture]] as const) {
  test(name+": continuous replay reviews focus the selected trade, retain later reveals, and survive refresh",async()=>{
    const service=new GameService(store(),replay),s=await service.start("one",{mode:"classic"});
    const gameId=s.gameId;
    await makeTrade(service,gameId);
    const closed=await service.get("one",gameId),t=closed.game.trades[0],chart=await service.tradeChart("one",gameId,t.id);
    assert.ok(chart);assert.equal(chart.candles.length,502);
    assert.deepEqual(chart.executions.map(x=>[x.side,x.bar]),[["long",0],["short",1],["short",2]]);
    assert.equal(chart.executions[0].price,closed.game.fills[0].price);
    assert.equal(chart.candles.at(-1)?.bar,2);
    assert.deepEqual(chart.focus,{startBar:0,endBar:2});
    safe(chart);safe(monitorState(closed));
    await service.run("one","next_bar",{gameId});
    const extended=await service.tradeChart("one",gameId,t.id);
    assert.equal(extended?.candles.at(-1)?.bar,3);
    assert.deepEqual(extended?.focus,chart.focus);
    await makeTrade(service,gameId,"short");
    const full=await service.tradeChart("one",gameId,t.id);
    assert.ok(full);assert.equal(full.candles.at(-1)?.bar,5);
    assert.deepEqual(full.executions.map(x=>x.side),["long","short","short","short","long","long"]);
    assert.deepEqual(full.focus,chart.focus);
    const prior=await service.get("one",gameId);
    const sameReplay=await service.tradeChart("one",gameId,prior.game.trades[1].id);
    assert.deepEqual(sameReplay?.candles,full.candles);
    assert.deepEqual(sameReplay?.focus,{startBar:3,endBar:5});
    await service.run("one","refresh_chart",{gameId});
    await makeTrade(service,gameId,"short");
    const updated=await service.get("one",gameId);
    assert.equal(updated.chartNumber,2);
    const second=await service.tradeChart("one",gameId,updated.game.trades[2].id);
    assert.ok(second);assert.equal(second.chartNumber,2);
    assert.deepEqual(second.executions.map(x=>x.side),["short","long","long"]);
    assert.deepEqual(await service.tradeChart("one",gameId,t.id),full);
    assert.deepEqual(monitorState(updated).executions.map(x=>x.side),["short","long","long"]);
    const path="https://test/api/ai/games/"+gameId+"/trades/"+t.id+"/chart";
    assert.equal((await apiRequest(new Request(path),service,null)).status,401);
    assert.equal((await apiRequest(new Request(path),service,"other")).status,404);
    assert.deepEqual(await (await apiRequest(new Request(path),service,"one")).json(),full);
    assert.equal((await apiRequest(new Request(path,{method:"POST"}),service,"one")).status,405);
    const livePath="https://test/api/ai/games/"+gameId;
    const poll=livePath+"?sinceRevision="+updated.revision;
    const unchanged=await apiRequest(new Request(poll),service,"one");
    assert.equal(unchanged.status,204);assert.equal(await unchanged.text(),"");
    assert.equal(unchanged.headers.get("cache-control"),"no-store");
    assert.equal((await apiRequest(new Request(poll),service,null)).status,401);
    assert.equal((await apiRequest(new Request(poll),service,"other")).status,404);
    assert.equal((await apiRequest(new Request(livePath+"?sinceRevision=-1"),service,"one")).status,400);
    await service.run("one","next_bar",{gameId});
    const changed=await service.get("one",gameId);
    const response=await apiRequest(new Request(poll),service,"one");
    assert.equal(response.status,200);assert.deepEqual(await response.json(),monitorState(changed));
    assert.equal((await apiRequest(new Request(livePath),service,"one")).status,200);
    assert.ok(monitorState(updated).trades.every(t=>t.chartAvailable));
    assert.deepEqual(monitorState(updated).trades[0].decisions,[
      {action:"Entry",comment:"Entry setup on the revealed chart.",bar:0},
      {action:"Partial close",comment:"Reduce exposure.",bar:1},
      {action:"Close",comment:"Setup invalidated.",bar:2}
    ]);
  });
}
test("SQLite archive survives reopening the database, and losing CAS adds no events",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"ai-reviews-")),path=join(dir,"games.sqlite");
  try{
    const service=new GameService(new SqliteStore(path),replay);
    const {gameId}=await service.start("one",{mode:"classic"});
    const results=await Promise.allSettled(Array.from({length:2},()=>service.run("one","next_bar",{gameId,revision:0})));
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    await makeTrade(service,gameId);
    const stored=await service.get("one",gameId),trade=stored.game.trades[0];
    const chart=await new GameService(new SqliteStore(path),replay).tradeChart("one",gameId,trade.id);
    assert.ok(chart);assert.equal(chart.candles.length,503);assert.equal(new Set(chart.candles.map(b=>b.bar)).size,503);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("archived candle history is not truncated with live visible window",async()=>{
  const service=new GameService(new SqliteStore(":memory:"),replay);
  const {gameId}=await service.start("one",{mode:"classic"});
  await service.run("one","place_order",{gameId,side:"long",stopLoss:98,riskPercent:.5,comment:"Long setup."});
  for(let i=0;i<100;i++)await service.run("one","advance_until",{gameId,maxBars:20});
  await service.run("one","close_position",{gameId});
  const s=await service.get("one",gameId);
  assert.equal(s.visible.length,2000);
  const chart=await service.tradeChart("one",gameId,s.game.trades[0].id);
  assert.ok(chart);assert.equal(chart.candles.length,2500);
  assert.deepEqual(chart.executions.map(f=>f.bar),[0,2000]);
  assert.deepEqual(chart.focus,{startBar:0,endBar:2000});
  assert.equal(chart.candles.at(-1)?.bar,2000);
});
test("legacy unrefreshed trades can be recovered and retained when the chart is refreshed",async()=>{
  const store=new SqliteStore(":memory:"),service=new GameService(store,replay);
  const {gameId}=await service.start("one",{mode:"classic"});
  await makeTrade(service,gameId);
  const s=await service.get("one",gameId);delete s.review;delete s.game.trades[0].decisions;
  const legacyStore=new SqliteStore(":memory:");await legacyStore.create("one",s);
  const legacy=new GameService(legacyStore,replay);
  const trade=s.game.trades[0];
  const before=await legacy.tradeChart("one",gameId,trade.id);
  assert.ok(before);
  assert.equal(monitorState(await legacy.get("one",gameId)).trades[0].decisions,undefined);
  await legacy.run("one","refresh_chart",{gameId});
  assert.deepEqual(await legacy.tradeChart("one",gameId,trade.id),before);
});

test("existing archived trade references find their exact execution focus without disclosing future bars",async()=>{
  const store=new SqliteStore(":memory:"),service=new GameService(store,replay);
  const {gameId}=await service.start("one",{mode:"classic"});
  await makeTrade(service,gameId);
  const original=await service.get("one",gameId),t=original.game.trades[0],ref=original.review!.trades[String(t.id)];
  delete ref.startBar;delete ref.endBar;
  assert.ok(await store.save("one",original,original.revision));
  await makeTrade(service,gameId,"short");
  const continuous=await service.tradeChart("one",gameId,t.id);
  assert.deepEqual(continuous?.focus,{startBar:0,endBar:2});
  assert.equal(continuous?.candles.at(-1)?.bar,4);
  assert.equal(continuous?.executions.length,6);
  safe(continuous);
});
