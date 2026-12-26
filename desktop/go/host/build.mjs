import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {copyFileSync, existsSync, mkdirSync,readFileSync, writeFileSync, symlinkSync, mkdtempSync} from "node:fs";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,"../../..");
const [out,modules,payload,pin]=process.argv.slice(2);
process.chdir(root);
if(Boolean(payload)!==Boolean(pin)) throw Error("Pass both the Policy payload and reviewed digest");
const compact=payload?(await import("./stage-policy.mjs")).stagePolicy(root,out,payload,pin):null;
if(compact)process.env.VITE_COMPACT_TRIAL="1";
else delete process.env.VITE_COMPACT_TRIAL;
// Resolve existing dependencies without installing or writing to the shared node_modules.
const require=createRequire(join(modules,"../package.json"));
const {build:bundle}=require("esbuild");
const {build}=await import(pathToFileURL(require.resolve("vite")));
const scratch=join(here,"build");
mkdirSync(scratch,{recursive:true});
const ui=mkdtempSync(join(scratch,"ui-"));
symlinkSync(modules,join(ui,"node_modules"),"junction");
const sources=execFileSync("git",["ls-files","-z","--","src","contracts","engines/policy-core","runtime/research/model-ranges.ts","runtime/research/line.ts","public","index.html","vite.config.ts","package.json","tsconfig.json","tsconfig.app.json"],{encoding:"utf8",maxBuffer:4<<20});
function copy(name,dest){
  mkdirSync(dirname(join(dest,name)),{recursive:true});
  copyFileSync(join(root,name),join(dest,name));
}
for(const name of sources.split("\0").filter(Boolean)) copy(name,ui);
const {default:config}=await import(pathToFileURL(join(ui,"vite.config.ts")));
const dist=join(out,"dist");
await build({...config,root:ui,envDir:false,configFile:false,cacheDir:join(ui,"cache"),logLevel:"error",
  build:{...config.build,outDir:dist,emptyOutDir:false}});
const index=join(dist,"index.html");
const html=readFileSync(index,"utf8");
if(!html.includes("<head>")) throw Error("Missing product entry");
writeFileSync(index,html.replace("<head>",'<head><script src="/host.js"></script>'));
copyFileSync(join(here,"host.js"),join(dist,"host.js"));
await bundle({entryPoints:["runtime/go-host-entry.ts"],bundle:true,platform:"node",format:"esm",target:"node24",
  define:{__GO_HOST_COMPACT__:JSON.stringify(compact)},
  nodePaths:[modules],outfile:join(out,"runtime.mjs"),banner:{js:'import {createRequire} from "node:module";const require=createRequire(import.meta.url);'}});
for(const name of ["components.lock.json","engines/bot/source.json","config/practical-policy.json","config/solver-policy.json","engines/rules/helper.py","LICENSE"]) copy(name,out);
copyFileSync(process.execPath,join(out,"node.exe"));
if(existsSync(join(dirname(process.execPath),"LICENSE"))) copyFileSync(join(dirname(process.execPath),"LICENSE"),join(out,"NODE-LICENSE.txt"));
copyFileSync(join(here,"Run.cmd"),join(out,"Run.cmd"));
console.log("Local development only",JSON.parse(readFileSync(join(dist,"build.json"),"utf8")));
