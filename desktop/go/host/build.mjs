import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, mkdtempSync, rmSync, unlinkSync} from "node:fs";
import {dirname, isAbsolute, join, resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {solverNotices} from "./solver-notices.mjs";
import {bundlePolicyWriter} from "./policy-writer.mjs";
import {productVersion} from "../launcher/identity.mjs";

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,"../../..");
const [out,modules,payload,pin,mode,core,...extra]=process.argv.slice(2);
const product=mode==="--product", checkOnly=mode==="--solver-check";
const full=product||checkOnly;
process.chdir(root);
if(extra.length || (product ? !core || !isAbsolute(core) : core!==undefined) || (mode!==undefined&&!full) || !out || !modules || Boolean(payload)!==Boolean(pin))
  throw Error("Usage: node build.mjs OUT NODE_MODULES [PAYLOAD COMPACT_SHA256 [--product CORE_REPO | --solver-check]]");
if(full && (!payload || !isAbsolute(out) || !isAbsolute(modules) || !isAbsolute(payload)))
  throw Error("Product builds require absolute paths and the reviewed engine seed");
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:4<<20,windowsHide:true});
const version=product?productVersion(JSON.parse(git("show","HEAD:package.json")).version):undefined;
if(product && (git("status","--porcelain").trim() || JSON.parse(readFileSync("package.json","utf8")).version!==version))
  throw Error("Use a clean DesktopV1 product revision");
const stage=payload?await import("./stage-policy.mjs"):null;
const solver=full?await stage.stageProductSolver(root,out,payload,pin):null;
if (full) {
  const {stageSixmax}=await import("./stage-sixmax.mjs");
  solver.sixmax=stageSixmax(root,out);
}
if (product) {
  solver.paired = JSON.parse(execFileSync(process.execPath,
    [join(root, "scripts/stage-node-lock.mjs"), core, out], { encoding:"utf8", windowsHide:true }));
}
const compact=solver?.compact??stage?.stagePolicy(root,out,payload,pin)??null;
if(compact)process.env.VITE_COMPACT_TRIAL="1";
else delete process.env.VITE_COMPACT_TRIAL;

// Resolve existing dependencies without installing or writing to the shared node_modules.
const require=createRequire(join(modules,"../package.json"));
const {build:bundle}=require("esbuild");
const {build}=await import(pathToFileURL(require.resolve("vite")));
const notices=solverNotices();
const scratch=join(here,"build");
mkdirSync(scratch,{recursive:true});
const ui=mkdtempSync(join(scratch,"ui-"));
const dist=join(out,"dist");
function copy(name,dest){
  mkdirSync(dirname(join(dest,name)),{recursive:true});
  copyFileSync(join(root,name),join(dest,name));
}
const link=join(ui,"node_modules");
let linked=false;
try {
  symlinkSync(modules,link,"junction");
  linked=true;
  const sources=git("ls-files","-z","--","src","contracts","engines/policy-core","runtime/research/model-ranges.ts","runtime/research/line.ts","public","index.html","vite.config.ts","package.json","tsconfig.json","tsconfig.app.json");
  for(const name of sources.split("\0").filter(Boolean)) copy(name,ui);
  const {default:config}=await import(pathToFileURL(join(ui,"vite.config.ts")));
  await build({...config,root:ui,envDir:false,configFile:false,cacheDir:join(ui,"cache"),logLevel:"error",
    plugins:[...config.plugins,...(full?[notices.plugin,{
      name:"product-compact-ui",
      configResolved({env}) {
        if(!env.PROD || env.VITE_COMPACT_TRIAL!=="1")throw Error("Compact product UI disabled");
      },
    }]:[])],
    build:{...config.build,outDir:dist,emptyOutDir:false}});
} finally {
  if(linked)unlinkSync(link);
  rmSync(ui,{recursive:true,force:true,maxRetries:3});
}
copy("runtime/game/practice-rules.py",out);
const index=join(dist,"index.html");
const html=readFileSync(index,"utf8");
if(!html.includes("<head>")) throw Error("Missing product entry");
writeFileSync(index,html.replace("<head>",'<head><script src="/host.js"></script>'));
copyFileSync(join(here,"host.js"),join(dist,"host.js"));

// The isolated check exports the product implementation for local requests.
// It cannot launch as a host (no runtime.mjs, listener, or launch script).
const input=checkOnly?{stdin:{contents:[
  'export { goSolverOptions } from "./runtime/go-solver.ts"',
  'export { startRuntime } from "./runtime/server.ts"',
  'export { Rules } from "./runtime/game/rules.ts"',
  'export { botCatalog } from "./runtime/bots/registry.ts"',
  'export { storageIntentForMode } from "./contracts/solver/storage-target.ts"',
].join(";\n"),resolveDir:root,loader:"ts"}}:{entryPoints:["runtime/go-host-entry.ts"]};
const writer=await bundlePolicyWriter(bundle,root);
const node=await bundle({...input,bundle:true,platform:"node",format:"esm",target:"node24",metafile:full,
  define:{__GO_HOST_COMPACT__:JSON.stringify(compact),__GO_HOST_PRODUCT__:JSON.stringify(product),
    __GO_HOST_SIXMAX__:JSON.stringify(full),
    __GO_POLICY_WRITER__:JSON.stringify(writer.url)},
  nodePaths:[modules],outfile:join(out,checkOnly?"solver-check.mjs":"runtime.mjs"),
  banner:{js:'import {createRequire} from "node:module";const require=createRequire(import.meta.url);'}});
if(full)Object.assign(node.metafile.inputs,writer.inputs);
if (product) {
  const cli = await bundle({
    entryPoints: ["runtime/agent/cli.ts"], bundle: true, platform: "node",
    format: "cjs", target: "node24", metafile: true, nodePaths: [modules],
    outfile: join(out, "research.cjs"),
  });
  Object.assign(node.metafile.inputs, cli.metafile.inputs);
  const skill = git("ls-files", "-z", "--", "skills/asksolver-research");
  if (!skill.split("\0").includes("skills/asksolver-research/SKILL.md")) throw Error("Missing research skill");
  for (const name of skill.split("\0").filter(Boolean)) copy(name, out);
  copy("INSTALL-AGENT.md",out);
}
const buildInfo=JSON.parse(readFileSync(join(dist,"build.json"),"utf8"));
if(full){
  const inputs=Object.values(node.metafile.outputs).flatMap(output=>Object.keys(output.inputs));
  if(!inputs.includes("runtime/go-solver.ts")||inputs.some(name=>name.includes("engines/postflop/")))
    throw Error("Missing product solver integration or unexpected legacy implementation");
  if(buildInfo.productCommit!==git("rev-parse","HEAD").trim() || buildInfo.uiTree!==git("rev-parse","HEAD:src").trim() ||
     product && (buildInfo.dirty!==false||buildInfo.productVersion!==version))
    throw Error("Product UI build identity mismatch");
  const dependencies=notices.finish(root,out,node,buildInfo,solver);
  const receipt={mode:product?"product":"solver-check",build:buildInfo,solver,dependencies};
  writeFileSync(join(out,"solver-build.json"),JSON.stringify(receipt,null,2),{flag:"wx"});
  console.log(JSON.stringify(receipt));
}else{
  for(const name of ["components.lock.json","engines/bot/source.json","config/practical-policy.json","config/solver-policy.json","engines/rules/helper.py","LICENSE"])copy(name,out);
  copyFileSync(process.execPath,join(out,"node.exe"));
  if(existsSync(join(dirname(process.execPath),"LICENSE")))copyFileSync(join(dirname(process.execPath),"LICENSE"),join(out,"NODE-LICENSE.txt"));
  copyFileSync(join(here,"Run.cmd"),join(out,"Run.cmd"));
  console.log("Local development only",buildInfo);
}
