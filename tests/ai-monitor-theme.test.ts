import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { executionMarkers } from "../lib/ai-review-markers";
import { CHART_THEMES } from "../lib/theme";

const html = readFileSync(new URL("../public/ai.html", import.meta.url), "utf8");
function monitor(saved: string | null) {
  const dom = new JSDOM(html, {
    url: "https://game.test/ai.html",
    runScripts: "dangerously",
    beforeParse(window) {if (saved !== null) window.localStorage.setItem("pa-settings", saved);},
  });
  const window = dom.window,root=window.document.documentElement;
  const color=(name:string)=>window.getComputedStyle(root).getPropertyValue(name).trim();
  return {dom,window,root,color};
}
test("AI monitor uses the saved light theme before the first paint",()=>{
  const {dom,window,root,color}=monitor(JSON.stringify({theme:"light"}));
  try{
    assert.equal(root.dataset.theme,"light");
    assert.equal(window.getComputedStyle(root).colorScheme,"light");
    assert.equal(color("--panel"),"#fff");
    assert.equal(color("--chart"),"#fff");
    assert.equal(color("--green"),"#168368");
    assert.equal(color("--red"),"#c74752");
    window.localStorage.setItem("pa-settings",JSON.stringify({theme:"dark"}));
    window.eval("syncTheme()");
    assert.equal(root.dataset.theme,"dark");
    assert.equal(color("--chart"),"#0d131e");
  }finally{dom.window.close();}
});
test("AI monitor defaults to dark for missing or corrupt preferences",()=>{
  for(const saved of [null,"{broken",JSON.stringify({theme:"invalid"})]){
    const {dom,root}=monitor(saved);
    try{assert.equal(root.dataset.theme,"dark");}finally{dom.window.close();}
  }
});
test("execution marks are chronological, use actual fill prices, and match the chart theme",()=>{
  const fills=[
    {bar:3,side:"short" as const,price:101.23456,qty:0.5,fee:.1,action:"Take profit"},
    {bar:0,side:"long" as const,price:100.04,qty:0.5,fee:.1,action:"Entry"}
  ];
  for(const theme of ["dark","light"] as const){
    const markers=executionMarkers(fills,theme);
    assert.deepEqual(markers.map(m=>[m.text,m.position,m.color]),[
      ["B 100.0400","belowBar",CHART_THEMES[theme].up],
      ["S 101.2346","aboveBar",CHART_THEMES[theme].down]
    ]);
    assert.ok(Number(markers[0].time)<Number(markers[1].time));
  }
});
