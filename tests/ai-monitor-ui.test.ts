import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { build } from "esbuild";

test("monitor opens a saved trade chart, keeps it during refresh, and returns to live",async()=>{
  // Exercise the real monitor UI with the chart adapter mocked; the chart library
  // itself requires browser canvas, which jsdom does not implement.
  const bundle=await build({entryPoints:["components/ai-monitor.ts"],bundle:true,format:"iife",write:false,platform:"browser",plugins:[{
    name:"record-chart",setup(b){
      b.onResolve({filter:/^\.\/ai-monitor-chart$/},()=>({path:"chart",namespace:"test"}));
      b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:`export class MonitorChart {
        constructor(){window.chartCalls=[];}
        setData(data,key,position){window.chartCalls.push({data,key,position});}
        setTheme(theme){window.chartTheme=theme;}
        fit(){} latest(){}
      }`}));
    }
  }]});
  const html=readFileSync(new URL("../public/ai.html",import.meta.url),"utf8");
  const dom=new JSDOM(html,{url:"https://game.test/ai.html",runScripts:"dangerously"});
  const w=dom.window,d=w.document;
  const trade={id:7,number:1,side:"long",entry:100,exit:102,fees:1,net:19,reason:"Take profit",plannedRatio:2,chartAvailable:true};
  const state={gameId:"one",mode:"challenge",status:"active",interval:"5m",chartNumber:1,revision:1,balance:5019,equity:5019,net:19,fees:1,totalTrades:1,winRate:1,maxEquityDrawdown:0,barsAdvanced:2,lastPrice:102,indicators:{ema20:101},position:null,pendingOrders:[],
    candles:[{bar:0,open:100,high:101,low:99,close:100,ema20:100},{bar:1,open:100,high:103,low:100,close:102,ema20:101}],
    executions:[{bar:0,side:"long",price:100},{bar:1,side:"short",price:102}],trades:[trade]};
  const review={chartNumber:1,interval:"5m",candles:state.candles,executions:state.executions};
  w.fetch=async(path:any)=>Response.json(String(path).includes("/trades/")?review:String(path).includes("?offset=")?[state]:state);
  const wait=async(fn:()=>boolean)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}assert.fail("UI state did not update");};
  const calls=()=> (w as any).chartCalls as {data:any;key:string;position:any}[];
  const click=(id:string)=> (d.getElementById(id) as HTMLButtonElement).click();
  try{
    w.eval(bundle.outputFiles[0].text);
    await wait(()=>!!calls()?.length);
    assert.equal(calls()[0].key,"one:1");
    assert.equal(d.querySelectorAll("#trade-rows tr").length,1);
    (d.querySelector("#trade-rows button") as HTMLButtonElement).click();
    await wait(()=>calls().at(-1)?.key==="one:trade:7");
    assert.match(d.getElementById("chart-title")!.textContent!,/Trade 01/);
    assert.equal(d.getElementById("live-details")!.hidden,true);
    const count=calls().length;
    state.revision++;state.balance=5025;
    click("refresh");
    await wait(()=>d.getElementById("metrics")!.textContent!.includes("5,025"));
    assert.equal(calls().length,count,"refresh must not replace the historical chart");
    click("back-live");
    assert.equal(calls().at(-1)?.key,"one:1");
    assert.equal(d.getElementById("live-details")!.hidden,false);
    w.localStorage.setItem("pa-settings",JSON.stringify({theme:"light"}));
    w.dispatchEvent(new w.StorageEvent("storage",{key:"pa-settings"}));
    assert.equal((w as any).chartTheme,"light");
    assert.equal(d.documentElement.dataset.theme,"light");
  }finally{w.close();}
});
