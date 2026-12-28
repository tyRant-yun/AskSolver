import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
const root = fileURLToPath(new URL("./", import.meta.url));
const samples = resolve(root, "../../site/samples");
const index = readFileSync(resolve(samples, "index.json"));
const catalog=JSON.parse(index.toString("utf8")) as {cases:Record<string,{paths:Record<string,{file:string}>}>};
const exported=["index.json",...Object.entries(catalog.cases).flatMap(([id,c])=>[id+".input.json",...[...new Set(Object.values(c.paths).map(p=>id+"-"+p.file+".json"))]])];
if(exported.some(name=>!/^[a-z0-9.-]+\.json$/.test(name)))throw Error("Unexpected public sample name");
export default defineConfig({
  root, base:"./",publicDir:false,
  define:{__SAMPLE_INDEX_SHA__: JSON.stringify(createHash("sha256").update(index).digest("hex"))},
  plugins:[react(),{name:"fixed-study-data", generateBundle(){
    for (const name of exported) this.emitFile({type:"asset",fileName:"samples/"+name,source:readFileSync(resolve(samples,name))});
  }}],
  build:{outDir:resolve(root,"../../.artifacts/react-playground-dist"),emptyOutDir:true},
});
