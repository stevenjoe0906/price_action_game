import { zlibSync } from "fflate";
import { calculateEMA } from "../lib/indicators";
import type { Session } from "./session";

// Lightweight PNG encoder portable to Node and Workers. No browser or native libraries.
function crc32(bytes: Uint8Array) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return ~crc >>> 0;
}
const encode = (n:number) => new Uint8Array([n>>>24,n>>>16,n>>>8,n].map(x=>x&255));
function concat(...arrays:Uint8Array[]) {
  const b=new Uint8Array(arrays.reduce((n,a)=>n+a.length,0));let offset=0;
  for(const a of arrays){b.set(a,offset);offset+=a.length;}return b;
}
function chunk(type:string,data:Uint8Array) {
  const body=concat(new TextEncoder().encode(type),data);
  return concat(encode(data.length),body,encode(crc32(body)));
}
export function chartPng(s:Session,count=100) {
  const width=960,height=480, pixels=new Uint8Array((width*3+1)*height);
  const rows=s.visible.slice(-count), ema=calculateEMA(s.visible).slice(-rows.length);
  const min=Math.min(...rows.map(b=>b.low)),max=Math.max(...rows.map(b=>b.high));
  const pad=Math.max((max-min)*.05,0.001),lo=min-pad,hi=max+pad;
  const px=(i:number)=>Math.round(20+(width-40)*(i+.5)/rows.length);
  const py=(v:number)=>Math.round(15+(height-30)*(hi-v)/(hi-lo));
  const pixel=(x:number,y:number,color:number[])=>{if(x>=0&&x<width&&y>=0&&y<height){const i=y*(width*3+1)+1+3*x;pixels.set(color,i);}};
  const line=(x1:number,y1:number,x2:number,y2:number,c:number[])=> {
    const n=Math.max(Math.abs(x2-x1),Math.abs(y2-y1),1);
    for(let i=0;i<=n;i++)pixel(Math.round(x1+(x2-x1)*i/n),Math.round(y1+(y2-y1)*i/n),c);
  };
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixel(x,y,[15,20,29]);
  for(let i=0;i<6;i++)line(0,Math.round((height-1)*i/5),width-1,Math.round((height-1)*i/5),[44,54,67]);
  for(let i=1;i<ema.length;i++)line(px(i-1),py(ema[i-1].value),px(i),py(ema[i].value),[240,179,73]);
  const half=Math.max(1,Math.floor((width-40)/rows.length*.31));
  rows.forEach((b,i)=>{
    const x=px(i),c=b.close>=b.open?[43,193,144]:[242,91,100];
    line(x,py(b.high),x,py(b.low),c);
    const y1=py(Math.max(b.open,b.close)),y2=py(Math.min(b.open,b.close));
    for(let y=y1;y<=y2;y++)line(x-half,y,x+half,y,c);
  });
  const png=concat(new Uint8Array([137,80,78,71,13,10,26,10]),
    chunk("IHDR",concat(encode(width),encode(height),new Uint8Array([8,2,0,0,0]))),
    chunk("IDAT",zlibSync(pixels)),chunk("IEND",new Uint8Array()));
  let binary="";for(let i=0;i<png.length;i+=8192)binary+=String.fromCharCode(...png.subarray(i,i+8192));
  return {data:btoa(binary),min:lo,max:hi,candles:rows.length};
}
