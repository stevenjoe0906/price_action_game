import {
  advance, canRefreshChart, cancelOrder, closePosition, createGame, equity,
  finishChart, finishGame, margin, modifyProtection, refreshChart, submitOrder, unrealized,
  type Candle, type Game, type OrderInput
} from "../lib/engine";
import { DEFAULT_CHALLENGE, drawdownFloor, profitTarget, type GameMode } from "../lib/challenge";
import { calculateEMA, calculateMACD, calculateRSI } from "../lib/indicators";
import { randomSession, futureCandles, restoreSeedSession, pinChartEnd, seconds, INTERVALS, MARKET_SYMBOLS,
  type MarketSession, type Interval, type MarketSymbol } from "../lib/market";

import { attachChallengeSeed, decodeChallengeSeed, verifySeedCandles, type ChallengeSeed } from "../lib/challenge-seed";
import { chartExecutions, combineEvents, eventOf, hasLegacyReview, legacyReview, revealedBars, reviewFocus, type ChartEvent, type ReviewIndex } from "./review";

export type Session = {
  id: string; revision: number; game: Game; market: MarketSession;
  visible: Candle[]; buffer: Candle[]; chartNumber: number; updated: number; review?: ReviewIndex;
};
export interface SessionStore {
  get(owner: string, id: string): Promise<Session | null>;
  list(owner: string, offset?:number, limit?:number): Promise<Session[]>;
  create(owner: string, session: Session, event?: ChartEvent): Promise<void>;
  save(owner: string, session: Session, expectedRevision: number, events?: ChartEvent[]): Promise<boolean>;
  chartEvents(owner: string, id: string, chartNumber: number, revision: number): Promise<ChartEvent[]>;
}
export interface ReplaySource {
  start(interval: Interval, preferredSymbol?: MarketSymbol): Promise<MarketSession>;
  future(market: MarketSession, cursor: number): Promise<Candle[]>;
  restore?(seed: ChallengeSeed): Promise<MarketSession>;
}
export const marketReplay: ReplaySource = {
  start: (interval, symbol) => randomSession(interval, undefined, symbol),
  future: futureCandles,
  restore: restoreSeedSession,
};

export type Args = Record<string, unknown>;
export function numeric(args: Args, key: string, fallback?: number): number {
  const v = args[key] ?? fallback;
  if (typeof v !== "number" || !Number.isFinite(v)) throw Error(`${key} must be a finite number.`);
  return v;
}
const integer = (a: Args, key: string, min: number, max: number, fallback: number) => {
  const n = numeric(a,key,fallback);
  if (!Number.isInteger(n) || n < min || n > max) throw Error(`${key} must be an integer from ${min} to ${max}.`);
  return n;
};
const string = (a: Args, key: string) => {
  if (typeof a[key] !== "string" || !a[key]) throw Error(`${key} is required.`);
  return a[key] as string;
};
export const MAX_COMMENT_LENGTH = 1000;
function decisionComment(a: Args, required: true): string;
function decisionComment(a: Args, required?: false): string | undefined;
function decisionComment(a: Args, required = false) {
  const value = a.comment;
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || !value.trim() || value.length > MAX_COMMENT_LENGTH)
    throw Error(`comment must be a non-empty decision summary of at most ${MAX_COMMENT_LENGTH} characters.`);
  return value.trim();
}
const nullable = (a: Args, key: string, fallback: number | null = null) =>
  a[key] === null ? null : a[key] === undefined ? fallback : numeric(a, key);
function pick<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) throw Error(`Invalid ${label}.`);
  return value as T;
}
const sourceOf = (m: MarketSession) => ({ symbol: m.symbol ?? "BTCUSDT", factor: m.factor, interval: m.interval });
function saveMarket(m: MarketSession): MarketSession { return {...m, candles: []}; }

// MCP output omits raw dates, symbol, normalization factor and future candles.
// An optional shareable seed encodes the chart configuration (not an anti-cheat secret).
// Relative bar indexes are safe to expose even on a refreshed chart.
export function statistics(s: Session) {
  const g = s.game, wins=g.trades.filter(t=>t.net>0), losses=g.trades.filter(t=>t.net<0);
  const grossProfit=wins.reduce((sum,t)=>sum+t.net,0), grossLoss=-losses.reduce((sum,t)=>sum+t.net,0);
  return { gameId:s.id, mode:g.mode, status:g.status, outcome:g.outcome ?? null,
    startingBalance:g.startingBalance, balance:g.balance, equity:equity(g),
    net:g.balance-g.startingBalance, fees:g.fees, totalTrades:g.trades.length,
    wins:wins.length, losses:losses.length, winRate:g.trades.length ? wins.length/g.trades.length : null,
    netWinningTrades:grossProfit, netLosingTrades:grossLoss, profitFactor:grossLoss>0?grossProfit/grossLoss:null,
    maxEquityDrawdown:g.maxEquityDrawdown??null, chartNumber:s.chartNumber,
    tradeLimit:g.tradeLimit??null, challenge:g.challenge??null,
    ...(g.seed ? {seed:g.seed, seeded:!!g.seeded, chartSeeds:g.chartSeeds} : {}) };
}
export const safeTrade = (t: Game["trades"][number]) => {
  const {source,opened,closed,...result}=t;
  return result;
};
export function state(s: Session, candleCount=100) {
  const g=s.game, visible=s.visible, latest=visible.at(-1)!;
  const ema=calculateEMA(visible), macd=calculateMACD(visible), rsi=calculateRSI(visible);
  const firstBar=g.bars-visible.length+1;
  return { ...statistics(s), revision:s.revision, interval:s.market.interval,
    lastPrice:g.last, barsAdvanced:g.bars, normalizedPrices:true,
    position:g.position ? (({opened,...p})=>p)(g.position) : null,
    pendingOrders:g.orders, margin:margin(g), unrealized:unrealized(g),
    challengeFloor:g.challenge?drawdownFloor(g.challenge):null,
    targetBalance:g.challenge?profitTarget(g.challenge):null,
    notice:g.notice, latest:{open:latest.open,high:latest.high,low:latest.low,close:latest.close},
    candles:visible.slice(-candleCount).map((b,i)=>({
      bar:firstBar+visible.length-Math.min(visible.length,candleCount)+i,
      open:b.open, high:b.high, low:b.low, close:b.close,
      ema20:ema[visible.length-Math.min(visible.length,candleCount)+i].value,
    })),
    indicators:{ema20:ema.at(-1)?.value,macd:macd.at(-1) ? {macd:macd.at(-1)!.macd,signal:macd.at(-1)!.signal,histogram:macd.at(-1)!.histogram}:null,rsi14:rsi.at(-1)?.value??null}
  };
}

/** The monitor is read-only and uses the same restricted normalized data. */
export function monitorState(s:Session) {
  return {
    ...state(s,2000), executions:chartExecutions(s),
    trades:s.game.trades.map((t,i)=>({...safeTrade(t),number:i+1,
      chartAvailable:!!s.review?.trades[String(t.id)] || hasLegacyReview(s,t)}))
  };
}

export class GameService {
  constructor(public readonly store: SessionStore, private readonly replay: ReplaySource=marketReplay) {}
  async get(owner:string,id:string) {
    const s=await this.store.get(owner,id);
    if(!s) throw Error("Game not found.");
    return s;
  }
  async tradeChart(owner:string,id:string,tradeId:number) {
    const s=await this.get(owner,id),trade=s.game.trades.find(t=>t.id===tradeId);
    if(!trade) return null;
    const ref=s.review?.trades[String(tradeId)];
    if(!ref)return legacyReview(s,trade);
    // All events are committed only after reveal. Never read market data or
    // the hidden replay buffer here, and keep each replay's normalization separate.
    const events=await this.store.chartEvents(owner,id,ref.chartNumber,s.revision);
    const chart=combineEvents(events);
    return chart && {...chart,focus:reviewFocus(events,ref,trade)};
  }
  async start(owner:string,a:Args) {
    const mode=pick(a.mode??"challenge",["classic","challenge"] as const,"game mode") as GameMode;
    const seed=a.seed === undefined ? undefined : decodeChallengeSeed(a.seed);
    if(seed && mode !== "challenge") throw Error("Seeds are only supported in Challenge mode.");
    const interval=seed?.interval ?? pick(a.interval??"5m",INTERVALS,"interval");
    const symbol=seed?.symbol ?? (a.symbol===undefined?undefined:pick(a.symbol,MARKET_SYMBOLS,"symbol"));
    const startingBalance=seed?.challenge.startingBalance ?? numeric(a,"startingBalance",mode==="challenge"?DEFAULT_CHALLENGE.startingBalance:10000);
    const challenge=seed?.challenge ?? (mode==="challenge"?{startingBalance,
      maxDrawdownPercent:numeric(a,"maxDrawdownPercent",3),targetProfitPercent:numeric(a,"targetProfitPercent",10)}:undefined);
    const tradeLimit=integer(a,"tradeLimit",5,100,30);
    // Validate settings before external requests.
    createGame(100, 0, startingBalance, undefined, challenge, tradeLimit);
    if(seed && !this.replay.restore) throw Error("Shared historical charts are unavailable.");
    let m=seed ? await this.replay.restore!(seed) : await this.replay.start(interval,symbol);
    if(seed) verifySeedCandles(seed,m);
    if(challenge) m=pinChartEnd(m);
    const last=m.candles.at(-1);
    if (!last || m.candles.length<500) throw Error("Not enough historical candles.");
    const game=attachChallengeSeed(createGame(last.close,last.time,startingBalance,sourceOf(m),challenge,tradeLimit),m,seed?(a.seed as string).trim():undefined);
    const s:Session={id:crypto.randomUUID(),revision:0,game,
      market:saveMarket(m),visible:m.candles,buffer:[],chartNumber:1,updated:Date.now(),review:{fillStart:0,trades:{}}};
    await this.store.create(owner,s,eventOf(s,revealedBars(s),[])); return state(s);
  }
  async mutate(owner:string,a:Args,fn:(s:Session)=>Promise<void>|void) {
    const id=string(a,"gameId"), s=await this.get(owner,id);
    const revision=s.revision;
    // Optional stale-decision guard; updates always use compare-and-swap.
    if(a.revision!==undefined && numeric(a,"revision")!==revision) throw Error("Game changed. Read the current state before retrying.");
    const events:ChartEvent[]=[];
    const previousChart=s.chartNumber, previousBar=s.game.bars;
    const previousFills=s.game.fills.length, previousTrades=s.game.trades.length;
    if(!s.review) {
      // Upgrade existing games lazily: archive the known current chart, without
      // guessing which replay old, untagged execution timestamps belonged to.
      s.review={fillStart:s.chartNumber===1?0:previousFills,trades:{}};
      events.push(eventOf(s,revealedBars(s),chartExecutions(s)));
      for(const trade of s.game.trades) {
        if(!hasLegacyReview(s,trade))continue;
        const i=s.visible.findIndex(c=>c.time===trade.closed);
        const j=s.visible.findIndex(c=>c.time===trade.opened);
        const first=s.game.bars-s.visible.length+1;
        s.review.trades[String(trade.id)]={chartNumber:s.chartNumber,revision,
          endBar:first+i,startBar:first+j};
      }
    }
    await fn(s);
    s.revision++; s.updated=Date.now();
    const refreshed=s.chartNumber!==previousChart;
    if(refreshed) s.review.fillStart=previousFills;
    const newBars=revealedBars(s).filter(b=>refreshed||b.bar>previousBar);
    const newFills=refreshed?[]:chartExecutions(s,previousFills);
    for(const trade of s.game.trades.slice(previousTrades)) {
      const j=s.visible.findIndex(c=>c.time===trade.opened);
      const i=s.visible.findIndex(c=>c.time===trade.closed);
      const first=s.game.bars-s.visible.length+1;
      s.review.trades[String(trade.id)]={chartNumber:s.chartNumber,revision:s.revision,
        ...(i>=0?{endBar:first+i}:{}),...(j>=0?{startBar:first+j}:{})};
    }
    if(refreshed||newBars.length||newFills.length||s.game.trades.length>previousTrades)
      events.push(eventOf(s,newBars,newFills));
    s.review.writeId=crypto.randomUUID();
    if(!(await this.store.save(owner,s,revision,events))) throw Error("Concurrent update; read the current state before retrying.");
    return state(s);
  }
  async run(owner:string,name:string,a:Args):Promise<unknown> {
    if(name==="start_game") return this.start(owner,a);
    if(name==="list_games") return (await this.store.list(owner)).map(statistics);
    if(name==="get_game_state"||name==="resume_game") return state(await this.get(owner,string(a,"gameId")),integer(a,"candleCount",1,500,100));
    if(name==="get_statistics") return statistics(await this.get(owner,string(a,"gameId")));
    if(name==="get_trade_history") {
      const s=await this.get(owner,string(a,"gameId"));
      const offset=integer(a,"offset",0,100000,0), limit=integer(a,"limit",1,100,30);
      return {gameId:s.id,total:s.game.trades.length,trades:s.game.trades.slice(offset,offset+limit).map(safeTrade)};
    }
    return this.mutate(owner,a,async s=>{
      const g=s.game;
      if(name==="refresh_chart") {
        if(g.seeded) throw Error("Refresh is disabled for seeded challenges.");
        if(!canRefreshChart(g)) throw Error("Close positions and cancel pending orders before refreshing.");
        let m=await this.replay.start(pick(a.interval??s.market.interval,INTERVALS,"interval"),a.symbol===undefined?undefined:pick(a.symbol,MARKET_SYMBOLS,"symbol"));
        if(g.challenge) m=pinChartEnd(m);
        const last=m.candles.at(-1);
        if(!last||m.candles.length<500) throw Error("Not enough historical candles.");
        s.game=attachChallengeSeed(refreshChart(g,last.close,last.time,sourceOf(m)),m);s.market=saveMarket(m);s.visible=m.candles;s.buffer=[];s.chartNumber++;return;
      }
      if(name==="finish_game") {if(g.status==="finished") throw Error("Game already finished.");s.game=finishGame(g);s.buffer=[];return;}
      if(g.status!=="active") throw Error("Game chart is not active. Refresh an ended chart or start a new game.");
      switch(name) {
        case "place_order": {
          const type=pick(a.type??"market",["market","limit","stop","stop-limit"] as const,"order type");
          const input:OrderInput={side:pick(a.side,["long","short"] as const,"side"),type,entry:type==="market"?g.last:numeric(a,"entry"),
            sl:nullable(a,"stopLoss"),tp:nullable(a,"takeProfit"),risk:numeric(a,"riskPercent",0.5),leverage:numeric(a,"leverage",10),
            comment:decisionComment(a,true)};
          if(type==="stop-limit")input.limit=numeric(a,"limit");
          if(a.marginPercent!==undefined)input.marginPercent=numeric(a,"marginPercent");
          if(input.sl===null && a.marginPercent===undefined) throw Error("Set stopLoss or explicitly provide marginPercent for an unprotected order.");
          s.game=submitOrder(g,input);return;
        }
        case "modify_protection": {
          if(!g.position)throw Error("No open position.");
          s.game=modifyProtection(g,nullable(a,"stopLoss",g.position.sl),nullable(a,"takeProfit",g.position.tp),decisionComment(a));return;
        }
        case "cancel_order": {
          const id=integer(a,"orderId",1,Number.MAX_SAFE_INTEGER,0);
          if(!g.orders.some(o=>o.id===id))throw Error("Pending order not found.");
          s.game=cancelOrder(g,id);return;
        }
        case "close_position":
          if(!g.position)throw Error("No open position.");
          s.game=closePosition(g,numeric(a,"fraction",1),decisionComment(a));return;
        case "next_bar": case "advance_until": {
          const count=name==="next_bar"?1:integer(a,"maxBars",1,20,10);
          const level=a.priceLevel===undefined?null:numeric(a,"priceLevel");
          if(level!==null&&level<=0)throw Error("priceLevel must be positive.");
          for(let i=0;i<count && s.game.status==="active";i++){
            if(!s.buffer.length) s.buffer=(await this.replay.future(s.market,s.game.time)).slice(0,1000);
            const candle=s.buffer.shift();
            if(!candle){s.game=finishChart(s.game);break;}
            const old=s.game;
            // Do not advance past an execution or a user-specified price level.
            s.game=advance(old,candle);s.visible.push(candle);
            // Keep enough visible history for indicator warmup and bounded durable storage.
            if(s.visible.length>2000)s.visible=s.visible.slice(-2000);
            const duration=seconds(s.market.interval);
            const end=s.market.endTime??Math.floor(Date.now()/(duration*1000))*duration-duration;
            if(s.game.status==="active" && candle.time>=end)s.game=finishChart(s.game);
            if(old.fills.length!==s.game.fills.length || old.orders.length!==s.game.orders.length ||
              old.orders.some((o,j)=>o.triggered!==s.game.orders[j]?.triggered) ||
              (level!==null && candle.low<=level && candle.high>=level))break;
          }
          return;
        }
        default: throw Error("Unknown tool.");
      }
    });
  }
}
