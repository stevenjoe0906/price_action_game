import { build } from "esbuild";
await build({
  entryPoints:["components/ai-monitor.ts"],outfile:"public/ai-monitor.js",
  bundle:true,format:"iife",platform:"browser",target:"es2022",minify:true,legalComments:"linked"
});
