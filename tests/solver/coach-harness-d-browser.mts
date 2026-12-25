/* D-only visual contract gate: actual native archive + real workbench locator.
 * Lifecycle stream is controlled browser fixture, not B server acceptance.
 * A acceptance JSON supplies real source identity and coverage, not model output.
 * No solve, provider call, user archive, or production install. */
import {startRuntime} from "../../runtime/server.ts";
import {managedStudies} from "../../runtime/analysis/managed-studies.ts";
import {chromium} from "playwright";
import {once} from "node:events";
import {createHash,randomUUID} from "node:crypto";
import {mkdirSync,readFileSync,copyFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {coachEvidenceEvent} from "../../contracts/research-coach.ts";
import {harnessDenominatorValues,turnAttempt} from "../../contracts/research-harness.ts";
const runtimeRoot=process.env.COACH_D_RUNTIME!,fixture=process.env.COACH_D_FIXTURE!,out=process.env.COACH_D_OUTPUT!;
if(!runtimeRoot||!fixture||!out)throw Error("Set COACH_D_RUNTIME/COACH_D_FIXTURE/COACH_D_OUTPUT");
const read=(p:string)=>JSON.parse(readFileSync(p,"utf8"));
const digest=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const sha=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const accepted=read(join(fixture,"acceptance.json"));
assert.equal(accepted.pass,true);
const identity=accepted.identity;
const profile=join(out,"profile-"+randomUUID());mkdirSync(profile,{recursive:true});
const catalog=managedStudies(profile);
const rows=read(join(fixture,"profile/research/catalog.json"));
for(const item of rows){
  const file=join(fixture,"profile/research/library",item.receipt.manifestSha256+".rls");
  const expected=item.receipt.manifestSha256===accepted.fixture.lazy?accepted.source.policyFileSha256:accepted.source.fullFileSha256;
  assert.equal(digest(file),expected);
  const temp=join(profile,item.receipt.manifestSha256+".tmp");copyFileSync(file,temp);
  catalog.publish(temp,item.receipt,item.title,item.receipt.manifestSha256);
}
const localFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=(input,init)=>{
 const u=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
 assert(["localhost","127.0.0.1"].includes(u.hostname),"No external provider");
 return localFetch(input,init);
};
process.env.PYTHONDONTWRITEBYTECODE="1";
const runtime=startRuntime({directory:profile,port:0,serve:true,desktopUiCulture:"zh-CN",compact:{root:runtimeRoot,pin:digest(join(runtimeRoot,"compact/manifest.json")),adapter:digest(join(runtimeRoot,"compact-entry.py"))},studyHost:{python:join(runtimeRoot,"compact/python/python.exe"),evaluationRoot:join(runtimeRoot,"study-runtime")},policyHost:{python:join(runtimeRoot,"compact/python/python.exe"),evaluationRoot:join(runtimeRoot,"compact/solver"),compact:true}});
await once(runtime.server,"listening");
const addr=runtime.server.address();assert(addr&&typeof addr!=="string");const base="http://127.0.0.1:"+addr.port;
const token=(await (await fetch(base+"/api/analysis/session")).json()).token;
async function call(tool:string,input:unknown){
 const r=await fetch(base+"/api/research",{method:"POST",headers:{"x-riverline-session":token,"content-type":"application/json"},body:JSON.stringify({tool,input})});
 const q=await r.json();assert(q.ok,JSON.stringify(q));return q.data;
}
const node=await call("node.inspect",{studyId:identity.studyId,path:identity.path});
assert.deepEqual(node.board,identity.board);assert.deepEqual(node.actions,identity.actions);
assert.equal(node.actions.length,1);assert.equal(node.actions[0],"check");
const root=await call("node.locate",{studyId:identity.studyId,path:[]});
const browser=await chromium.launch({channel:"msedge",headless:true});
const page=await browser.newPage({viewport:{width:1536,height:960}});
page.setDefaultTimeout(15000);
const errors:string[]=[], events:unknown[]=[];
page.on("pageerror",e=>errors.push(e.message));
await page.route("**/*",r=>{
 const u=new URL(r.request().url());
 return ["localhost","127.0.0.1"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?r.continue():r.abort();
});
const absent={state:"deferred",value:null},one={state:"ready",value:1};
const qDigest=sha({studyId:identity.studyId,path:identity.path,scope:"scripted-view-gate"});
const groupData={version:"asksolver-harness/1",proof:{identity,querySha256:qDigest,projection:"incomplete",classificationVersion:"D-ui-fixture/A-accepted-source",denominators:harnessDenominatorValues,sourceQuality:"unknown",reads:1,cache:"read"},rootRelativeReach:node.absoluteReach,sourceLineReach:null,groups:[{id:"all",filter:{allOf:[]},coverage:accepted.coverage,share:one,evBb:absent,equity:absent,actions:[{action:"check",conditionalFrequency:one,observedRangeContribution:one,fixedActionEvBb:absent,selectionConditionedEvBb:absent,selectedJointMass:accepted.coverage.jointMass}],samples:[]}]};
const ref={receiptSha256:sha(groupData),operation:"range.analyze",identity,querySha256:qDigest,read:"authenticated"};
let prior:any,orphan:any,sends=0,continuations=0,locates=0;
await page.route("**/api/research/agent",async r=>{
  const b=r.request().postDataJSON();
  if(b.action==="locate"){locates++;return r.continue();}
  if(b.action==="recoverable-turns")
    return r.fulfill({contentType:"application/json",body:JSON.stringify({ok:true,data:[prior,orphan].filter(x=>x&&x.attempt.conversation===b.conversation)})});
  if(b.action==="recoverable-conversations")
    return r.fulfill({contentType:"application/json",body:JSON.stringify({ok:true,data:[orphan].filter(Boolean)})});
  if(b.action!=="start-turn"&&b.action!=="continue-turn")return r.continue();
  const q=b.request,turn=q.turn,attempt=randomUUID(),continuing=b.action==="continue-turn";
  sends++;if(continuing)continuations++;
  const running=turnAttempt.parse({version:"asksolver-harness/1",conversation:b.conversation,turn,attempt,parentAttempt:b.parentAttempt??null,state:"running",failure:"none",authorizationScopeSha256:sha("test-authorization"),frozenIdentity:identity,viewRevision:null,coverage:{state:"unanswered",verified:[],missing:["ANSWER"]},budget:null,evidence:[],sideEffectIds:[],recovery:"none"});
  const event=coachEvidenceEvent.parse({type:"coach-evidence",turn,ref,data:groupData});
  const partial=turnAttempt.parse({...running,state:"partial",failure:"provider-empty",coverage:{state:"partial",verified:[ref.receiptSha256],missing:["ANSWER"]},evidence:[ref],recovery:"explicit-continue"});
  const record=(a:unknown)=>({attempt:a,question:q.question,createdAtMs:Date.now(),expiresAtMs:Date.now()+600000,focus:q.focus,...q.selection&&{selection:q.selection}});
  let lines:unknown[];
  if(continuing){
    assert.equal(b.parentAttempt,prior.attempt.attempt);assert.equal(q.question,prior.question);assert.deepEqual(q.focus,prior.focus);
    prior=undefined;lines=[{type:"attempt",attempt:running},{type:"attempt",attempt:turnAttempt.parse({...running,state:"complete",coverage:{state:"complete",verified:[],missing:[]}})},{type:"done",result:{answer:"Controlled continuation response; no model was evaluated.",context:"fixture"}}];
  }else{
    prior=record(partial);
    const other=turnAttempt.parse({...partial,conversation:randomUUID(),attempt:randomUUID(),turn:randomUUID()});
    orphan=record(other);
    lines=[{type:"attempt",attempt:running},event,{type:"attempt",attempt:partial},{type:"error",message:"Controlled incomplete answer"}];
  }
  events.push({action:b.action,focus:q.focus,lines:lines.map((l:any)=>l.type)});
  return r.fulfill({contentType:"application/x-ndjson",body:lines.map(l=>JSON.stringify(l)).join("\n")+"\n"});
});
try{
 await page.goto(base+root.route);
 await page.locator(".hu-research-workbench").waitFor();
 await page.locator("button.rl-tutor-launch").click();
 await page.getByRole("button",{name:"模型设置",exact:true}).click();
 await page.locator(".rl-profile-fields select").first().selectOption("compatible");
 await page.locator('.rl-profile-fields input[maxlength="128"]').fill("d-ui-test");
 await page.locator('input[type="url"]').fill("http://127.0.0.1:9/v1/chat/completions");
 await page.getByRole("button",{name:"返回问答",exact:true}).click();
 await page.locator(".rl-tutor textarea, #rl-research-assistant textarea").last().fill("为什么这些组合在这条线上过牌？请展示来源。");
 await page.locator(".rl-send .rl-tutor-primary").click();
 const e=page.locator("[data-coach-evidence]").first();
 await e.waitFor();assert.equal(await e.getAttribute("data-source-rendered"),"false");
 await page.locator("[data-recoverable-turn]").waitFor();
 const cont=page.locator("[data-recoverable-turn] button").first();
 assert(await cont.isEnabled(),"original focus allows explicit continuation");
 await page.screenshot({path:join(out,"partial-before-ack-zh.png")});
 await e.getByRole("button",{name:"定位来源并展开对照"}).click();
 await e.getByRole("table").waitFor({timeout:22000});
 assert.equal(await e.getAttribute("data-source-rendered"),"true");assert.equal(locates,1);
 assert(await cont.isDisabled(),"different source cannot resume original turn");
 await page.screenshot({path:join(out,"group-source-ack-zh.png")});
 await page.locator(".product-language-select").selectOption("en");
 await e.getByRole("table",{name:"Group action frequency and EV"}).waitFor();
 await page.screenshot({path:join(out,"group-source-ack-en.png")});
 await page.locator(".rl-present-controls button").click();
 await e.getByRole("table").waitFor({state:"detached"});assert.equal(await e.getAttribute("data-source-rendered"),"false");
 assert(await cont.isEnabled());
 await page.screenshot({path:join(out,"stale-source-return-en.png")});
 await cont.click();
 await page.getByText("Controlled continuation response; no model was evaluated.",{exact:true}).waitFor();
 assert.equal(sends,2);assert.equal(continuations,1);
 await page.getByRole("button",{name:/Conversation management|Chats|Conversation history|Notebook/i}).first().click();
 await page.getByRole("button",{name:"Find other unfinished conversations"}).click();
 await page.locator("[data-discovered-recovery]").waitFor();
 await page.screenshot({path:join(out,"orphan-discovery-en.png")});
 await page.getByRole("button",{name:"Open unfinished conversation"}).click();
 await page.locator("[data-recoverable-turn]").waitFor();
 assert.equal(sends,2,"opening an unfinished conversation must not send another model request");
 await page.screenshot({path:join(out,"orphan-open-en.png")});
 assert.deepEqual(errors,[]);
 writeFileSync(join(out,"acceptance.json"),JSON.stringify({pass:true,scope:"D UI scripted lifecycle; actual native/read-only source locate and browser; not B or model quality",fixture:accepted.fixture,events,sends,locates,continuations,errors},null,2));
}catch(e){
 await page.screenshot({path:join(out,"failure.png")}).catch(()=>{});
 writeFileSync(join(out,"acceptance.json"),JSON.stringify({pass:false,error:String(e),events,sends,locates,continuations,errors},null,2));throw e;
}finally{await browser.close();await runtime.close();}
