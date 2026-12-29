import { GameService, state, statistics } from "./session";
import { mcpRequest } from "./protocol";
export async function apiRequest(request:Request,service:GameService,owner:string|null,discoveryAllowed=false) {
  const p=new URL(request.url).pathname;
  if(p==="/mcp")return mcpRequest(request,service,owner,discoveryAllowed);
  if(p==="/healthz")return Response.json({status:"ok"});
  if(p.startsWith("/api/ai/")){
    if(!owner)return new Response("Authentication required",{status:401});
    if(request.method!=="GET")return new Response("Method not allowed",{status:405});
    try{
      const data=p==="/api/ai/games"?(await service.store.list(owner)).map(statistics):
        p.startsWith("/api/ai/games/")?state(await service.get(owner,decodeURIComponent(p.slice("/api/ai/games/".length))),150):null;
      return data===null?new Response("Not found",{status:404}):Response.json(data,{headers:{"cache-control":"no-store"}});
    }catch{return new Response("Game not found",{status:404});}
  }
  return new Response("Not found",{status:404});
}
