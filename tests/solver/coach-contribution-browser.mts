/** Targeted D visual gate: real controlled archive, actual user chat entry, deterministic loopback provider. B subject inference is deliberately not evaluated here. */
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {chromium} from "playwright";
const [source,stage,frontend,fixture,out]=process.argv.slice(2).map(p=>resolve(p));
assert(source&&stage&&frontend&&fixture&&out);assert(!existsSync(out));mkdirSync(out,{recursive:true});
const j=(p:string)=>JSON.parse(readFileSync(p,"utf8"));
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const ix=j(join(fixture,"index.json"));
assert.equal(sha(join(fixture,"controlled-policy.rls")),ix.files.find((r:any)=>r.name==="controlled-policy.rls").sha256);
const productCommit=execFileSync("git",["rev-parse","HEAD"],{cwd:source,encoding:"utf8"}).trim();
assert.equal(execFileSync("git",["status","--porcelain","--untracked-files=no"],{cwd:source,encoding:"utf8"}).trim(),"");
assert.ok(existsSync(join(frontend,"index.html")));
const get=(p:string)=>import(pathToFileURL(join(source,p)).href);
const {startRuntime}=await get("runtime/server.ts");
const {turnAttempt}=await get("contracts/research-harness.ts");
const studyId=j(join(fixture,"policy-receipt.json")).manifestSha256,path=ix.path,seat=0;

const oldFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=(i:any,init:any)=>{
 const h=new URL(typeof i==="string"?i:i instanceof URL?i.href:i.url).hostname;
 assert(["127.0.0.1","localhost"].includes(h),"non-loopback forbidden");
 return oldFetch(i,init);
};
const filter=(street:string,draw:string,suit:string)=>({kind:"flush-draw",street,draw,suit,privateCards:2});
const args={studyId,path,seat,left:{id:"front",filter:{allOf:[filter("flop-origin","direct","s"),filter("current","direct","s")]}},right:{id:"back",filter:{allOf:[filter("flop-origin","backdoor","h"),filter("current","direct","h")]}},match:"same-ranks-and-current-made",matchedWeight:"common-min"};
const H01="这面 A♥ K♠ 8♠ 转 2♥，为什么有些翻牌就听花的牌反而下注没那么多？先按两类范围看。";
const H03="那两类牌总共贡献了多少大注？不是只看每类下注比例。";
let mode="group",providerError:unknown;
const calls:any[]=[];
const provider=createServer(async(req,res)=>{
 try{
  let raw="";for await(const c of req)raw+=c.toString();const b=JSON.parse(raw);
  const parsed=b.messages.map((m:any)=>{try{return JSON.parse(m.content)}catch{return null}});
  const at=parsed.findLastIndex((m:any)=>m?.question&&Object.hasOwn(m,"evidence"));assert.ok(at>=0);
  assert.ok(b.messages[0].content.includes("observedRangeContribution"));
  assert.ok(b.messages[0].content.includes("those two groups"));
  if(mode==="contribution") assert.ok(b.messages.some((m:any)=>typeof m.content==="string"&&m.content.includes(H01)), "prior partial question available to script");
  const actual=parsed[at].evidence.focus;assert.equal(actual.studyId,studyId);assert.deepEqual(actual.path,path);assert.equal(actual.seat,seat);
  const results=b.messages.slice(at+1).filter((m:any)=>m.role==="tool").map((m:any)=>JSON.parse(m.content));
  calls.push({mode,focus:actual,toolOk:results.map((r:any)=>r.ok)});
  let m:any;
  if(!results.length){
   m={finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"typed-"+mode,type:"function",function:{name:mode==="group"?"range_contrast":"range_analyze",arguments:JSON.stringify(mode==="group"?{...args,includeValues:false}:mode==="contribution"?{studyId,path,seat,includeValues:false,groups:[args.left,args.right]}:{studyId,path,seat,includeValues:false,groups:[{id:"rare",filter:{allOf:[{kind:"combos",combos:["3s4s"]}]}}]})}}]}};
  }else{
   assert.ok(results.every((r:any)=>r.ok),JSON.stringify(results));
   m={finish_reason:"stop",message:{content:mode==="group"?"只解释已观察到的两类范围，缺少的合法组合无法视为零，也不是因果结论。":"Controlled fixture: see verified observed contribution; no claim of model quality."}};
  }
  res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({choices:[m],usage:{completion_tokens:12}}));
 }catch(e){providerError=e;res.writeHead(500,{"Content-Type":"application/json"});res.end(JSON.stringify({error:"independent script provider failure"}));}
});
provider.listen(0,"127.0.0.1");await once(provider,"listening");
const endpoint="http://127.0.0.1:"+(provider.address() as {port:number}).port+"/chat/completions";
const report:any={pass:false,productCommit,fixtureSha:ix.files.find((r:any)=>r.name==="controlled-policy.rls").sha256,stages:[],errors:[]};
let runtime:any,browser:any,page:any;
try{
 process.env.ASKSOLVER_RESEARCH_FILE=join(out,"isolated-research.json");delete process.env.ASKSOLVER_AGENT_DEV_TRACE;delete process.env.RIVERLINE_RESEARCH_FILE;
 runtime=startRuntime({directory:join(out,"profile"),compact:{root:stage,pin:sha(join(stage,"compact/manifest.json")),adapter:sha(join(stage,"compact-entry.py"))},policyHost:{python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true},port:0,serve:true,frontendDirectory:frontend,desktopUiCulture:"zh-CN"});
 await once(runtime.server,"listening");const base="http://127.0.0.1:"+runtime.server.address().port;
 const token=(await(await fetch(base+"/api/analysis/session")).json()).token;
 const imp=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest:studyId,name:"controlled-policy.rls"}),{method:"POST",headers:{"x-riverline-session":token},body:readFileSync(join(fixture,"controlled-policy.rls"))});assert.ok(imp.ok,await imp.text());
 const routeResp=await(await fetch(base+"/api/research/agent",{method:"POST",headers:{"x-riverline-session":token,"Content-Type":"application/json",Origin:base},body:JSON.stringify({action:"locate",target:{studyId,path,seat,panel:"strategy"}})})).json();assert.ok(routeResp.ok,JSON.stringify(routeResp));
 browser=await chromium.launch({channel:"msedge",headless:true});page=await browser.newPage({viewport:{width:1366,height:768}});
 page.setDefaultTimeout(20000);page.on("pageerror",(e:any)=>report.errors.push(e.message));
 await page.route("**/*",(route:any)=>{const u=new URL(route.request().url());return ["127.0.0.1","localhost"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?route.continue():route.abort()});
 await page.addInitScript(()=>{const f=window.fetch.bind(window);(window as any).__ackEvents=[];window.fetch=async(...args)=>{
   const r=await f(...args);if(r.url.endsWith("/api/research/agent")&&r.headers.get("content-type")?.includes("ndjson"))void r.clone().text().then(t=>(window as any).__ackEvents.push(t)).catch(()=>{});
   return r;
 };});
 await page.goto(base+"/solver/real?offlineProfile=solutions&offlineStudy=study-"+studyId+"&offlinePath="+routeResp.data.initialPath);
 await page.locator(".hu-research-workbench").waitFor({timeout:45000});
 await page.locator("button.rl-tutor-launch").click();
 await page.getByRole("button",{name:"模型设置",exact:true}).click();
 await page.locator(".rl-profile-fields select").first().selectOption("compatible");
 await page.locator('.rl-profile-fields input[maxlength="128"]').fill("e-ack-loopback");
 await page.locator('input[type="url"]').fill(endpoint);
 await page.getByRole("button",{name:"返回问答",exact:true}).click();
 const rows=page.locator(".rl-tutor-turn");
 async function send(question:string){
  const n=await page.evaluate(()=>(window as any).__ackEvents.length);
  await page.locator("#rl-research-assistant textarea").last().fill(question);
  await page.locator(".rl-send .rl-tutor-primary").click();
  await page.waitForFunction((n:number)=>(window as any).__ackEvents.length>n,n,{timeout:60000});
  const txt=await page.evaluate((n:number)=>(window as any).__ackEvents[n],n);
  if(providerError)throw providerError;
  return txt.trim().split("\n").filter(Boolean).map((x:string)=>JSON.parse(x));
 }

 const a=turnAttempt.parse((await send(H01)).filter((e:any)=>e.type==="attempt").at(-1)?.attempt);
 assert.equal(a.state,"partial");
 mode="contribution";
 const c=turnAttempt.parse((await send(H03)).filter((e:any)=>e.type==="attempt").at(-1)?.attempt);
 assert.equal(c.state,"partial");assert.equal(c.conversation,a.conversation);
 const card=rows.last().locator("[data-coach-evidence]").first();await card.waitFor();
 assert.equal(await card.getAttribute("data-source-rendered"),"false");
 await card.getByRole("button",{name:"定位来源并展开对照"}).click();
 await card.locator("[data-node-contribution]").first().waitFor();
 const large=card.locator('[data-action="bet-to:1500"]');
 const f=await large.locator("[data-group-frequency]").allTextContents(),g=await large.locator("[data-node-contribution]").allTextContents();
 assert.deepEqual(f,["20.49%","37.45%"]);assert.deepEqual(g,["8.931%","17.8%"]);
 assert.ok((await large.locator("[data-fixed-action-ev]").allTextContents()).every((x:string)=>x==="未计算"));
 assert.equal(await card.getAttribute("data-source-rendered"),"true");
 assert.ok((await card.textContent()).includes("证据覆盖不完整"));
 await card.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,"contribution-zh.png")});
 await page.locator(".product-language-select").selectOption("en");
 await card.getByText("Node contribution",{exact:true}).first().waitFor();
 await page.locator(".hu-probability-unit:visible").first().selectOption("‰");
 assert.deepEqual(await large.locator("[data-group-frequency]").allTextContents(),["20.49%","37.45%"]);
 assert.deepEqual(await large.locator("[data-node-contribution]").allTextContents(),["89.31‰","178‰"]);
 assert.ok((await large.locator("[data-fixed-action-ev]").allTextContents()).every((x:string)=>x==="Not evaluated"));
 await card.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,"contribution-en-per-mille.png")});
 report.stages.push({id:"H01-H03",pass:true,frequencies:f,contributions:g,states:[a.state,c.state],sameConversation:true});
 mode="rare";
 const rare=turnAttempt.parse((await send("How much does 3s4s contribute here?")).filter((e:any)=>e.type==="attempt").at(-1)?.attempt);
 const rc=rows.last().locator("[data-coach-evidence]").first();await rc.waitFor();
 await rc.getByRole("button",{name:"Locate source and expand evidence"}).click();
 await rc.locator("[data-node-contribution]").first().waitFor();
 const rl=rc.locator('[data-action="bet-to:1500"]');
 assert.equal(await rl.locator("[data-group-frequency]").textContent(),"100%");
 assert.equal(await rl.locator("[data-node-contribution]").textContent(),"0.0046‰");
 await rc.getByText(/Very low group share/).waitFor();
 await rc.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,"rare-en.png")});
 report.stages.push({id:"rare",pass:true,attempt:rare.attempt,frequency:"100%",contribution:"0.0046‰"});
 assert.equal(report.errors.length,0);report.pass=true;

}catch(err){report.error=String(err);if(page)await page.screenshot({path:join(out,"failure.png")}).catch(()=>{});throw err;}
finally{
 if(browser)await browser.close();if(runtime)await runtime.close();
 provider.closeAllConnections();await new Promise<void>(r=>provider.close(()=>r()));
 globalThis.fetch=oldFetch;writeFileSync(join(out,"acceptance.json"),JSON.stringify({...report,calls},null,2)+"\n");
}
