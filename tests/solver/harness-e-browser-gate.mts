/** Real browser collaboration gate; scripted provider only, actual candidate dist. */
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync,cpSync,statSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
import {chromium} from "playwright";
const [source,stage,frontend,fixture,out,resumeFrom]=process.argv.slice(2).map(p=>resolve(p));
assert(source&&stage&&frontend&&fixture&&out);assert(!existsSync(out));
mkdirSync(out,{recursive:true});
const j=(p:string)=>JSON.parse(readFileSync(p,"utf8"));
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const ix=j(join(fixture,"index.json"));
for(const row of ix.files)assert.equal(sha(join(fixture,row.name)),row.sha256);
const productCommit=execFileSync("git",["rev-parse","HEAD"],{cwd:source,encoding:"utf8"}).trim();
assert.equal(execFileSync("git",["status","--porcelain","--untracked-files=no"],{cwd:source,encoding:"utf8"}).trim(),"");
const build=j(join(frontend,"build.json"));assert.equal(build.productCommit,productCommit,"real dist must match candidate");
assert.equal(build.dirty,false);
const fixtureRoot=fileURLToPath(new URL("../fixtures/coach/harness-phase0/",import.meta.url));
const holdout=j(join(fixtureRoot,"holdout-zh.json")).cases;
const question=(id:string)=>holdout.find((x:any)=>x.id===id).prompt;
const get=(p:string)=>import(pathToFileURL(join(source,p)).href);
const {startRuntime}=await get("runtime/server.ts");
const {turnAttempt}=await get("contracts/research-harness.ts");
const {coachEvidenceEvent}=await get("contracts/research-coach.ts");
const full=j(join(fixture,"full-receipt.json")).manifestSha256,policy=j(join(fixture,"policy-receipt.json")).manifestSha256;
const path=ix.path;
const copiedProfile=join(out,"profile");
let oldRun:any,oldChat:any,oldNotebookPort:number|undefined;
if(resumeFrom){
 assert.notEqual(resolve(resumeFrom),resolve(out));
 oldRun=j(join(resumeFrom,"acceptance.json"));
 assert.equal(oldRun.productCommit,productCommit);assert.equal(oldRun.fixture.sourceManifestSha256,ix.sourceManifestSha256);
 assert.equal(oldRun.rounds.length,9);assert.equal(new Set(oldRun.rounds.map((r:any)=>r.conversation)).size,1);
 const from=join(resumeFrom,"profile");
 let copiedBytes=0;
 const audit=(dir:string)=>{for(const f of readdirSync(dir,{withFileTypes:true})){
  assert(!f.isSymbolicLink(),"copy only test-owned profile without external links");
  const name=join(dir,f.name);if(f.isDirectory())audit(name);else copiedBytes+=statSync(name).size;
 }};audit(from);assert.ok(copiedBytes<4*1024*1024);
 const notebooks=readdirSync(join(from,"research-conversations")).filter(f=>/^[a-f0-9]{64}\.json$/.test(f));
 assert.equal(notebooks.length,1);oldChat=j(join(from,"research-conversations",notebooks[0])).body.chats.find((c:any)=>c.id===oldRun.rounds[0].conversation);
 assert.ok(oldChat&&oldChat.turns.length>=9);
 // The old provider was a synthetic local test server on an ephemeral port.
 // Reuse the original exact endpoint scope, not a renamed/copied notebook identity.
 for(let port=1;port<=65535;port++){
  const endpoint="http://127.0.0.1:"+port+"/chat/completions";
  if(createHash("sha256").update(endpoint).digest("hex")+".json"===notebooks[0]){oldNotebookPort=port;break;}
 }
 assert.ok(oldNotebookPort,"exact prior synthetic loopback scope required");
 cpSync(from,copiedProfile,{recursive:true,errorOnExist:true,force:false});
}
const gf=[
 {id:"front",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"direct",suit:"s",privateCards:2},{kind:"flush-draw",street:"current",draw:"direct",suit:"s",privateCards:2}]}},
 {id:"back",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"backdoor",suit:"h",privateCards:2},{kind:"flush-draw",street:"current",draw:"direct",suit:"h",privateCards:2}]}},
];
const originalFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=(i:any,init:any)=>{
 const h=new URL(typeof i==="string"?i:i instanceof URL?i.href:i.url).hostname;
 if(h!=="127.0.0.1"&&h!=="localhost")throw Error("non-loopback forbidden");
 return originalFetch(i,init);
};
const providerLog:any[]=[];
let scriptTurn=0,expectedStudy=policy,phase=0,recover=false,expectedLocale="zh",lastIdentity:any;
let error:unknown;
const provider=createServer(async(req,res)=>{
 try{
  let raw="";for await(const c of req)raw+=c.toString();
  const b=JSON.parse(raw),parsed=b.messages.map((m:any)=>{try{return JSON.parse(m.content)}catch{return null}});
  const at=parsed.findLastIndex((m:any)=>m?.question&&Object.hasOwn(m,"evidence"));
  assert.ok(at>=0,"provider must receive actual question/evidence envelope");
  const env=parsed[at],focus=env.evidence?.focus;
  const local=b.messages.slice(at+1).filter((m:any)=>m.role==="tool").map((m:any)=>JSON.parse(m.content));
  const older=parsed.find((m:any)=>m?.olderTurns)?.olderTurns??"";
  const msgLog={turn:scriptTurn,phase:phase++,focus,olderContainsPolicy:older.includes(policy),prior:b.messages.slice(0,at).filter((m:any)=>m.role==="assistant").length,tools:local.map((x:any)=>({ok:x.ok,study:x.data?.proof?.identity?.studyId,query:x.data?.proof?.querySha256}))};
  providerLog.push(msgLog);
  assert.equal(focus?.studyId,expectedStudy,"selected UI study must drive provider context");
  assert.deepEqual(focus.path,path);
  if(recover&&!local.length){
   // recovery can locally revalidate / reuse earlier facts without another explicit tool call
   res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({choices:[{finish_reason:"stop",message:{content:expectedLocale==="en"?"I will distinguish the stored strategy from missing values.":"我先区分已保存策略与尚未计算的价值。"}}],usage:{completion_tokens:15}}));return;
  }
  if(!local.length){
   const request={studyId:focus.studyId,path:focus.path,seat:0,left:gf[0],right:gf[1],match:"same-ranks-and-current-made",matchedWeight:"common-min"};
   res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"matrix-"+scriptTurn,type:"function",function:{name:"range_contrast",arguments:JSON.stringify(request)}}]}}],usage:{completion_tokens:8}}));return;
  }
  assert.equal(local[0].ok,true,JSON.stringify(local[0]));const result=local[0].data;
  assert.equal(result.proof.identity.studyId,expectedStudy);
  assert.equal(result.matchedPairs,4);
  lastIdentity=result.proof.identity;
  if(scriptTurn===5&&!recover){res.writeHead(429,{"Content-Type":"application/json"});res.end(JSON.stringify({error:"scripted rate limit"}));return;}
  const text=expectedLocale==="en"?"These are observed matched groups, not proof of causation. Strategy frequency is a weighted joint reach quantity.":"这些是同一节点观察到的配对范围，不是因果结论。频率是联合到达权重下的条件频率。";
  res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({choices:[{finish_reason:"stop",message:{content:text}}],usage:{completion_tokens:20}}));
 }catch(e){error=e;res.writeHead(500,{"Content-Type":"application/json"});res.end(JSON.stringify({error:"independent provider assertion"}));}
});
provider.listen(oldNotebookPort??0,"127.0.0.1");await once(provider,"listening");
const endpoint="http://127.0.0.1:"+(provider.address() as {port:number}).port+"/chat/completions";
let runtime:any,browser:any;
const report:any={pass:false,productCommit,fixture:ix,stagePin:sha(join(stage,"compact/manifest.json")),provider:"scripted",rounds:[],errors:[]};
const screenshots:string[]=[];
async function screenshot(page:any,name:string){await page.screenshot({path:join(out,name)});screenshots.push(name);}
try{
 process.env.ASKSOLVER_RESEARCH_FILE=join(out,"isolated-research.json");delete process.env.ASKSOLVER_AGENT_DEV_TRACE;delete process.env.RIVERLINE_RESEARCH_FILE;
 runtime=startRuntime({directory:copiedProfile,compact:{root:stage,pin:report.stagePin,adapter:sha(join(stage,"compact-entry.py"))},policyHost:{python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true},port:0,serve:true,frontendDirectory:frontend,desktopUiCulture:"zh-CN"});
 await once(runtime.server,"listening");const base="http://127.0.0.1:"+runtime.server.address().port;
 const token=(await(await fetch(base+"/api/analysis/session")).json()).token;
 for(const [id,name] of [[full,"controlled-full.rls"],[policy,"controlled-policy.rls"]]){
  if(resumeFrom){assert.equal(sha(join(copiedProfile,"research/library",id+".rls")),sha(join(fixture,name)));continue;}
  const r=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest:id,name}),{method:"POST",headers:{"x-riverline-session":token},body:readFileSync(join(fixture,name))});assert.ok(r.ok,await r.text());
 }
 const uiPaths=new Map<string,string>();
 for(const id of [full,policy]){
  const r=await fetch(base+"/api/research/agent",{method:"POST",headers:{"x-riverline-session":token,"Content-Type":"application/json",Origin:base},body:JSON.stringify({action:"locate",target:{studyId:id,path,seat:0,panel:"strategy"}})});
  const reply=await r.json();assert.equal(reply.ok,true,JSON.stringify(reply));assert.equal(reply.data.study,"study-"+id);
  assert.match(reply.data.initialPath,/^\d+(?:\.\d+)*$/);
  uiPaths.set(id,reply.data.initialPath);
 }
 browser=await chromium.launch({channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 page.setDefaultTimeout(18000);page.on("pageerror",(e:any)=>report.errors.push(e.message));
 await page.route("**/*",(route:any)=>{const u=new URL(route.request().url());return ["127.0.0.1","localhost"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?route.continue():route.abort()});
 await page.addInitScript(()=>{
  const f=window.fetch.bind(window);(window as any).__harnessE=[];
  window.fetch=async (...args)=>{
   const r=await f(...args);if(r.url.endsWith("/api/research/agent")&&r.headers.get("content-type")?.includes("ndjson"))void r.clone().text().then(t=>(window as any).__harnessE.push(t)).catch(()=>{});
   return r;
  };
 });
 const rows=page.locator(".rl-tutor-turn");
 async function open(id:string,n:number){
  const routePath=uiPaths.get(id)!;
  await page.goto(base+"/solver/real?offlineProfile=solutions&offlineStudy=study-"+id+"&offlinePath="+routePath);
  const wb=page.locator(".hu-research-workbench");await wb.waitFor({timeout:45000});
  assert.equal(new URL(page.url()).searchParams.get("offlinePath"),routePath);
  if(resumeFrom){await page.locator(".product-language-select").selectOption("en");}
  if(!await page.locator("#rl-research-assistant[data-open=true]").count())await page.locator("button.rl-tutor-launch").click();
  if(!(await page.locator(".rl-composer-model").allTextContents()).some((t:string)=>t.includes("e-independent-loopback"))){
   await page.getByRole("button",{name:resumeFrom?"Model settings":"模型设置",exact:true}).click();
   await page.locator(".rl-profile-fields select").first().selectOption("compatible");
   await page.locator('.rl-profile-fields input[maxlength="128"]').fill("e-independent-loopback");
   await page.locator('input[type="url"]').fill(endpoint);
   await page.getByRole("button",{name:resumeFrom?"Back to chat":"返回问答",exact:true}).click();
  }
  if(n&&await rows.count()!==n){
   await page.getByRole("button",{name:resumeFrom?"Chats & memory":"会话与记忆",exact:true}).click();
   await page.locator(".rl-notebook-list button").filter({hasText:question("H01").slice(0,6)}).first().click();
  }
  assert.equal(await rows.count(),n,"same persisted conversation, no new chat");
 }
 async function capture(action:()=>Promise<any>){
  const start=await page.evaluate(()=>(window as any).__harnessE.length);
  await action();
  await page.waitForFunction((n:number)=>(window as any).__harnessE.length>n,start,{timeout:60000});
  const raw:string=await page.evaluate((n:number)=>(window as any).__harnessE[n],start);
  const events=raw.trim().split("\n").filter(Boolean).map(l=>JSON.parse(l));
  if(error)throw error;
  return events;
 }
 if(resumeFrom){
  expectedLocale="en";expectedStudy=policy;scriptTurn=10;phase=0;recover=false;
  await open(policy,oldChat.turns.length);
  const n=await rows.count();
  const events=await capture(async()=>{
   await page.locator("#rl-research-assistant textarea").last().fill("Compare the complete frontdoor-flush and turn-promoted backdoor-flush groups at this node. Is the observed comparison causal?");
   await page.locator(".rl-send .rl-tutor-primary").click();
  });
  const a=turnAttempt.parse(events.filter((e:any)=>e.type==="attempt").at(-1)?.attempt);
  assert.equal(a.conversation,oldChat.id);assert.equal(a.frozenIdentity.studyId,policy);assert.equal(a.state,"partial");
  const e=events.filter((x:any)=>x.type==="coach-evidence").map((x:any)=>coachEvidenceEvent.parse(x)).at(-1);
  assert.ok(e&&a.coverage.verified.includes(e.ref.receiptSha256));assert.equal(e.data.proof.projection,"incomplete");
  assert.ok(providerLog.some((x:any)=>x.turn===10&&x.olderContainsPolicy&&x.prior>0));
  const card=rows.nth(n).locator("[data-coach-evidence]").last();
  await card.getByText("Verified range evidence",{exact:true}).waitFor();
  assert.equal(await card.getAttribute("data-source-rendered"),"false");
  assert.match(await card.innerText(),/legal rows absent \(not assumed zero\)/);
  await card.getByRole("button",{name:"Locate source and expand evidence"}).click();
  await card.and(page.locator("[data-source-rendered=true]")).waitFor();
  assert.match(await card.innerText(),/Same-node descriptive comparison \(not causal\)/);
  assert.equal(await card.getByRole("table").count(),2);
  await card.getByText("Verified range evidence",{exact:true}).scrollIntoViewIfNeeded();
  await screenshot(page,"evidence-en-1366.png");
  await page.setViewportSize({width:1920,height:1032});await screenshot(page,"evidence-en-1920.png");
  report.rounds.push({id:"en-10",study:policy,attempt:a,cardText:await card.innerText(),conversation:oldChat.id});
  report.resumedFrom=resumeFrom;report.originalNotebookTurns=oldChat.turns.length;
  report.localeVerified=["en"];assert.equal(report.errors.length,0);report.pass=true;
 }else{
 let conversation="",expectedStored=0;
 const ids=["H01","H03","H06","H09","H10","H04","H16","H17","H02"];
 for(let i=0;i<ids.length;i++){
  scriptTurn=i+1;phase=0;recover=false;
  expectedStudy=i<3?policy:i<6?full:policy;
  if(i===0||i===3||i===6)await open(expectedStudy,expectedStored);
  const events=await capture(async()=>{
   await page.locator("#rl-research-assistant textarea").last().fill(question(ids[i])+" 请比较当前节点这两类完整范围（翻牌前门花与后门花在转牌形成直听）。");
   await page.locator(".rl-send .rl-tutor-primary").click();
  });
  const a=turnAttempt.parse(events.filter((e:any)=>e.type==="attempt").at(-1)?.attempt);
  if(!conversation)conversation=a.conversation;else assert.equal(a.conversation,conversation);
  assert.equal(a.frozenIdentity?.studyId,expectedStudy);
  const ev=events.filter((e:any)=>e.type==="coach-evidence").map((e:any)=>coachEvidenceEvent.parse(e));
  assert.ok(ev.length>0);for(const e of ev){assert.equal(e.ref.identity.studyId,expectedStudy);assert.ok(a.coverage.verified.includes(e.ref.receiptSha256));assert.equal(e.data.proof.projection,"incomplete");}
  assert.equal(a.state,"partial","explicit complete-range comparison over sparse support must remain partial");
  if(events.some((x:any)=>x.type==="done"))expectedStored++;
  const newest=rows.last();await newest.waitFor();const card=newest.locator("[data-coach-evidence]").last();await card.waitFor();
  assert.equal(await card.getAttribute("data-source-rendered"),"false");
  if(i===0||i===3||i===6){
   await card.getByRole("button",{name:"定位来源并展开对照"}).click();
   await page.waitForFunction((receipt:string)=>document.querySelector('[data-coach-evidence="'+receipt+'"]')?.getAttribute("data-source-rendered")==="true",await card.getAttribute("data-coach-evidence"));
   assert.equal(await card.getByRole("table").count(),2);
   assert.match(await card.innerText(),/未计算|固定行动 EV|固定动作 EV/);
   await screenshot(page,"source-shown-"+scriptTurn+".png");
  }
  const originalCardText=await card.innerText();
  if(scriptTurn===5){
   assert.equal(a.state,"partial");assert.equal(a.failure,"provider-rate-limit");
   const currentRecovery=page.locator("[data-recoverable-turn]").filter({hasText:question("H10").slice(0,18)});
   await currentRecovery.waitFor();
   const activeButton=currentRecovery.getByRole("button",{name:"继续",exact:true});
   await activeButton.and(page.locator("button:not([disabled])")).waitFor();
   assert.equal(await activeButton.isEnabled(),true,"this checkpoint and current Full focus must match");
   const historical=page.locator("[data-recoverable-turn]").filter({hasText:question("H06").slice(0,18)});
   if(await historical.count())assert.equal(await historical.getByRole("button",{name:"继续",exact:true}).isEnabled(),false,"historical Policy checkpoint must not resume on Full focus");
   await screenshot(page,"recoverable.png");
   recover=true;
   const contEvents=await capture(async()=>{await activeButton.click();});
   const b=turnAttempt.parse(contEvents.filter((e:any)=>e.type==="attempt").at(-1)?.attempt);
   assert.equal(b.parentAttempt,a.attempt);assert.equal(b.conversation,conversation);assert.equal(b.state,"partial","continuation cannot fix missing legal support");
   if(contEvents.some((x:any)=>x.type==="done"))expectedStored++;
   await screenshot(page,"continued.png");
  }
  report.rounds.push({id:ids[i],study:expectedStudy,attempt:a,cardText:originalCardText,conversation});
  if(i===8)await screenshot(page,"conversation-last.png");
 }
 assert.ok(providerLog.some((x:any)=>x.turn===9&&(x.olderContainsPolicy||x.prior>0)),"same conversation must retain historical context");
 await page.locator(".product-language-select").selectOption("en");
 const latest=rows.last().locator("[data-coach-evidence]").last();
 await latest.getByText("Verified range evidence",{exact:true}).waitFor();
 assert.match(await latest.innerText(),/legal rows absent \(not assumed zero\)/);
 if(await latest.getAttribute("data-source-rendered")!=="true"){
  await latest.getByRole("button",{name:"Locate source and expand evidence"}).click();
  await latest.and(page.locator("[data-source-rendered=true]")).waitFor();
 }
 assert.match(await latest.innerText(),/Same-node descriptive comparison \(not causal\)/);
 assert.equal(await latest.getByRole("table").count(),2);
 await screenshot(page,"evidence-en-1366.png");
 await page.setViewportSize({width:1920,height:1032});
 await screenshot(page,"evidence-en-1920.png");
 report.localeVerified=["zh-CN","en"];
 assert.equal(report.errors.length,0);
 report.pass=true;
 }
}catch(e){report.error=String(e);throw e;}
finally{
 if(browser)await browser.close();if(runtime)await runtime.close();
 provider.closeAllConnections();await new Promise<void>(r=>provider.close(()=>r()));
 globalThis.fetch=originalFetch;
 writeFileSync(join(out,"acceptance.json"),JSON.stringify({...report,screenshots,providerLog,lastIdentity},null,2)+"\n");
}
