import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { build as bundleNode } from "esbuild";
import { build as bundleUi } from "vite";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

import {stageResident,stageStudy,stageEvaluation} from "./stage-resident.mjs";
import {packagedInstallGuide} from "./install-guide-version.mjs";
import {stageSourceNotices} from "./source-license.mjs";
const target=process.argv[2];
const original=process.argv[3]==="--original-product";
const gpuSource=original&&process.argv[4]==="--resident-source"?process.argv[5]:undefined;
const studySource=gpuSource||(original&&process.argv[4]==="--study-source"?process.argv[5]:undefined);
if(process.argv.length!==3 && !(process.argv.length===4&&original) && !(process.argv.length===6&&studySource)) throw Error("unexpected desktop payload flags");
if(!target || !isAbsolute(target)) throw Error("provide an absolute CPU payload folder");
const studyRoot=join(target,"study-runtime");
const python=process.env.RIVERLINE_TRIAL_PIN?join(target,"compact/python/python.exe"):"python";
if(studySource)stageStudy(studySource,studyRoot);
if(gpuSource)stageEvaluation(python,studyRoot);
// Storage capability probe requires the authenticated, compiled Study host.
const pin=gpuSource?stageResident(gpuSource,join(target,"gpu"),{python,studyRoot,payloadRoot:target}):null;
const bundled=new Set();
function record(input) {
  const normalized=resolve(input.replace(/^\u0000/,"").split("?")[0]).replaceAll("\\","/");
  const marker="/node_modules/", i=normalized.lastIndexOf(marker);
  if(i<0) return;
  const names=normalized.slice(i+marker.length).split("/");
  const count=names[0].startsWith("@")?2:1;
  const root=normalized.slice(0,i+marker.length)+names.slice(0,count).join("/");
  if(existsSync(join(root,"package.json"))) bundled.add(root);
}
await bundleUi({
  build:{outDir:join(target,"dist"),sourcemap:false},
  plugins:[{name:"collect-cpu-desktop-notices",generateBundle(_,output){
    for(const o of Object.values(output)) if(o.type==="chunk")
      for(const source of Object.keys(o.modules)) record(source);
  }}],
});
const node=await bundleNode({entryPoints:[original?"runtime/desktop-product-entry.ts":"runtime/desktop-cpu-entry.ts"],bundle:true,platform:"node",
  ...(original?{banner:{js:'import {createRequire as riverlineCreateRequire} from "node:module"; const require=riverlineCreateRequire(import.meta.url);'}}:null),
  define:{__COMPACT_TRIAL__:JSON.stringify(process.env.RIVERLINE_TRIAL_PIN ? JSON.parse(process.env.RIVERLINE_TRIAL_PIN):null),__RIVERLINE_RESIDENT_PIN__:JSON.stringify(pin),__RIVERLINE_STUDY__:JSON.stringify(!!studySource)},
  format:"esm",target:"node24",metafile:true,sourcemap:false,outfile:join(target,"server.mjs")});
for(const key of Object.keys(node.metafile.inputs)) {
  if(!original && (key==="runtime/service.ts" || key.startsWith("runtime/game/"))) throw Error("legacy service reached QA payload");
  if(original && /(^|\/)engines\/postflop\//.test(key)) throw Error("legacy solver payload included");
  record(key);
}
if(original && process.env.RIVERLINE_TRIAL_PIN){
  const agent=await bundleNode({entryPoints:["runtime/agent/cli.ts"],platform:"node",target:"node24",bundle:true,format:"cjs",
    metafile:true,outfile:join(target,"research.cjs")});
  for(const key of Object.keys(agent.metafile.inputs))record(key);
  // Distribute the same tracked files as the Skill release. Exclude local overrides.
  const files=execFileSync("git",["ls-files","-z","--","skills/asksolver-research"],{encoding:"utf8"}).split("\0").filter(Boolean);
  for(const name of ["SKILL.md","scripts/Find-AskSolver.ps1","references/build.md"])
    if(!files.includes("skills/asksolver-research/"+name)) throw Error("Missing research skill file "+name);
  for (const file of files) {
    const dest=join(target,file);
    mkdirSync(dirname(dest),{recursive:true});
    copyFileSync(resolve(file),dest);
  }
  const version=JSON.parse(readFileSync(resolve("package.json"),"utf8")).version;
  writeFileSync(join(target,"INSTALL-AGENT.md"),
    packagedInstallGuide(readFileSync(resolve("INSTALL-AGENT.md"),"utf8"),version),"utf8");
}
// Original runtime startup reads this public-in-repo catalog identity.
// Include policies needed by /play, never the local third-party dataset registry.
if(original){
  copyFileSync(resolve("components.lock.json"),join(target,"components.lock.json"));
  mkdirSync(join(target,"config"),{recursive:true});
  for(const name of ["practical-policy.json","solver-policy.json"])
    copyFileSync(resolve("config",name),join(target,"config",name));
  mkdirSync(join(target,"engines","bot"),{recursive:true});
  copyFileSync(resolve("engines/bot/source.json"),join(target,"engines","bot","source.json"));
  mkdirSync(join(target,"engines","rules"),{recursive:true});
  copyFileSync(resolve("engines/rules/helper.py"),join(target,"engines","rules","helper.py"));
}
if(original && process.env.RIVERLINE_TRIAL_PIN) stageSourceNotices(target);
if(!bundled.size) throw Error("no verified JavaScript dependency inventory");
const entries=[...bundled].map(root=>{
  const pkg=JSON.parse(readFileSync(join(root,"package.json"),"utf8"));
  const names=readdirSync(root).filter(x=>/^(license|licence|licensing|notice|copying)(\.|$)/i.test(x)).sort();
  if(!names.length) throw Error("missing bundled JavaScript notice for "+pkg.name);
  return {package:pkg.name,version:pkg.version,license:pkg.license,
    notes:names.map(n=>({file:n,text:readFileSync(join(root,n),"utf8").trim()}))};
}).sort((a,b)=>a.package.localeCompare(b.package));
const notice=["AskSolver CPU workbench — bundled JavaScript dependency notices",
  "Node and WebView2 SDK notices are included in separate files.",...entries.map(e=>
    "\n=== "+e.package+" "+e.version+" ("+e.license+") ===\n"+e.notes.map(n=>n.file+"\n"+n.text).join("\n\n"))].join("\n");
writeFileSync(join(target,"JAVASCRIPT-NOTICES.txt"),notice,{flag:"wx"});
writeFileSync(join(target,"javascript-components.json"),JSON.stringify(entries.map(({notes,...e})=>e),null,2),{flag:"wx"});
