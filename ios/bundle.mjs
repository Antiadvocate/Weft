import { build } from "vite";
import { build as bundle } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";

// Single classic script: no module CORS or dynamic imports from file://.
// The browser distribution retains its regular lazy chunks and source maps.
const dir = "build/Payload/Weft.app";
await build({build:{
  outDir:dir+"/www", sourcemap:false, modulePreload:false,
  rollupOptions:{output:{inlineDynamicImports:true, format:"iife", name:"Weft"}}
}});
const entry = dir+"/www/index.html";
const html = (await readFile(entry,"utf8"))
  .replace('type="module" crossorigin', 'defer')
  .replaceAll(' crossorigin ', ' ')
  .replace(/<link [^>]*href="https:\/\/fonts\.[^>]+>/g,"");
if (!html.includes("<script defer") || html.includes('type="module"')) throw Error("Unexpected Vite HTML");
await writeFile(entry,html);
await bundle({entryPoints:["ios/engine.js"], bundle:true, format:"iife",
  target:"safari17", outfile:dir+"/engine.js", minify:true});
