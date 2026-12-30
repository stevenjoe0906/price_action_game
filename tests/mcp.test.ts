import { test } from "node:test";
import assert from "node:assert/strict";
import { GameService, state, type ReplaySource, type Session, type SessionStore } from "../mcp/session";
import { SqliteStore } from "../mcp/sqlite";
import { mcpRequest } from "../mcp/protocol";
import { chartPng } from "../mcp/chart";
import { advance, submitOrder, createGame } from "../lib/engine";
import { attachChallengeSeed } from "../lib/challenge-seed";
import { DEFAULT_CHALLENGE } from "../lib/challenge";
import type { MarketSession } from "../lib/market";

const startTime=1700000000;
const candle=(i:number,close=100,low=99.5,high=100.5)=>({time:startTime+i*300,open:100,close,low,high});
const initial=Array.from({length:500},(_,i)=>candle(i));
const next=[candle(500,100.2,99.9,100.4),candle(501,101,99.8,102.2),candle(502,130,99,131),candle(503,100.3)];
const replay:ReplaySource={
  async start(interval) {return {symbol:"ETHUSDT",factor:0.012345,cursor:initial.at(-1)!.time,interval,source:"local",months:["2023-11"],endTime:next.at(-1)!.time,candles:structuredClone(initial)} as MarketSession;},
  async future(_,time){return structuredClone(next.filter(b=>b.time>time));}
};
function fixture() {const store=new SqliteStore(":memory:");return {service:new GameService(store,replay),store};}
async function rpc(service:GameService,owner:string|null,method:string,params:unknown={},allowDiscovery=false) {
  const request=new Request("https://test/mcp",{method:"POST",body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
  return mcpRequest(request,service,owner,allowDiscovery);
}
test("MCP uses the existing engine, never emits hidden dates, symbols, factors or future bars",async()=>{
  const {service}=fixture();
  const first=await service.start("steven",{});
  assert.equal(first.balance,5000);assert.equal(first.lastPrice,100);
  const bytes=JSON.stringify(first);
  for(const secret of ["ETHUSDT","0.012345","1700000000","2023-11","buffer","cursor","endTime"])assert.ok(!bytes.includes(secret),secret);
  assert.equal(first.candles.length,100);
  assert.equal(first.candles.at(-1)?.bar,0);
  const id=first.gameId;
  await service.run("steven","place_order",{gameId:id,side:"long",type:"market",stopLoss:99,takeProfit:102,riskPercent:0.5,comment:"Test of a bullish setup."});
  const expected=submitOrder(createGame(100,initial.at(-1)!.time,5000,{symbol:"ETHUSDT",factor:0.012345,interval:"5m"},DEFAULT_CHALLENGE),{side:"long",type:"market",entry:100,sl:99,tp:102,risk:0.5,leverage:10,comment:"Test of a bullish setup."});
  const stepped=await service.run("steven","advance_until",{gameId:id,maxBars:20}) as ReturnType<typeof state>;
  assert.equal(stepped.barsAdvanced,2);assert.equal(stepped.totalTrades,1);assert.equal(stepped.lastPrice,101);
  const actual=(await service.get("steven",id)).game;
  assert.deepEqual(actual,advance(advance(attachChallengeSeed(expected,await replay.start("5m")),next[0]),next[1]));
  assert.equal(actual.trades[0].reason,"Take profit");
  assert.deepEqual(actual.trades[0].decisions,[{action:"Entry",comment:"Test of a bullish setup.",bar:0}]);
  assert.ok(!JSON.stringify(stepped).includes('"close":130'));
  assert.ok(!JSON.stringify(await service.run("steven","get_trade_history",{gameId:id})).includes("ETHUSDT"));
});
test("SQLite sessions are owner-isolated, revisions guard stale commands, and resume persists state",async()=>{
  const {service,store}=fixture();const s=await service.start("one",{mode:"classic"});
  assert.equal(s.startingBalance,10000);
  await assert.rejects(service.get("two",s.gameId),/not found/i);
  assert.deepEqual(await service.run("two","list_games",{}),[]);
  await service.run("one","next_bar",{gameId:s.gameId,revision:0});
  await assert.rejects(service.run("one","next_bar",{gameId:s.gameId,revision:0}),/changed/);
  const resumed=await new GameService(store,replay).run("one","resume_game",{gameId:s.gameId}) as ReturnType<typeof state>;
  assert.equal(resumed.barsAdvanced,1);assert.equal(resumed.revision,1);
});
test("concurrent saves have one winner",async()=>{
  const {service}=fixture();const s=await service.start("one",{});
  const results=await Promise.allSettled([service.run("one","next_bar",{gameId:s.gameId,revision:0}),service.run("one","next_bar",{gameId:s.gameId,revision:0})]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal((await service.get("one",s.gameId)).game.bars,1);
});
test("MCP discovery, auth, input validation, chart output and unknown tools",async()=>{
  const {service}=fixture();
  assert.equal((await rpc(service,null,"tools/list")).status,401);
  const discovered=await (await rpc(service,null,"server/discover",{},true)).json() as any;
  assert.deepEqual(discovered.result.supportedVersions,["2026-07-28"]);
  const list=await (await rpc(service,"one","tools/list")).json() as any;
  assert.ok(list.result.tools.some((x:any)=>x.name==="next_bar"));
  const orderTool=list.result.tools.find((x:any)=>x.name==="place_order");
  assert.ok(orderTool.inputSchema.required.includes("comment"));
  assert.equal(orderTool.inputSchema.properties.comment.maxLength,1000);
  assert.equal((await rpc(service,null,"tools/call",{name:"start_game"},true)).status,401);
  const s=await service.start("one",{});
  const chart=await (await rpc(service,"one","tools/call",{name:"get_chart",arguments:{gameId:s.gameId}})).json() as any;
  assert.equal(chart.result.content[0].mimeType,"image/png");
  assert.deepEqual([...Buffer.from(chart.result.content[0].data,"base64").subarray(0,8)],[137,80,78,71,13,10,26,10]);
  const invalid=await (await rpc(service,"one","tools/call",{name:"next_bar",arguments:{gameId:s.gameId,future:true}})).json() as any;
  assert.equal(invalid.result.isError,true);
  const cross=await (await rpc(service,"two","tools/call",{name:"get_game_state",arguments:{gameId:s.gameId}})).json() as any;
  assert.equal(cross.result.isError,true);
});
test("MCP rejects absent, empty, oversized and non-string entry comments without committing an order",async()=>{
  const {service}=fixture();const {gameId}=await service.start("one",{mode:"classic"});
  const args={gameId,side:"long",stopLoss:98};
  for(const comment of [undefined,"  \n","x".repeat(1001),16,null]){
    const response=await (await rpc(service,"one","tools/call",{name:"place_order",arguments:{...args,comment}})).json() as any;
    assert.equal(response.result.isError,true);
    assert.match(response.result.content[0].text,/comment/);
    const s=await service.get("one",gameId);
    assert.equal(s.revision,0);assert.equal(s.game.position,null);assert.equal(s.game.orders.length,0);
  }
});
test("pending order decisions preserve the placement bar, and addition, protection and exit comments survive the completed cycle",async()=>{
  const {service,store}=fixture();const {gameId}=await service.start("one",{mode:"classic"});
  const run=(name:string,args={})=>service.run("one",name,{gameId,...args});
  await run("place_order",{side:"long",type:"limit",entry:99.95,stopLoss:98,riskPercent:.1,comment:"  Buy the pullback with room below support.  "});
  let s=await service.get("one",gameId);
  assert.equal(s.game.orders[0].comment,"Buy the pullback with room below support.");
  assert.equal(s.game.orders[0].commentBar,0);assert.equal(s.game.position,null);
  await run("next_bar");
  await run("modify_protection",{stopLoss:99,comment:"Move protection below the higher low."});
  await run("place_order",{side:"long",stopLoss:99,riskPercent:.1,comment:"Add on follow-through."});
  await run("close_position",{fraction:.5,comment:"Reduce risk near resistance."});
  await run("close_position",{comment:"Exit after the failed test."});
  const history=await new GameService(store,replay).run("one","get_trade_history",{gameId}) as {trades:any[]};
  assert.equal(history.trades.length,1);assert.equal(history.trades[0].reason,"Manual close");
  assert.deepEqual(history.trades[0].decisions,[
    {action:"Entry",comment:"Buy the pullback with room below support.",bar:0,executionBar:1},
    {action:"Protection update",comment:"Move protection below the higher low.",bar:1},
    {action:"Addition",comment:"Add on follow-through.",bar:1},
    {action:"Partial close",comment:"Reduce risk near resistance.",bar:1},
    {action:"Close",comment:"Exit after the failed test.",bar:1}
  ]);
});
test("reversing a position records the decision on both cycles; cancelled pending orders do not contaminate trades",async()=>{
  const {service}=fixture();const {gameId}=await service.start("one",{mode:"classic"});
  const run=(name:string,args={})=>service.run("one",name,{gameId,...args});
  await run("place_order",{side:"long",type:"limit",entry:95,stopLoss:90,riskPercent:.1,comment:"Unfilled setup."});
  let g=(await service.get("one",gameId)).game;
  await run("cancel_order",{orderId:g.orders[0].id});
  await run("place_order",{side:"long",stopLoss:99,riskPercent:.1,comment:"Initial setup."});
  await run("place_order",{side:"short",stopLoss:101,riskPercent:.3,comment:"Reverse on failed breakout."});
  g=(await service.get("one",gameId)).game;
  assert.equal(g.trades.length,1);assert.equal(g.trades[0].reason,"Opposite order");
  assert.deepEqual(g.trades[0].decisions?.map(d=>[d.action,d.comment]),[
    ["Entry","Initial setup."],["Opposite order","Reverse on failed breakout."]
  ]);
  assert.equal(g.position?.side,"short");
  assert.deepEqual(g.position?.decisions,[{action:"Entry",comment:"Reverse on failed breakout.",bar:0}]);
  await run("close_position");
  assert.equal((await service.get("one",gameId)).game.trades[1].decisions?.length,1);
});
test("advance_until stops at a specified price touch and never beyond the terminal chart",async()=>{
  const {service}=fixture();const s=await service.start("one",{});
  const advanced=await service.run("one","advance_until",{gameId:s.gameId,maxBars:20,priceLevel:102}) as ReturnType<typeof state>;
  assert.equal(advanced.barsAdvanced,2);
  const end=await service.run("one","advance_until",{gameId:s.gameId,maxBars:20}) as ReturnType<typeof state>;
  assert.equal(end.status,"chart-ended");assert.equal(end.barsAdvanced,4);
});
