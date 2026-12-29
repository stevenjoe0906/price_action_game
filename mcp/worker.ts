import { configureArchiveFetch } from "../lib/market";
import { remoteArchive } from "./archive";
import { D1Store, type Database } from "./d1";
import { GameService } from "./session";
import { apiRequest } from "./http";
// Generated from the exact Next.js static export; no separate frontend.
import { assets } from "../.generated/assets";
configureArchiveFetch(remoteArchive);
export default {
  async fetch(request:Request,env:{DB:Database}) {
    const p=new URL(request.url).pathname;
    // Sites verifies the caller before forwarding requests and injects its scoped identity.
    if(p==="/mcp" || p==="/healthz" || p.startsWith("/api/ai/")) {
      const owner=request.headers.get("oai-authenticated-user-id");
      return apiRequest(request,new GameService(new D1Store(env.DB)),owner,true);
    }
    if(p.startsWith("/data/")) {
      try{return await remoteArchive(p);}catch{return new Response("Historical archive temporarily unavailable",{status:503});}
    }
    if(request.method!=="GET"&&request.method!=="HEAD")return new Response("Method not allowed",{status:405});
    const key=p==="/"?"/index.html":p;
    const asset=assets[key];
    if(!asset)return new Response("Not found",{status:404});
    const bytes=Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0));
    return new Response(request.method==="HEAD"?null:bytes,{headers:{"content-type":asset[0],"cache-control":p.startsWith("/_next/static/")?"public, max-age=31536000, immutable":"no-cache","x-content-type-options":"nosniff"}});
  }
};
