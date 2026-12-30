import { GameService, monitorState, statistics } from "./session";
import { mcpRequest } from "./protocol";
export async function apiRequest(request:Request,service:GameService,owner:string|null,discoveryAllowed=false) {
  const url=new URL(request.url),p=url.pathname;
  if(p==="/mcp")return mcpRequest(request,service,owner,discoveryAllowed);
  if(p==="/healthz")return Response.json({status:"ok"});
  if(p.startsWith("/api/ai/")){
    if(!owner)return new Response("Authentication required",{status:401});
    if(request.method!=="GET")return new Response("Method not allowed",{status:405});
    try{
      let data:unknown=null;
      if(p==="/api/ai/games") {
        const offset=Number(url.searchParams.get("offset")??0);
        if(!Number.isSafeInteger(offset)||offset<0)return new Response("Invalid offset",{status:400});
        data=(await service.store.list(owner,offset,50)).map(statistics);
      }
      else {
        const match=p.match(/^\/api\/ai\/games\/([^/]+)(?:\/trades\/(\d+)\/chart)?$/);
        if(match) {
          const id=decodeURIComponent(match[1]);
          if(match[2])data=await service.tradeChart(owner,id,Number(match[2]));
          else {
            const since=url.searchParams.get("sinceRevision");
            if(since!==null&&(!/^\d+$/.test(since)||!Number.isSafeInteger(Number(since))))
              return new Response("Invalid revision",{status:400});
            const session=await service.get(owner,id);
            // Authorization and ownership are checked before comparing revisions.
            // Returning no body avoids recomputing indicators and serializing candles.
            if(since!==null&&Number(since)===session.revision)
              return new Response(null,{status:204,headers:{"cache-control":"no-store"}});
            data=monitorState(session);
          }
        }
      }
      return data===null?new Response("Chart or game not found",{status:404}):Response.json(data,{headers:{"cache-control":"no-store"}});
    }catch(e){return e instanceof Error&&e.message==="Game not found."?new Response("Game not found",{status:404}):new Response("Could not load AI data",{status:500});}
  }
  return new Response("Not found",{status:404});
}
