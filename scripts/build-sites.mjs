import { readdir, readFile, mkdir, writeFile, rm, cp } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
const assets={};
const types={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".txt":"text/plain; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".webmanifest":"application/manifest+json",".woff2":"font/woff2",".ico":"image/x-icon"};
async function walk(dir){
  for(const e of await readdir(dir,{withFileTypes:true})){
    const p=path.join(dir,e.name);
    if(e.isDirectory()){if(p!=="out/data")await walk(p);continue;}
    if(e.name===".gitkeep")continue;
    assets["/"+path.relative("out",p).split(path.sep).join("/")]=[types[path.extname(p)]??"application/octet-stream",(await readFile(p)).toString("base64")];
  }
}
await walk("out");
await mkdir(".generated",{recursive:true});
await writeFile(".generated/assets.ts","export const assets: Record<string,[string,string]> = "+JSON.stringify(assets)+";\n");
await rm("dist",{recursive:true,force:true});
await mkdir("dist/server",{recursive:true});
await mkdir("dist/.openai",{recursive:true});
await build({entryPoints:["mcp/worker.ts"],outfile:"dist/server/index.js",platform:"browser",format:"esm",bundle:true,minify:true,target:"es2022"});
await cp(".openai/hosting.json","dist/.openai/hosting.json");
console.log("Site Worker built with "+Object.keys(assets).length+" identical frontend assets.");
