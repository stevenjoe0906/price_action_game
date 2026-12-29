import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { configureArchiveFetch } from "../lib/market";
import { remoteArchive } from "./archive";
import { SqliteStore } from "./sqlite";
import { GameService } from "./session";
import { apiRequest } from "./http";
const token=process.env.MCP_TOKEN;
if(!token || token.length<32)throw Error("Configure MCP_TOKEN (at least 32 characters) before starting.");
const port=Number(process.env.MCP_PORT??3004);
const data=process.env.MCP_DATA_DIR??"./mcp-data";
mkdirSync(data,{recursive:true});
const service=new GameService(new SqliteStore(data+"/games.sqlite"));
const origin=process.env.MARKET_DATA_ORIGIN;
configureArchiveFetch(async path=>{
  if(origin) {try {const r=await fetch(new URL(path,origin),{signal:AbortSignal.timeout(25000)});if(r.ok)return r;}catch{}}
  return remoteArchive(path);
});
function authorized(header:string|null) {
  const a=Buffer.from(header??""),b=Buffer.from("Bearer "+token);
  return a.length===b.length && timingSafeEqual(a,b);
}
createServer(async(req,res)=>{
  try{
    const path=req.url??"/";
    // Bind behind the reverse proxy; no token or incoming identity is trusted except MCP_TOKEN.
    const headers=new Headers();
    for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(", "):v);
    const parts:Buffer[]=[];let size=0;
    for await(const b of req){size+=b.length;if(size>64000){res.writeHead(413);res.end();return;}parts.push(b);}
    const request=new Request("http://localhost"+path,{method:req.method,headers,body:parts.length?new Uint8Array(Buffer.concat(parts)):undefined});
    // Browser-originated MCP POST requests are not allowed with a foreign Origin.
    const callerOrigin=headers.get("origin");
    if(callerOrigin && process.env.MCP_ALLOWED_ORIGIN && callerOrigin!==process.env.MCP_ALLOWED_ORIGIN){res.writeHead(403);res.end();return;}
    const r=await apiRequest(request,service,authorized(headers.get("authorization"))?"operator":null);
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  }catch{res.writeHead(500);res.end("Internal server error");}
}).listen(port,"0.0.0.0",()=>console.log("MCP server listening on "+port));
