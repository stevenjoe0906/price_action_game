import type { monitorState, statistics } from "../mcp/session";
import type { ReviewChart } from "../mcp/review";
import type { Theme } from "../lib/theme";
import { MonitorChart } from "./ai-monitor-chart";

type Session=ReturnType<typeof monitorState>;
type Summary=ReturnType<typeof statistics>;
type Trade=Session["trades"][number];
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const money=(n:number)=>n.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2});
const fmt=(n:number|null|undefined)=>n==null?"—":n.toFixed(4);
const theme=():Theme=>document.documentElement.dataset.theme==="light"?"light":"dark";
// Poll one active game independently of the more expensive paginated list.
const LIVE_POLL_MS=1000, LIST_POLL_MS=6000;
let token="",selected:string|null=null,current:Session|null=null,listLoading=false,page=0;
let detailGeneration:number|null=null;
let chart:MonitorChart|null=null,review:ReviewChart|null=null,reviewTrade:Trade|null=null,reviewRequest=0;
let generation=0,renderedRevision=-1,reviewRevision=-1,reviewPending=false;
class ApiError extends Error {constructor(public status:number,message:string){super(message);}}
function get<T>(path:string):Promise<T>;
function get<T>(path:string,allowUnchanged:true):Promise<T|null>;
async function get<T>(path:string,allowUnchanged=false):Promise<T|null>{
  const res=await fetch(path,{headers:token?{Authorization:"Bearer "+token}:{},cache:"no-store"});
  if(allowUnchanged&&res.status===204)return null;
  if(!res.ok) throw new ApiError(res.status,res.status===401?"Authentication required.":res.status===404?
    (path==="/api/ai/games?offset=0"?"MCP service unavailable. Enable the MCP Docker profile or open the hosted Site.":"Chart or game unavailable."):"Request failed ("+res.status+").");
  return res.json();
}
function metric(label:string,value:string|number,cls=""){
  const node=document.createElement("div");node.className="metric";
  const l=document.createElement("span"),b=document.createElement("b");l.textContent=label;b.textContent=String(value);b.className=cls;node.append(l,b);return node;
}
function status(text:string){$("message").textContent=text;}
function title(text:string){$("chart-title").textContent=text;}
function showLive(){
  reviewRequest++;review=null;reviewTrade=null;reviewPending=false;reviewRevision=-1;
  $("chart-message").textContent="";
  $("review-info").hidden=true;$("back-live").hidden=true;$("live-details").hidden=false;
  title("Revealed market");renderLive(true);
  for(const row of $("trade-rows").querySelectorAll("tr"))row.removeAttribute("aria-current");
}
function getChart(){
  if(!chart)chart=new MonitorChart($("chart"),theme());
  return chart;
}
function renderLive(force=false){
  if(!current||review||(!force&&renderedRevision===current.revision))return;
  const s=current;renderedRevision=s.revision;
  title("Revealed market · "+s.interval+" · Chart "+s.chartNumber);
  $("price").textContent="Price "+fmt(s.lastPrice)+" · EMA "+fmt(s.indicators.ema20);
  getChart().setData(s,s.gameId+":"+s.chartNumber,s.position);
}
function cell(row:HTMLTableRowElement,value:string,cls=""){
  const td=row.insertCell();td.textContent=value;td.className=cls;return td;
}
function commentCell(row:HTMLTableRowElement,trade:Trade) {
  const td=row.insertCell();td.className="decision-cell";
  if(!trade.decisions?.length){td.textContent="—";td.classList.add("muted");return;}
  for(const decision of trade.decisions){
    const item=document.createElement("div"),label=document.createElement("span"),comment=document.createElement("div");
    item.className="decision";label.className="decision-label";
    label.textContent=decision.action+" · Bar "+decision.bar+
      (decision.executionBar!==undefined?" · Filled at "+decision.executionBar:"");
    comment.className="decision-text";comment.textContent=decision.comment;
    item.append(label,comment);td.append(item);
  }
}
function renderTrades(trades:Trade[]=[]){
  const body=$<HTMLTableSectionElement>("trade-rows");
  body.replaceChildren();
  $("trades-empty").hidden=trades.length>0;
  $("trade-table").hidden=trades.length===0;
  for(const t of [...trades].reverse()){
    const row=body.insertRow();
    if(reviewTrade?.id===t.id)row.setAttribute("aria-current","true");
    cell(row,String(t.number).padStart(2,"0"));
    cell(row,t.side==="long"?"Long":"Short");
    cell(row,fmt(t.entry));cell(row,fmt(t.exit));cell(row,t.plannedRatio==null?"—":t.plannedRatio.toFixed(2));cell(row,money(t.fees));
    cell(row,money(t.net),t.net>=0?"positive":"negative");cell(row,t.reason);
    const td=row.insertCell(),button=document.createElement("button");
    button.type="button";button.textContent=t.chartAvailable?"View chart":"Unavailable";
    button.disabled=!t.chartAvailable;button.setAttribute("aria-label","View chart for trade "+t.number);
    button.onclick=()=>void reviewTradeChart(t);td.append(button);
    commentCell(row,t);
  }
}
async function reviewTradeChart(t:Trade,focus=true){
  if(!selected)return;
  const id=selected,req=++reviewRequest,requestedRevision=current?.revision??-1;
  reviewPending=true;
  if(focus)$("chart-message").textContent="Loading replay chart…";
  try{
    const data=await get<ReviewChart>("/api/ai/games/"+encodeURIComponent(id)+"/trades/"+t.id+"/chart");
    if(req!==reviewRequest||id!==selected)return;
    review=data;reviewTrade=t;reviewRevision=requestedRevision;
    title("Trade "+String(t.number).padStart(2,"0")+" · "+(t.side==="long"?"Long":"Short")+" · "+data.interval+" · Chart "+data.chartNumber);
    $("price").textContent="Exit "+fmt(t.exit);
    $("chart-message").textContent="";
    $("review-info").hidden=false;$("review-info").textContent=money(t.net)+" net P&L · "+t.reason+" · Entire revealed replay";
    $("live-details").hidden=true;$("back-live").hidden=false;
    getChart().setData(data,id+":review:"+data.chartNumber);
    if(focus&&data.focus)getChart().focus(data.focus.startBar,data.focus.endBar);
    renderTrades(current?.trades);
    if(focus&&!isExpanded())$("chart-section").scrollIntoView?.({behavior:"smooth",block:"start"});
  }catch(e){if(req===reviewRequest&&focus)$("chart-message").textContent=e instanceof Error?e.message:"Unable to load chart.";}
  finally{if(req===reviewRequest)reviewPending=false;}
}
async function detail(id:string,gen:number){
  const previousRevision=current?.revision;
  const path="/api/ai/games/"+encodeURIComponent(id)+(previousRevision===undefined?"":"?sinceRevision="+previousRevision);
  const s=await get<Session>(path,true);
  if(selected!==id||gen!==generation)return;
  // Unchanged sessions need no chart data, chart redraw, or DOM rebuild.
  if(!s||s.revision===current?.revision){
    if(current)refreshReview(current.chartNumber);
    return;
  }
  const previousChart=current?.chartNumber;
  current=s;$("empty").hidden=true;$("detail").hidden=false;
  $("title").textContent=(s.mode==="challenge"?"Challenge":"Classic")+" · "+s.interval;
  $("status").textContent=s.outcome||s.status;
  $("metrics").replaceChildren(
    metric("Balance",money(s.balance)),metric("Equity",money(s.equity)),metric("Net P&L",money(s.net),s.net>=0?"positive":"negative"),
    metric("Fees",money(s.fees)),metric("Completed trades",s.totalTrades),metric("Win rate",s.winRate==null?"—":(s.winRate*100).toFixed(1)+"%"),
    metric("Drawdown",s.maxEquityDrawdown==null?"—":s.maxEquityDrawdown.toFixed(2)+"%"),metric("Bars advanced",s.barsAdvanced)
  );
  $("position").textContent=s.position?JSON.stringify(s.position,null,2):"No open position";
  $("orders").textContent=s.pendingOrders.length?JSON.stringify(s.pendingOrders,null,2):"No pending orders";
  renderTrades(s.trades);renderLive();
  // Refresh only the currently evolving replay. setData keeps the user's
  // viewport, while a deliberate View chart click focuses a trade again.
  refreshReview(previousChart);
}
function refreshReview(previousChart?:number){
  if(current&&review&&reviewTrade&&!reviewPending&&reviewRevision!==current.revision&&
      (review.chartNumber===current.chartNumber||review.chartNumber===previousChart))
    void reviewTradeChart(reviewTrade,false);
}
function reportError(e:unknown){
  status(e instanceof Error?e.message:"Unable to load sessions.");
  $("auth").hidden=!(e instanceof ApiError&&e.status===401);
}
async function refreshDetail(){
  const id=selected,gen=generation;
  if(!id||detailGeneration===gen)return;
  detailGeneration=gen;
  try{await detail(id,gen);}
  catch(e){if(gen===generation)reportError(e);}
  finally{if(detailGeneration===gen)detailGeneration=null;}
}
function select(id:string|null){
  if(id===selected)return;
  selected=id;generation++;reviewRequest++;current=null;review=null;reviewTrade=null;renderedRevision=-1;reviewRevision=-1;reviewPending=false;
  setExpanded(false);
  $("back-live").hidden=true;$("review-info").hidden=true;$("live-details").hidden=false;$("chart-message").textContent="";
  // Keep the chart instance; its next distinct key resets the viewport.
  $("detail").hidden=true;$("empty").hidden=false;
  $("empty").textContent=id?"Loading session…":"Start a simulated game through the Price Action Game MCP plugin, then select that session here.";
  for(const button of $("games").querySelectorAll<HTMLButtonElement>("button.game"))
    button.setAttribute("aria-current",String(button.dataset.gameId===id));
  if(id)void refreshDetail();
}
async function refreshGames(){
  if(listLoading)return;listLoading=true;
  const requestPage=page;
  try {
    const games=await get<Summary[]>("/api/ai/games?offset="+(requestPage*50));
    if(requestPage!==page)return;
    $("auth").hidden=true;status(games.length?"":"No AI sessions on this page.");
    if(!games.some(g=>g.gameId===selected))select(games[0]?.gameId??null);
    $("games").replaceChildren();
    for(const g of games){
      const b=document.createElement("button"),strong=document.createElement("strong"),small=document.createElement("span");
      b.className="game";b.dataset.gameId=g.gameId;b.setAttribute("aria-current",String(g.gameId===selected));
      strong.textContent=(g.mode==="challenge"?"Challenge":"Classic")+" · "+(g.outcome||g.status);
      small.className="muted";small.textContent=money(g.net)+" · "+g.totalTrades+" trades";
      b.append(strong,small);b.onclick=()=>select(g.gameId);$("games").append(b);
    }
    $("pagination").hidden=page===0&&games.length<50;
    $<HTMLButtonElement>("previous-page").disabled=page===0;
    $<HTMLButtonElement>("next-page").disabled=games.length<50;
    $("page-number").textContent=String(page+1);
  }catch(e){reportError(e);}
  finally{listLoading=false;if(requestPage!==page)void refreshGames();}
}
function refresh(){void refreshDetail();void refreshGames();}
$("refresh").onclick=()=>void refresh();
$("auth").onsubmit=e=>{e.preventDefault();token=$<HTMLInputElement>("token").value;$<HTMLInputElement>("token").value="";void refresh();};
$("previous-page").onclick=()=>{if(page>0){page--;void refresh();}};
$("next-page").onclick=()=>{page++;void refresh();};
function isExpanded(){return $("chart-section").classList.contains("is-fullscreen");}
function setExpanded(expanded:boolean){
  $("chart-section").classList.toggle("is-fullscreen",expanded);
  document.body.classList.toggle("chart-fullscreen",expanded);
  const button=$<HTMLButtonElement>("fullscreen");
  button.textContent=expanded?"Exit fullscreen":"Fullscreen";
  button.setAttribute("aria-pressed",String(expanded));
}
$("back-live").onclick=showLive;$("fit").onclick=()=>chart?.fit();$("latest").onclick=()=>chart?.latest();
$("auto-scale").onclick=()=>chart?.autoScale();
$("fullscreen").onclick=()=>setExpanded(!isExpanded());
addEventListener("keydown",e=>{if(e.key==="Escape"&&isExpanded()){e.preventDefault();setExpanded(false);$("fullscreen").focus();}});
addEventListener("storage",e=>{if(e.key==="pa-settings"||e.key===null){syncTheme();chart?.setTheme(theme());}});
addEventListener("pageshow",()=>{syncTheme();chart?.setTheme(theme());});
declare function syncTheme():void;
refresh();
setInterval(()=>{
  if(!document.hidden&&$("auth").hidden&&(!current||current.status==="active"))void refreshDetail();
},LIVE_POLL_MS);
setInterval(()=>{
  if(document.hidden)return;
  void refreshGames();
  if(current&&current.status!=="active")void refreshDetail();
},LIST_POLL_MS);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
