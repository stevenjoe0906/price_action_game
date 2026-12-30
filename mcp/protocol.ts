import { GameService, MAX_COMMENT_LENGTH, numeric, state, type Args } from "./session";
import { chartPng } from "./chart";
import { MAX_SEED_LENGTH } from "../lib/challenge-seed";
import { INTERVALS, MARKET_SYMBOLS } from "../lib/market";

type Property = Record<string,unknown>;
const number=(description:string,extra:Property={})=>({type:"number",description,...extra});
const integer=(description:string,extra:Property={})=>({type:"integer",description,...extra});
const enumeration=(description:string,values:readonly string[])=>({type:"string",description,enum:values});
const nullable=(description:string)=>({type:["number","null"],description});
const gameId={type:"string",description:"Opaque ID returned by start_game or list_games."};
const revision=integer("Optional expected game revision for stale-decision protection.",{minimum:0});
const interval=enumeration("Historical chart timeframe.",INTERVALS);
const symbol=enumeration("Optional preferred asset; leave omitted for blind random replay.",MARKET_SYMBOLS);
const count=integer("Number of already revealed candles to return.",{minimum:1,maximum:500});
const comment=(description:string)=>({type:"string",description,minLength:1,maxLength:MAX_COMMENT_LENGTH});
const read={readOnlyHint:true,destructiveHint:false,openWorldHint:false};
const write={readOnlyHint:false,destructiveHint:false,openWorldHint:false};
function tool(name:string,description:string,properties:Record<string,Property>,required:string[],readonly=false) {
  return {name,description,inputSchema:{type:"object",properties,required,additionalProperties:false},annotations:readonly?read:write};
}
const mutation={gameId,revision};
export const tools=[
  tool("start_game","Start an independent simulated trading game with historical market data. Defaults: Challenge, $5,000, static 3% drawdown, 10% realized profit target, 5m. Prices normalized to 100. For a seeded Challenge, the seed restores the chart and overrides challenge settings; refresh is disabled. No real orders or money.",
    {mode:enumeration("Game mode.",["classic","challenge"]),seed:{type:"string",maxLength:MAX_SEED_LENGTH,description:"Optional encoded Challenge seed copied from the website or another game. Restores shared chart and challenge rules; personal order risk remains independent."},interval,symbol,startingBalance:integer("Simulated starting balance.",{minimum:10,maximum:100000}),
      maxDrawdownPercent:number("Static maximum drawdown percent.",{exclusiveMinimum:0,maximum:100}),targetProfitPercent:number("Realized profit target percent.",{exclusiveMinimum:0}),
      tradeLimit:integer("Completed trades required in Classic.",{minimum:5,maximum:100})},[]),
  tool("list_games","List your own saved simulated game sessions and performance.",{},[],true),
  tool("get_game_state","Read balance, equity, position, pending orders, indicators and revealed OHLC candles only. Bar IDs are relative; actual symbol/date and future data are hidden.",
    {gameId,candleCount:count},["gameId"],true),
  tool("resume_game","Recover a saved game, including current position and visible candles.",{gameId,candleCount:count},["gameId"],true),
  tool("get_chart","Return a PNG candle chart of revealed data only, with EMA20 (gold) and normalized price range.",{gameId,candleCount:integer("Visible candles",{minimum:10,maximum:200})},["gameId"],true),
  tool("next_bar","Reveal exactly one subsequent candle and apply fills, stops, liquidation and Challenge thresholds using the same engine as the human game.",mutation,["gameId"]),
  tool("advance_until","Reveal up to 20 bars, stopping immediately at an order/position execution, pending-order trigger, optional price level touch or terminal state. Never returns data beyond the stopping bar.",
    {...mutation,maxBars:integer("Maximum new bars.",{minimum:1,maximum:20}),priceLevel:number("Optional normalized price to stop at when touched.",{exclusiveMinimum:0})},["gameId"]),
  tool("place_order","Place a simulated market, limit, stop or stop-limit order. Risk sizing uses the same engine as the browser. Provide stopLoss or explicit marginPercent and a concise decision summary recorded when placing the order; all prices are normalized chart values.",
    {...mutation,side:enumeration("Position direction.",["long","short"]),type:enumeration("Order type.",["market","limit","stop","stop-limit"]),
      entry:number("Limit price or stop trigger; not needed for market."),limit:number("Limit following a stop-limit trigger."),
      stopLoss:nullable("Stop loss; null means none."),takeProfit:nullable("Take profit; null means none."),riskPercent:number("Percent of simulated balance risked relative to stop distance.",{exclusiveMinimum:0,maximum:100}),
      marginPercent:number("Required percent of balance allocated as margin when stopLoss is absent.",{exclusiveMinimum:0,maximum:100}),
      leverage:{type:"number",enum:[2,3,5,10],description:"Simulated leverage."},
      comment:comment("Required: brief price-action rationale based on revealed candles, including setup, entry and invalidation/stop placement. Summarize the decision, not private reasoning. Saved with the resulting trade.")},["gameId","side","comment"]),
  tool("modify_protection","Change stop loss or take profit on the open position. Omitted values remain unchanged; null removes the level.",
    {...mutation,stopLoss:nullable("New stop loss."),takeProfit:nullable("New take profit."),
      comment:comment("Briefly explain the new protection level or why the prior setup changed. Saved in the trade's decision history.")},["gameId"]),
  tool("cancel_order","Cancel one pending order without counting it as a completed trade.",{...mutation,orderId:integer("Pending order ID",{minimum:1})},["gameId","orderId"]),
  tool("close_position","Close all or a fraction of the open position at simulated market price. Provide a decision comment to explain a discretionary exit.",{...mutation,fraction:number("Fraction of position to close; default 1.",{exclusiveMinimum:0,maximum:1}),
    comment:comment("Brief price-action rationale for the full or partial exit, based on currently revealed candles.")},["gameId"]),
  tool("refresh_chart","Load a new blind historical chart in the same game. Requires no position or pending orders. Not available for seeded challenges. Preserves balance and trade history.",{...mutation,interval,symbol},["gameId"]),
  tool("get_trade_history","Review completed trade cycles, including gross P&L, fees, net P&L, recorded exit reason, AI decision comments and planned reward-risk. Date and instrument are hidden.",
    {gameId,offset:integer("Pagination offset",{minimum:0}),limit:integer("Maximum trades",{minimum:1,maximum:100})},["gameId"],true),
  tool("get_statistics","Read realized results, equity, fees, win rate, drawdown and challenge outcome.",{gameId},["gameId"],true),
  tool("finish_game","End a game deliberately. Settle at visible price and record an unfinished challenge as abandoned.",mutation,["gameId"])
];
const protocols=["2026-07-28","2025-11-25","2025-06-18","2025-03-26"];
const json=(id:unknown,result:unknown)=>Response.json({jsonrpc:"2.0",id,result},{headers:{"cache-control":"no-store"}});
const error=(id:unknown,code:number,message:string)=>Response.json({jsonrpc:"2.0",id,error:{code,message}},{headers:{"cache-control":"no-store"}});
const result=(data:unknown)=>({content:[{type:"text",text:JSON.stringify(data)}]});
export async function mcpRequest(request:Request,service:GameService,owner:string|null,discoveryAllowed=false) {
  if(request.method!=="POST") return new Response("Method not allowed",{status:405,headers:{Allow:"POST"}});
  let rpc:{id?:unknown;jsonrpc?:string;method?:string;params?:{name?:string;arguments?:Args;protocolVersion?:string}};
  try {
    const raw=await request.text();
    if(raw.length>64000)return new Response("Request too large",{status:413});
    rpc=JSON.parse(raw);
    if(!rpc||Array.isArray(rpc)||rpc.jsonrpc!=="2.0"||typeof rpc.method!=="string")return error(null,-32600,"Invalid request");
  } catch{return error(null,-32700,"Invalid JSON");}
  if(!owner&&!discoveryAllowed)return new Response("Authentication required",{status:401,headers:{"WWW-Authenticate":"Bearer"}});
  const id=rpc.id??null;
  if(rpc.method==="server/discover")return json(id,{supportedVersions:["2026-07-28"],capabilities:{tools:{}}});
  if(rpc.method==="initialize")return json(id,{protocolVersion:protocols.includes(rpc.params?.protocolVersion??"")?rpc.params!.protocolVersion:protocols[1],capabilities:{tools:{}},serverInfo:{name:"price-action-game",version:"1.0.0"},instructions:"Historical trading simulator. All orders are simulated; no real funds. Visible chart prices are normalized. Supply an optional seed to start_game to reproduce a shared Challenge; never inspect the encoded history to look ahead."});
  if(rpc.method==="notifications/initialized"||rpc.method==="notifications/cancelled")return new Response(null,{status:202});
  if(rpc.method==="ping")return json(id,{});
  if(rpc.method==="tools/list")return json(id,{tools});
  if(rpc.method!=="tools/call")return error(id,-32601,"Method not found");
  if(!owner)return new Response("Authentication required",{status:401});
  const name=rpc.params?.name, args=rpc.params?.arguments??{};
  try {
    const def=tools.find(t=>t.name===name);
    if(!def||typeof name!=="string")throw Error("Unknown tool.");
    if(!args||typeof args!=="object"||Array.isArray(args))throw Error("Arguments must be an object.");
    for(const key of Object.keys(args))if(!Object.hasOwn(def.inputSchema.properties,key))throw Error(`Unexpected argument: ${key}`);
    for(const key of def.inputSchema.required)if(!Object.hasOwn(args,key))throw Error(`Missing argument: ${key}`);
    if(name==="get_chart") {
      const session=await service.get(owner,String(args.gameId)), n=numeric(args,"candleCount",100);
      if(!Number.isInteger(n)||n<10||n>200)throw Error("candleCount must be 10–200.");
      const chart=chartPng(session,n);
      return json(id,{content:[{type:"image",mimeType:"image/png",data:chart.data},
        {type:"text",text:JSON.stringify({priceRange:[chart.min,chart.max],candles:chart.candles,state:state(session,10)})}]});
    }
    return json(id,result(await service.run(owner,name,args)));
  } catch(e) {return json(id,{isError:true,content:[{type:"text",text:e instanceof Error?e.message:"Game operation failed."}]});}
}
