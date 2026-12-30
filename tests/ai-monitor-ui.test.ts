import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { build } from "esbuild";

test("monitor focuses a trade on the continuous replay, updates without refocusing, and expands inside the browser",async()=>{
  // Exercise the real monitor UI with the chart adapter mocked; the chart library
  // itself requires browser canvas, which jsdom does not implement.
  const bundle=await build({entryPoints:["components/ai-monitor.ts"],bundle:true,format:"iife",write:false,platform:"browser",plugins:[{
    name:"record-chart",setup(b){
      b.onResolve({filter:/^\.\/ai-monitor-chart$/},()=>({path:"chart",namespace:"test"}));
      b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:`export class MonitorChart {
        constructor(){window.chartCalls=[];window.focusCalls=[];}
        setData(data,key,position){window.chartCalls.push({data,key,position});}
        setTheme(theme){window.chartTheme=theme;}
        focus(start,end){window.focusCalls.push([start,end]);} fit(){} latest(){} autoScale(){window.autoScaled=true;}
      }`}));
    }
  }]});
  const html=readFileSync(new URL("../public/ai.html",import.meta.url),"utf8");
  const dom=new JSDOM(html,{url:"https://game.test/ai.html",runScripts:"dangerously",pretendToBeVisual:true});
  const w=dom.window,d=w.document;
  const trade={id:7,number:2,side:"long",entry:100,exit:102,fees:1,net:19,reason:"Take profit",plannedRatio:2,chartAvailable:true,
    decisions:[{action:"Entry",bar:0,executionBar:1,comment:"Buy above support. <img src=x onerror=alert(1)>"},
      {action:"Protection update",bar:1,comment:"Move stop under the higher low."}]};
  const legacyTrade={...trade,id:6,number:1,decisions:undefined,chartAvailable:false};
  const state={gameId:"one",mode:"challenge",status:"active",interval:"5m",chartNumber:1,revision:1,balance:5019,equity:5019,net:19,fees:1,totalTrades:2,winRate:1,maxEquityDrawdown:0,barsAdvanced:2,lastPrice:102,indicators:{ema20:101},position:null,pendingOrders:[],
    candles:[{bar:0,open:100,high:101,low:99,close:100,ema20:100},{bar:1,open:100,high:103,low:100,close:102,ema20:101}],
    executions:[{bar:0,side:"long",price:100},{bar:1,side:"short",price:102}],trades:[legacyTrade,trade]};
  const review={chartNumber:1,interval:"5m",candles:state.candles,executions:state.executions,focus:{startBar:0,endBar:1}};
  // Drive the real interval callbacks deterministically (no wall-clock sleeps).
  const ticks=new Map<number,()=>void>();
  w.setInterval=((callback:()=>void,delay:number)=>{ticks.set(delay,callback);return ticks.size;}) as typeof w.setInterval;
  let listRequests=0,detailRequests=0,unchangedResponses=0;
  let slowList:Promise<Response>|null=null,slowDetail:Promise<Response>|null=null;
  w.fetch=async(path:any)=>{
    const url=new URL(String(path),w.location.href);
    if(url.pathname.includes("/trades/"))return Response.json(review);
    if(url.searchParams.has("offset")){listRequests++;return slowList??Response.json([state]);}
    detailRequests++;
    if(slowDetail)return slowDetail;
    if(url.searchParams.get("sinceRevision")===String(state.revision)){
      unchangedResponses++;return new Response(null,{status:204});
    }
    return Response.json(state);
  };
  const wait=async(fn:()=>boolean)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}assert.fail("UI state did not update");};
  const calls=()=> (w as any).chartCalls as {data:any;key:string;position:any}[];
  const click=(id:string)=> (d.getElementById(id) as HTMLButtonElement).click();
  try{
    w.eval(bundle.outputFiles[0].text);
    await wait(()=>!!calls()?.length);
    assert.equal(calls()[0].key,"one:1");
    assert.equal(d.querySelectorAll("#trade-rows tr").length,2);
    const [comments,oldComments]=d.querySelectorAll(".decision-cell");
    assert.match(comments.textContent!,/Entry · Bar 0 · Filled at 1/);
    assert.match(comments.textContent!,/Move stop under the higher low/);
    assert.ok(comments.textContent!.includes("<img src=x onerror=alert(1)>"));
    assert.equal(comments.querySelector("img"),null);
    assert.equal(oldComments.textContent,"—");
    (d.querySelector("#trade-rows button") as HTMLButtonElement).click();
    await wait(()=>calls().at(-1)?.key==="one:review:1");
    assert.match(d.getElementById("chart-title")!.textContent!,/Trade 02/);
    assert.equal(d.getElementById("live-details")!.hidden,true);
    assert.deepEqual(Array.from((w as any).focusCalls[0]),[0,1]);
    const count=calls().length;
    state.revision++;state.balance=5025;
    review.candles=[...review.candles,{bar:2,open:102,high:110,low:102,close:109,ema20:102}];
    click("refresh");
    await wait(()=>calls().length>count);
    assert.equal(calls().at(-1)?.key,"one:review:1");
    assert.equal(calls().at(-1)?.data.candles.length,3);
    assert.equal((w as any).focusCalls.length,1,"refresh must not refocus the trade");
    click("fullscreen");
    assert.equal(d.getElementById("chart-section")!.classList.contains("is-fullscreen"),true);
    assert.equal(d.body.classList.contains("chart-fullscreen"),true);
    assert.equal(d.getElementById("fullscreen")!.getAttribute("aria-pressed"),"true");
    w.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape"}));
    assert.equal(d.getElementById("chart-section")!.classList.contains("is-fullscreen"),false);
    assert.equal(d.body.classList.contains("chart-fullscreen"),false);
    click("auto-scale");assert.equal((w as any).autoScaled,true);
    click("back-live");
    assert.equal(calls().at(-1)?.key,"one:1");
    assert.equal(d.getElementById("live-details")!.hidden,false);
    w.localStorage.setItem("pa-settings",JSON.stringify({theme:"light"}));
    w.dispatchEvent(new w.StorageEvent("storage",{key:"pa-settings"}));
    assert.equal((w as any).chartTheme,"light");
    assert.equal(d.documentElement.dataset.theme,"light");
    // The active candle feed runs every second, even while the old six-second
    // session-list request is still in flight.
    const liveTick=ticks.get(1000)!,listTick=ticks.get(6000)!;
    assert.ok(liveTick);assert.ok(listTick);
    let releaseList!:(r:Response)=>void;
    slowList=new Promise(resolve=>{releaseList=resolve;});
    const previousListRequests=listRequests;
    listTick();assert.equal(listRequests,previousListRequests+1);
    state.revision++;state.barsAdvanced++;
    state.candles=[...review.candles,{bar:3,open:109,high:112,low:108,close:111,ema20:103}];
    liveTick();
    await wait(()=>calls().at(-1)?.data.candles.at(-1)?.bar===3);
    assert.equal(listRequests,previousListRequests+1,"chart polling must not fetch the game list");
    const rendered=calls().length,unchanged=unchangedResponses;
    liveTick();await wait(()=>unchangedResponses>unchanged);
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(calls().length,rendered,"unchanged revision must not redraw the chart");
    let releaseDetail!:(r:Response)=>void;
    slowDetail=new Promise(resolve=>{releaseDetail=resolve;});
    const beforeDetail=detailRequests;
    liveTick();liveTick();liveTick();
    assert.equal(detailRequests,beforeDetail+1,"slow detail requests must not overlap");
    releaseDetail(new Response(null,{status:204}));slowDetail=null;
    releaseList(Response.json([state]));slowList=null;
    await new Promise(resolve=>setTimeout(resolve,0));
    Object.defineProperty(d,"hidden",{configurable:true,value:true});
    const beforeHidden=detailRequests;
    liveTick();listTick();assert.equal(detailRequests,beforeHidden);
    Object.defineProperty(d,"hidden",{configurable:true,value:false});
    d.dispatchEvent(new w.Event("visibilitychange"));
    assert.equal(detailRequests,beforeHidden+1,"returning to the tab should refresh immediately");
  }finally{w.close();}
});
