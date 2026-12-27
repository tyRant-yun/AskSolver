import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdirSync, mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {createHash} from "node:crypto";
import {requiredFieldChecks, verifyFieldEvidence, verifyPublishedNative, surfaces} from "../../scripts/field-acceptance.mjs";

const nativeFiles = [
  "desktop/go/host/product_windows.go", "desktop/go/host/native_windows.go",
  "desktop/go/host/native/window.cc", "desktop/go/launcher/main_windows.go",
];

// Synthetic Git objects and observations only. No field receipt is created outside the test directory.
function candidate(version, files) {
 const git=(...args)=>execFileSync("git",args,{encoding:"utf8"}).trim();
 git("init","--quiet");
 writeFileSync("package.json",JSON.stringify({version}));
 for (const file of ["src/test","desktop/IndependentCpuDesktop.cs",...files]) {
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,"fixture");
 }
 git("add","--","package.json","src","desktop");
 const tree=git("write-tree");
 return {
  head:git("-c","user.name=Field","-c","user.email=test@example.invalid","commit-tree",tree,"-m","fixture"),
  uiTree:git("rev-parse",tree+":src"),
 };
}

test("field contracts reject stale, missing, altered and observationally false evidence", async t => {
 const cwd=process.cwd();
 const dir=mkdtempSync(join(tmpdir(),"field-gate-test-")), file=join(dir,"evidence.json");
 try {
  process.chdir(dir);
  const {head}=candidate("0.3.9",[]), data="synthetic unit-test artifact, never field acceptance", digest=createHash("sha256").update(data).digest("hex");
  writeFileSync(join(dir,"run.log"),data);
  const fixture=(id,platform,values)=>({id,head,platform,artifacts:[{file:"run.log",sha256:digest}],...values});
  const home="https://tyrant-yun.github.io/AskSolver/";
  const site=fixture("LOC-SITE","windows-webview2",{handoffs:[home,home+"en/"],deniedLaunches:0,trustedClicks:2,routePreserved:true,draftPreserved:true});
  const artifact=(file,bytes)=>{writeFileSync(join(dir,file),bytes);return {file,sha256:createHash("sha256").update(bytes).digest("hex")};};
  site.trace="site.log";
  site.artifacts.push(artifact("site.log",["MESSAGE http://127.0.0.1:3000/solver/real asksolver-official-site:zh-CN","HANDOFF "+home,
    "MESSAGE http://127.0.0.1:3000/solver/real asksolver-official-site:en","HANDOFF "+home+"en/"].join("\n")));
  const persist=fixture("LOC-PERSIST","windows-desktop",{trace:"locale.json"});
  const stages=[{host:"A",before:"en",after:"zh-CN"},{host:"B",before:"zh-CN",after:"en"},{host:"A",before:"en",after:"en"},
   {qaThreadUiCulture:"zh-TW",before:"zh-CN"},{qaThreadUiCulture:"en-US",before:"en"}].map((s,i)=>({...s,origin:"http://127.0.0.1:"+(3000+i)}));
  const trace=stages=>JSON.stringify({stages,disk:{schema:"asksolver.ui-locale/1",locale:"en"},webView2:true});
  persist.artifacts.push(artifact("locale.json",trace(stages)));
  const draft=fixture("DRAFT-EMPTY","browser",{freshInputs:["","","",0,0],allowedAfterThreeFields:false,allowedAfterBothRanges:true,retiredLinkExpected:"retired-blank",retiredLinkActual:"retired-blank",restoreExpected:"old-study",restoreActual:"old-study"});
  const sections=Object.entries(surfaces).map(([section,names])=>fixture("LOC-"+section.toUpperCase(),"browser",{
    beforeFacts:"node+EV+actions",afterFacts:"node+EV+actions",screens:Object.fromEntries(names.map(name=>[name,{locale:"en",rendered:true,visibleTexts:5,accessibleLabels:1,untranslated:[],artifact:"run.log"}]))
  }));
  const required=["scripts/field-acceptance.mjs"];
  const all=[site,persist,draft,...sections];
  const run=(records,sha=head)=>{writeFileSync(file,JSON.stringify({version:1,head:sha,records}));return verifyFieldEvidence(required,head,file)};
  assert.equal(run(all).length,6);
  assert.deepEqual(requiredFieldChecks(["README.md","docs/guide.md"]),[]);
  assert.deepEqual(requiredFieldChecks(["desktop/IndependentCpuDesktop.cs"]),["LOC-SITE","LOC-PERSIST"]);
  assert.throws(()=>verifyFieldEvidence(required,head),/Missing field evidence/);
  assert.throws(()=>run(all,"b".repeat(40)),/HEAD/);
  assert.throws(()=>run(all.slice(1)),/LOC-SITE/);
  for(const [i,edit] of [
    [0,r=>r.handoffs.pop()], [0,r=>r.handoffs.push(home)], [0,r=>r.deniedLaunches++],
    [0,r=>r.platform="browser"], [1,r=>{const v=structuredClone(stages);v[1].before="en";r.trace="wrong-locale.json";r.artifacts.push(artifact(r.trace,trace(v)));}],[1,r=>{const v=structuredClone(stages);v[1].origin=v[0].origin;r.trace="same-port.json";r.artifacts.push(artifact(r.trace,trace(v)));}],
    [2,r=>r.freshInputs[3]=2],[2,r=>r.allowedAfterThreeFields=true],[2,r=>r.restoreActual="reset"],
    [3,r=>r.screens["new-study"].untranslated=["模型"]],[4,r=>delete r.screens.details],[4,r=>r.afterFacts="changed"],
    [5,r=>r.screens.memory.rendered=false],[5,r=>r.artifacts[0].sha256="0".repeat(64)],
  ]){
    const altered=structuredClone(all);edit(altered[i]);assert.throws(()=>run(altered),/LOC-|DRAFT-/);
  }
  // The WebView callback is deliberately insufficient at stable publication.
  run(all);
  await assert.rejects(verifyPublishedNative(required,head,file,join(dir,"run.log")), /Win64 release evidence/);
  const key=home+"en/";
  const published=(urls,transport="standard-exe")=>{
    const proof=artifact("package.json",JSON.stringify({head,exeSha256:digest,clickSource:transport,
      systemBrowserUrls:urls,session:"standard-exe",restartPreferencePreserved:true,
      fromOrigin:"http://127.0.0.1:5001",toOrigin:"http://127.0.0.1:5002"}));
    writeFileSync(file,JSON.stringify({version:1,head,records:all,release:{head,exeSha256:digest,trace:proof}}));
    return verifyPublishedNative(required,head,file,join(dir,"run.log"));
  };
  await assert.rejects(published([home,key],"intercepted-webview"),/real OS browser/);
  await assert.rejects(published([home]),/real OS browser/);
  assert.equal((await published([home,key])).length,6);
  await t.test("DesktopV1 binds the installed CEF processes, cold restarts, native decisions and release",()=>desktopV1(dir,[site,persist]));
 } finally {process.chdir(cwd);rmSync(dir,{recursive:true,force:true})}
});

async function desktopV1(dir,legacy) {
 const paths=["runtime/go-host-entry.ts"];
 const ids=["LOC-SITE","LOC-PERSIST"];
 for (const path of [...paths,...nativeFiles,"desktop/go/host/gateway.go","scripts/field-native-cef.mjs"])
  assert.deepEqual(requiredFieldChecks([path]),ids,path);
 assert.deepEqual(requiredFieldChecks(["desktop/go/host/native/actions.h"]),["LOC-SITE"]);
 assert.deepEqual(requiredFieldChecks(["desktop/go/host/native/window_test.go"]),[]);
 const {head,uiTree}=candidate("0.4.0",nativeFiles);
 const receipt=join(dir,"evidence.json"), exe=join(dir,"run.log");
 const hash=s=>createHash("sha256").update(s).digest("hex");
 const exeSha256=hash("synthetic unit-test artifact, never field acceptance");
 const home="https://tyrant-yun.github.io/AskSolver/";
 const launcher="AskSolver.exe", window="AskSolverWindow.exe", installer="AskSolver-0.4.0-win-x64.exe";
 const modules={"libcef.dll":hash("cef"),"AskSolverWindow.dll":hash("native")};
 const observe=(en,disk=true)=>({
  selected:en?"English (Preview)":"中文",study:en?"Study":"研究",
  disk:disk?{schema:"asksolver.ui-locale/1",locale:en?"en":"zh-CN"}:null,
 });
 const run=(i,profile,entry,initial,final)=>({
  build:{productVersion:"0.4.0",productCommit:head,uiTree,dirty:false,id:"2026-12-26T01:00:00.000Z"},
  entryPathSha256:hash(entry),dataPathSha256:hash(profile),exeSha256,zipSha256:hash("zip"),
  startedAt:new Date(Date.UTC(2026,11,26,4,i)).toISOString(),origin:"http://127.0.0.1:"+(4100+i),
  noAuthStatus:403,exitCode:0,remainingPids:[],debugPorts:[],webView2:[],
  processes:[
   {pid:10,ppid:1,name:entry,sha256:entry===installer?exeSha256:hash("starter")},
   {pid:20,ppid:10,name:launcher,sha256:hash("host")},
   {pid:30,ppid:20,name:"node.exe",sha256:hash("backend")},
   {pid:40,ppid:20,name:window,sha256:hash("window"),hwnd:123,visible:true,modules:{...modules}},
   {pid:50,ppid:40,name:window,sha256:hash("window"),type:"renderer"},
  ],
  intl:i===5?"en-US":"zh-CN",before:initial,after:final,
 });
 const empty=observe(false,false), zh=observe(false), en=observe(true), freshEn=observe(true,false);
 const persist=[run(1,"data",installer,empty,en),run(2,"data",launcher,en,zh),run(3,"data",installer,zh,zh),
   run(4,"zh",installer,empty,empty),run(5,"en",installer,freshEn,freshEn)];
 const click=(target,confirmed)=>{
  const page={route:"/solver/real",draftSha256:hash("nonempty draft")};
  return {before:page,after:{...page},brand:target===home?"打开 AskSolver 官网":"Open the AskSolver website",
    target,defaultButton:"no",choice:confirmed?"yes":"no",trusted:true,
    systemBrowserUrls:confirmed?[target]:[]};
 };
 const site={...run(0,"site",installer),clicks:[click(home,false),click(home+"en/",false)]};
 const denied={modules:{...modules},attempts:[
  {target:home,gesture:false,dialogs:[],systemBrowserUrls:[]},
  {target:home+"?x",gesture:true,dialogs:[],systemBrowserUrls:[]},
 ]};
 const release={head,exeSha256,session:"standard-exe",clickSource:"standard-exe",systemBrowserUrls:[home,home+"en/"],
   fromOrigin:persist[0].origin,toOrigin:persist[1].origin,restartPreferencePreserved:true,
   siteRun:{...run(6,"site",installer),clicks:[click(home,true),click(home+"en/",true)]}};
 function artifact(file,obj){
  const bytes=JSON.stringify(obj);
  writeFileSync(join(dir,file),bytes);
  return {file,sha256:hash(bytes)};
 }
 const record=(id,runs,negative)=>{
  const trace=id+".json";
  const observations=runs.map((r,i)=>artifact(id+i+".json",r));
  const index={schema:"asksolver.cef-field/1",runs:observations.map(r=>r.file)};
  if(negative){index.denied="negative.json";observations.push(artifact(index.denied,negative))}
  return {id,head,platform:"windows-nativecef",trace,artifacts:[...observations,artifact(trace,index)]};
 };
 const input={site,denied,persist,release};
 function save({site,denied,persist,release},records=[record(ids[0],[site],denied),record(ids[1],persist)]){
  writeFileSync(receipt,JSON.stringify({version:1,head,records,release:{head,exeSha256,trace:artifact("release.json",release)}}));
 }
 const verify=()=>verifyFieldEvidence(paths,head,receipt);
 const publish=()=>verifyPublishedNative(paths,head,receipt,exe);
 save(input,legacy.map(r=>({...r,head})));
 assert.throws(verify,/LOC-SITE/);
 save(input);
 assert.deepEqual(verify(),ids);
 assert.deepEqual(await publish(),ids);
 for(const edit of [
  v=>v.site.build.uiTree=head,v=>v.site.build.productCommit=uiTree,v=>v.site.build.dirty=true,
  v=>delete v.site.processes[3].modules["libcef.dll"],v=>v.site.processes[3].visible=false,
  v=>v.site.processes[4].ppid=10,v=>v.site.processes[2].name="msedgewebview2.exe",
  v=>v.site.debugPorts.push(9222),v=>v.site.webView2.push("WebView2Loader.dll"),
  v=>v.site.noAuthStatus=200,v=>v.site.remainingPids.push(30),v=>v.site.clicks.pop(),
  v=>v.site.clicks[1].after.draftSha256=hash("lost"),v=>v.site.clicks[1].target=home,
  v=>v.site.clicks[0].systemBrowserUrls.push(home),v=>v.site.clicks[0].defaultButton="yes",
  v=>v.denied.attempts.pop(),v=>v.denied.attempts[0].dialogs.push("open"),
  v=>v.persist[1].origin=v.persist[0].origin,v=>v.persist[1].entryPathSha256=v.persist[0].entryPathSha256,
  v=>v.persist[1].processes[0].name=installer,v=>v.persist[1].dataPathSha256=hash("elsewhere"),
  v=>v.persist[1].before.disk=null,v=>v.persist[1].after=observe(true),v=>v.persist[2].before.study="Study",
  v=>v.persist[2].processes[3].modules["libcef.dll"]=hash("other"),v=>v.persist[2].zipSha256=hash("other"),
  v=>v.persist[3].before.disk=zh.disk,v=>v.persist[4].intl="zh-CN",v=>v.persist.pop(),
 ]){
  const altered=structuredClone(input);edit(altered);save(altered);
  assert.throws(verify,/LOC-/,edit.toString());
 }
 for(const edit of [
  x=>x.siteRun.clicks[0].choice="no",x=>x.siteRun.clicks[1].systemBrowserUrls.push(home),
  x=>x.siteRun.exeSha256=hash("different"),x=>x.toOrigin="http://127.0.0.1:5678",
 ]){
  const altered=structuredClone(input);edit(altered.release);save(altered);
  await assert.rejects(publish(),/LOC-|Packaged/,edit.toString());
 }
}
