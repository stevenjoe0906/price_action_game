import {
  createChart, createSeriesMarkers, CandlestickSeries, LineSeries, ColorType, CrosshairMode, LineStyle,
  type IChartApi, type ISeriesApi, type IPriceLine, type ISeriesMarkersPluginApi, type Time
} from "lightweight-charts";
import { followsLatest, keepLatestPriceVisible, tradeFocusRange } from "../lib/chart-price-follow";
import type { ReviewChart } from "../mcp/review";
import { CHART_THEMES, type Theme } from "../lib/theme";

import { executionMarkers, toReviewTime as toTime, fromReviewTime as fromTime } from "../lib/ai-review-markers";
type Protection={entry:number;sl:number|null;tp:number|null};
export class MonitorChart {
  private chart:IChartApi;
  private series:ISeriesApi<"Candlestick">;
  private ema:ISeriesApi<"Line">;
  private markers:ISeriesMarkersPluginApi<Time>;
  private lines:IPriceLine[]=[];
  private key="";
  private first=0;
  private count=0;
  private theme:Theme;
  private data:ReviewChart|null=null;
  private position:Protection|null=null;
  constructor(container:HTMLElement,theme:Theme) {
    this.theme=theme;
    const p=CHART_THEMES[theme];
    this.chart=createChart(container,{
      autoSize:true,layout:{background:{type:ColorType.Solid,color:p.background},textColor:p.text,fontSize:12},
      grid:{vertLines:{color:p.grid},horzLines:{color:p.grid}},
      crosshair:{mode:CrosshairMode.Normal},
      rightPriceScale:{borderColor:p.border,scaleMargins:{top:.15,bottom:.15}},
      timeScale:{borderColor:p.border,rightOffset:5,barSpacing:9,minBarSpacing:.01,
        tickMarkFormatter:(time:Time)=>String(fromTime(time)),timeVisible:true,secondsVisible:false},
      localization:{timeFormatter:(time:Time)=>"Bar "+fromTime(time)},
    });
    this.series=this.chart.addSeries(CandlestickSeries,{
      upColor:p.up,downColor:p.down,borderVisible:false,wickUpColor:p.up,wickDownColor:p.down,
      priceFormat:{type:"price",precision:4,minMove:.0001},
    });
    this.ema=this.chart.addSeries(LineSeries,{color:p.ema,lineWidth:1,priceLineVisible:false,lastValueVisible:false});
    this.markers=createSeriesMarkers(this.series,[]);
  }
  setTheme(theme:Theme) {
    this.theme=theme;
    const p=CHART_THEMES[theme];
    this.chart.applyOptions({
      layout:{background:{type:ColorType.Solid,color:p.background},textColor:p.text},
      grid:{vertLines:{color:p.grid},horzLines:{color:p.grid}},
      rightPriceScale:{borderColor:p.border},timeScale:{borderColor:p.border},
    });
    this.series.applyOptions({upColor:p.up,downColor:p.down,wickUpColor:p.up,wickDownColor:p.down});
    this.ema.applyOptions({color:p.ema});
    this.markers.setMarkers(executionMarkers(this.data?.executions??[],theme));
    this.setProtection(this.position);
  }
  setData(data:ReviewChart,key:string,position:Protection|null=null) {
    const same=key===this.key, time=this.chart.timeScale(), oldRange=time.getVisibleLogicalRange();
    const follow=followsLatest(oldRange,this.count);
    const previousLast=this.data?.candles.at(-1)?.bar;
    const newFirst=data.candles[0]?.bar??0,shift=newFirst-this.first;
    this.data=data;this.key=key;this.first=newFirst;this.count=data.candles.length;
    this.series.setData(data.candles.map(({bar,open,high,low,close})=>({time:toTime(bar),open,high,low,close})));
    this.ema.setData(data.candles.map(({bar,ema20})=>({time:toTime(bar),value:ema20})));
    const known=new Set(data.candles.map(c=>c.bar));
    this.markers.setMarkers(executionMarkers((data.executions??[]).filter(f=>known.has(f.bar)),this.theme));
    this.setProtection(position);
    if(!this.count)return;
    if(!same||!oldRange)this.latest();
    else if(follow) {
      const width=oldRange.to-oldRange.from;
      time.setVisibleLogicalRange({from:Math.max(-2,this.count+3-width),to:this.count+3});
    } else time.setVisibleLogicalRange({from:oldRange.from-shift,to:oldRange.to-shift});
    const last=data.candles.at(-1);
    if(same&&follow&&last&&last.bar!==previousLast)
      keepLatestPriceVisible(this.chart,this.series,last,true);
  }
  private setProtection(position:Protection|null) {
    this.position=position;
    for(const line of this.lines)this.series.removePriceLine(line);
    this.lines=[];
    if(!position)return;
    const p=CHART_THEMES[this.theme];
    for(const [name,value,color] of [["Entry",position.entry,p.text],["SL",position.sl,p.down],["TP",position.tp,p.up]] as const) {
      if(value===null||!Number.isFinite(value))continue;
      this.lines.push(this.series.createPriceLine({price:value,color,lineWidth:1,lineStyle:LineStyle.Dashed,title:name,axisLabelVisible:true}));
    }
  }
  autoScale(){this.chart.priceScale("right").applyOptions({autoScale:true});}
  fit(){this.chart.timeScale().fitContent();this.autoScale();}
  latest(){if(this.count){this.chart.timeScale().setVisibleLogicalRange({from:Math.max(-1,this.count-150),to:this.count+4});this.autoScale();}}
  focus(startBar:number,endBar:number){
    if(!this.count)return;
    this.chart.timeScale().setVisibleLogicalRange(tradeFocusRange(this.first,this.count,startBar,endBar));
    this.autoScale();
  }
  destroy(){this.chart.remove();}
}
