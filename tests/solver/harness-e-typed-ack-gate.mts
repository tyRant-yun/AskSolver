/** Focused real B/D integration gate for typed ACK + structural no-Continue.
 * Scripted local provider; real authenticated runtime, archive and browser.
 */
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
const build=j(join(frontend,"build.json"));assert.equal(build.productCommit,productCommit);assert.equal(build.dirty,false);
const get=(p:string)=>import(pathToFileURL(join(source,p)).href);
const {startRuntime}=await get("runtime/server.ts");
const {turnAttempt,presentationAck}=await get("contracts/research-harness.ts");
const studyId=j(join(fixture,"policy-receipt.json")).manifestSha256,path=ix.path,seat=0,combo="JsQs";
const physical=(c:string)=>c.match(/../g)!.sort().join("");
const oldFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=(i:any,init:any)=>{
 const h=new URL(typeof i==="string"?i:i instanceof URL?i.href:i.url).hostname;
 assert(["127.0.0.1","localhost"].includes(h),"non-loopback forbidden");
 return oldFetch(i,init);
};
const filter=(street:string,draw:string,suit:string)=>({kind:"flush-draw",street,draw,suit,privateCards:2});
const args={studyId,path,seat,left:{id:"front",filter:{allOf:[filter("flop-origin","direct","s"),filter("current","direct","s")]}},right:{id:"back",filter:{allOf:[filter("flop-origin","backdoor","h"),filter("current","direct","h")]}},match:"same-ranks-and-current-made",matchedWeight:"common-min"};
let mode="group",providerError:unknown;
const calls:any[]=[];
const provider=createServer(async(req,res)=>{
 try{
  let raw="";for await(const c of req)raw+=c.toString();const b=JSON.parse(raw);
  const parsed=b.messages.map((m:any)=>{try{return JSON.parse(m.content)}catch{return null}});
  const at=parsed.findLastIndex((m:any)=>m?.question&&Object.hasOwn(m,"evidence"));assert.ok(at>=0);
  const actual=parsed[at].evidence.focus;assert.equal(actual.studyId,studyId);assert.deepEqual(actual.path,path);assert.equal(actual.seat,seat);
  const results=b.messages.slice(at+1).filter((m:any)=>m.role==="tool").map((m:any)=>JSON.parse(m.content));
  calls.push({mode,focus:actual,toolOk:results.map((r:any)=>r.ok)});
  let m:any;
  if(!results.length){
   m={finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"typed-"+mode,type:"function",function:{name:mode==="group"?"range_contrast":"view_show",arguments:JSON.stringify(mode==="group"?args:{studyId,path:["OOP:check","IP:check","2h"],seat,panel:"strategy",combo})}}]}};
  }else{
   assert.ok(results.every((r:any)=>r.ok),JSON.stringify(results));
   m={finish_reason:"stop",message:{content:mode==="group"?"只解释已观察到的两类范围，缺少的合法组合无法视为零，也不是因果结论。":"已定位确切的黑桃 QJ，展示其在此节点的策略。"}};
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
 let groupConversation:string|undefined;
 if(process.env.ASKSOLVER_E_ACK_ONLY!=="1"){
 const groupEvents=await send("请完整比较当前节点的翻牌前门花与翻牌后门花转成的直接听花的两个范围。");
 const a=turnAttempt.parse(groupEvents.filter((e:any)=>e.type==="attempt").at(-1)?.attempt);
 assert.equal(a.state,"partial");assert.equal(a.recovery,"none");
 const groupRow=rows.last();await groupRow.locator("[data-agent-coverage=partial]").waitFor();
 assert.equal(await page.locator("[data-recoverable-turn]").count(),0,"structural partial should not offer a billable retry");
 assert.ok(await groupRow.locator("[data-coach-evidence]").count()>0);
 await groupRow.locator("[data-agent-coverage=partial]").scrollIntoViewIfNeeded();
 await page.screenshot({path:join(out,"structural-partial-no-continue.png")});
 report.stages.push({id:"F21/ui",pass:true,attempt:a});groupConversation=a.conversation;
 }
 mode="view";
 const e=await send("请把当前转牌节点的 Q♠J♠ 具体组合定位并展示到策略矩阵。");
 const b=turnAttempt.parse(e.filter((x:any)=>x.type==="attempt").at(-1)?.attempt);
 if(groupConversation)assert.equal(b.conversation,groupConversation);
 const event=e.find((x:any)=>x.type==="presentation-ack");assert.ok(event,"actual B must stream typed presentation ACK");
 const ack=presentationAck.parse(event.ack);
 assert.equal(ack.status,"rendered");assert.equal(ack.turn,b.turn);assert.equal(ack.target.identity.studyId,studyId);assert.deepEqual(ack.target.identity.path,path);
 assert.deepEqual(ack.target.identity.board,["Ah","Ks","8s","2h"]);assert.equal(ack.target.identity.seat,seat);assert.equal(ack.target.identity.archiveKind,"policy-lossless-1");assert.equal(ack.target.identity.valueAvailability,"deferred");
 assert.equal(physical(ack.target.combo),physical(combo));assert.deepEqual(ack.actual,ack.target);
 const marker=rows.last().locator('small[data-presentation-ack="rendered"]');
 await marker.and(page.locator('[data-current=true]')).waitFor();
 assert.equal(await marker.getAttribute("data-presentation-request"),ack.requestId);
 assert.equal(await marker.getAttribute("data-rendered-revision"),ack.viewRevision);
 await page.screenshot({path:join(out,"typed-source-rendered.png")});
 report.stages.push({id:"F15/positive",pass:true,ack});
 // Human interaction changes the actual node selection. The old ACK may
 // remain in history but must no longer be current, including after return.
 const aa=page.locator(".hu-research-workbench").getByRole("button",{name:"AA",exact:true}).first();
 await aa.click();
 await marker.and(page.locator('[data-current=false]')).waitFor();
 report.stages.push({id:"F15/change",pass:true,current:false});
 const qjs=page.locator(".hu-research-workbench").getByRole("button",{name:"QJs",exact:true}).first();
 await qjs.click();
 // At default 1366 floating layout the right detail controls can lie behind
 // the assistant. Move it via its own affordance (never force-click).
 await page.getByRole("button",{name:"将浮动窗口移到左侧",exact:true}).click();
 const alternatives=page.locator(".hu-research-workbench").getByRole("button",{name:/^(?:关注|Focus) (?:JsQs|QsJs)$/});
 await alternatives.first().click();
 // A visible actual selected combo is necessary, not just returning to a hand.
 const assistant=page.locator("#rl-research-assistant");
 await assistant.getByText("未指定实体手牌",{exact:false}).waitFor({state:"hidden"});
 assert.equal(await alternatives.first().getAttribute("aria-pressed"),"true");
 assert.equal(await marker.getAttribute("data-current"),"false","returning to prior hand does not recreate an ACK");
 await marker.scrollIntoViewIfNeeded();
 await page.screenshot({path:join(out,"typed-ack-historical.png")});
 report.stages.push({id:"F15/ui",pass:true,ack,currentAfterChange:false,currentAfterReturn:false});
 assert.equal(report.errors.length,0);report.pass=true;
}catch(err){report.error=String(err);if(page)await page.screenshot({path:join(out,"failure.png")}).catch(()=>{});throw err;}
finally{
 if(browser)await browser.close();if(runtime)await runtime.close();
 provider.closeAllConnections();await new Promise<void>(r=>provider.close(()=>r()));
 globalThis.fetch=oldFetch;writeFileSync(join(out,"acceptance.json"),JSON.stringify({...report,calls},null,2)+"\n");
}
