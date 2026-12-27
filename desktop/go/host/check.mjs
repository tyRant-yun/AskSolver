// Only attach to this child's brand-new disposable browser profile.
import {createRequire} from "node:module";
import {spawn, execFileSync, spawnSync} from "node:child_process";
import {readFile, stat} from "node:fs/promises";
import {createInterface} from "node:readline";
import {request} from "node:http";
import {once} from "node:events";
import {join, dirname, resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";
import assert from "node:assert/strict";

import {existsSync} from "node:fs";
const [dir,modules,mode,samples]=process.argv.slice(2);
assert.equal(existsSync(resolve(dir,"policy-build.json")),Boolean(samples),"Pass W1 samples only for a Policy build");
const policy=samples?await import("./check-policy.mjs"):null;
const native=mode==="native";
const exe=resolve(dir,native?"AskSolver.exe":"AskSolver-Go.exe");
const {chromium}=createRequire(resolve(modules,"../package.json"))("playwright");
const id=randomUUID();
const studyName="Go 首开 "+id.slice(0,8);
const elapsed=start=>Math.round(performance.now()-start);
function alive(pid){try{process.kill(pid,0);return true}catch(e){if(e.code==="ESRCH")return false;throw e}}
async function until(fn,timeout=12000){
 const start=performance.now();
 do{const value=await fn();if(value)return value;await wait(60);}while(elapsed(start)<timeout);
 throw Error("Timed out waiting for isolated host");
}
function ps(script){
 return execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",script],{encoding:"utf8",windowsHide:true}).trim();
}
function tree(pid){
 return [JSON.parse(ps(`
 $rows=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name
 $ids=@(${pid})
 do{$count=$ids.Count;$ids+=@($rows | Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids} | ForEach-Object ProcessId)}while($count -lt $ids.Count)
 $rows | Where-Object ProcessId -in $ids | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress`))].flat()
}
function directPipe(pipe,host){
 return new Promise((resolve,reject)=>{
  const req=request({socketPath:"\\\\.\\pipe\\asksolver-go-"+pipe,method:"GET",path:"/api/analysis/session",headers:{Host:host}},res=>{
    res.resume();resolve(res.statusCode);
  });
  req.on("error",reject);req.end();
 });
}
async function run(previous,visible){
 const start=performance.now();
 let owner;
 const child=spawn(exe,["-probe",...(visible&&!native?["-window"]:[])],{cwd:resolve(dir),stdio:["ignore","pipe","inherit"],windowsHide:true});
 const exit=once(child,"exit");
 const lines=createInterface({input:child.stdout});
 let browser;
 const result={mode:native?"win32-cef":visible?"app-window":"headless"};
 try{
  const ready=await Promise.race([once(lines,"line").then(([s])=>JSON.parse(s)),exit.then(()=>{throw Error("early exit")})]);
  result.hostMs=elapsed(start);
  const {host,devtools,pipe}=ready;
  owner=ready.browser;
  const base="http://"+host;
  const port=await until(async()=>{if(child.exitCode!==null)throw Error("window closed before inspection");try{return Number((await readFile(devtools,"utf8")).split("\n")[0])}catch{}});
  browser=await chromium.connectOverCDP("http://127.0.0.1:"+port);
  const page=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith(base+"/solver/real")));
  page.setDefaultTimeout(10000);
  await page.locator(".product-header").first().waitFor();
  result.startupMs=elapsed(start);result.version=browser.version();
  assert.equal(new URL(page.url()).hash,"");
  if(!previous){
   assert.equal((await fetch(base+"/api/analysis/session")).status,403);
   assert.equal(await directPipe(pipe,host),403);
   const second=spawnSync(exe,["-probe"],{timeout:4000,windowsHide:true,encoding:"utf8"});
   assert.equal(second.status,1);assert.match(second.stderr,/工作区已打开/);
   result.denied=["session","pipe","second-writer"];
  }
  await page.goto(base+"/solver/real?new=1",{waitUntil:"domcontentloaded"});
  await page.getByLabel(/作品名称|Study name|研究名称/i).first().waitFor();
  result.editorMs=elapsed(start);
  if(native){
   result.build=await page.evaluate(async()=> (await fetch("/build.json")).json());
   assert.equal(result.build.uiTree,execFileSync("git",["rev-parse","HEAD:src"],{encoding:"utf8"}).trim());
   assert.equal(result.build.dirty,false);
   await page.evaluate(()=>{window.open("about:blank");});
   await wait(250);
   assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
  }
  const check=policy?await policy.policyCheck(page,dir,resolve(samples),previous):await page.evaluate(async ({name,previous})=>{
    async function send(path,body){
     const s=await (await fetch("/api/analysis/session")).json();
     if(body.tool)Object.assign(body.input,{workspaceId:s.workspaceId,requestId:crypto.randomUUID(),expectedRevision:s.revision});
     return fetch(path,{method:"POST",headers:{"X-Riverline-Session":s.token,"Content-Type":"application/json"},body:JSON.stringify(body)});
    }
    async function call(tool,input={}){
     const result=await (await send("/api/analysis/call",{tool,input})).json();
     if(!result.ok)throw Error(tool+" failed "+result.code);
     return result.data;
    }
    if(!previous){
     const profiles=await (await send("/api/research/profiles",{action:"list"})).json();
     if(!profiles.ok)throw Error("profile listing failed");
     const agent=await send("/api/research/agent",{turn:crypto.randomUUID(),config:{provider:"compatible",model:"offline",key:"",endpoint:"http://127.0.0.1:1/v1/chat/completions"},question:"合成研究",history:[],focus:null});
     if(!agent.headers.get("content-type")?.startsWith("application/x-ndjson"))throw Error("not NDJSON");
     const events=(await agent.text()).trim().split("\n").map(row=>JSON.parse(row).type);
     if(!events.includes("error"))throw Error("offline stream expected");
     const importReply=await send("/api/compact/import?name=test",{synthetic:"not a strategy archive"});
     if(importReply.status!==503 || (await importReply.json()).code!=="COMPACT_UNAVAILABLE")throw Error("unavailable archive import");
     const saved=await call("real_study_save",{name,input:{draft:{name,board:"9c 6s 2d"}}});
     return {id:saved.id,events,profiles:true,unavailable:503};
    }
    const row=await call("real_study_get",{studyId:previous});
    if(row.name!==name||row.input.draft.board!=="9c 6s 2d")throw Error("study identity mismatch");
    return {id:row.id,reopened:true};
  },{name:studyName,previous});
  assert.ok(check.id);
  if(previous)assert.equal(previous,check.id);
  result.study=check;
  if(policy&&!previous)result.interrupted=await policy.partial(page,dir,resolve(samples));
  result.tree=tree(child.pid);
  if(native){
    // A GUI parent may cause Windows to attach a hidden console to the Node service.
    const allowedParents=new Set([ready.node]);
    if(policy){
      for(const p of result.tree.filter(p=>p.Name.toLowerCase()==="python.exe")){
        assert.equal(p.ParentProcessId,ready.node);
        const path=ps(`(Get-Process -Id ${p.ProcessId}).Path`);
        assert.equal(path.toLowerCase(),resolve(dir,"compact/python/python.exe").toLowerCase());
        allowedParents.add(p.ProcessId);
      }
    }
    assert.ok(result.tree.every(p=>(policy && p.Name.toLowerCase()==="python.exe") ||/^(AskSolver(Window)?|node)\.exe$/i.test(p.Name) ||
      (p.Name.toLowerCase()==="conhost.exe" && allowedParents.has(p.ParentProcessId))),JSON.stringify(result.tree));
    assert.ok(result.tree.filter(p=>p.Name==="AskSolverWindow.exe").length>=2);
    result.cef=JSON.parse(ps(`
     $window=Get-Process -Id ${ready.browser}
     $modules=$window.Modules | ForEach-Object ModuleName
     [pscustomobject]@{libcef='libcef.dll' -in $modules;app='AskSolverWindow.dll' -in $modules;webview=@($modules | Where-Object {$_ -match 'WebView2'}).Count;hwnd=$window.MainWindowHandle -ne 0} | ConvertTo-Json -Compress`));
    assert.deepEqual(result.cef,{libcef:true,app:true,webview:0,hwnd:true});
  }
  assert.ok(result.tree.some(p=>p.ProcessId===ready.node));
  assert.ok(result.tree.some(p=>p.ProcessId===ready.browser && p.ParentProcessId===child.pid));
  const closeStart=performance.now();
  if(visible){
    const sent=ps(`$app=Get-Process -Id ${ready.browser};if($app.MainWindowHandle -ne 0 -and $app.MainWindowTitle -match 'AskSolver'){$app.CloseMainWindow()}`);
    assert.equal(sent,"True","dedicated AskSolver app window not found");
    result.close="WM_CLOSE";
  }else{
    const cdp=await browser.newBrowserCDPSession();
    await cdp.send("Browser.close").catch(()=>{});
    result.close="Browser.close";
  }
  await until(()=>child.exitCode!==null,18000);
  assert.equal((await exit)[0],0);
  await until(()=>result.tree.every(p=>!alive(p.ProcessId)));
  await assert.rejects(fetch(base+"/api/analysis/session",{signal:AbortSignal.timeout(1500)}));
  await assert.rejects(stat(dirname(devtools)),{code:"ENOENT"});
  result.closeMs=elapsed(closeStart);result.resourcesReleased=true;
  if(policy)policy.intact(dir,resolve(samples));
  console.log(JSON.stringify(result));
  return check.id;
 }finally{
  if(child.exitCode===null && browser?.isConnected()){
    await browser.newBrowserCDPSession().then(s=>s.send("Browser.close")).catch(()=>{});
  }
  if(child.exitCode===null && native && Number.isInteger(owner)){
   ps(`Get-Process -Id ${owner} -ErrorAction Ignore | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -eq '${resolve(dir,"window/AskSolverWindow.exe").replaceAll("'","''")}' } | ForEach-Object { $_.CloseMainWindow() }`);
  }
  if(child.exitCode===null)await until(()=>child.exitCode!==null,30000);
  lines.close();
 }
}
if(!native){
  const missing=spawnSync(exe,["-browser=missing"],{encoding:"utf8",windowsHide:true});
  assert.equal(missing.status,1);assert.match(missing.stderr,/Chrome.*Edge/);
  console.log("missing-browser branch rejected before launch");
}
const saved=await run(undefined,native);
await run(saved,native||mode==="window");
