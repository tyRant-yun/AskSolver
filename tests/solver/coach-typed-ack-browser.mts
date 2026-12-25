/* Targeted D-only typed ACK gate. Real Product source, real native read,
 * real rendered combo/panel and browser ACK payload. B lifecycle response is
 * deliberately scripted; independent runtime reread is E's joint gate. */
import {startRuntime} from "../../runtime/server.ts";
import {managedStudies} from "../../runtime/analysis/managed-studies.ts";
import {chromium} from "playwright";
import {once} from "node:events";
import {createHash,randomUUID} from "node:crypto";
import {mkdirSync,readFileSync,copyFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {presentationTarget,presentationAck,turnAttempt} from "../../contracts/research-harness.ts";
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
const errors:string[]=[];
page.on("pageerror",e=>errors.push(e.message));
await page.route("**/*",r=>{
 const u=new URL(r.request().url());
 return ["localhost","127.0.0.1"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?r.continue():r.abort();
});
const prepared=await (await fetch(base+"/api/research/agent",{method:"POST",headers:{"x-riverline-session":token,"content-type":"application/json","Origin":base},body:JSON.stringify({action:"locate",target:{studyId:identity.studyId,path:identity.path,seat:identity.seat,panel:"strategy",combo:accepted.publicCombo}})})).json();
assert(prepared.ok,JSON.stringify(prepared));
const positive=presentationTarget.parse({identity,panel:"strategy",combo:prepared.data.combo});
const negative=presentationTarget.parse({...positive,identity:{...positive.identity,encoding:"deliberately-wrong-fixture-encoding"}});
let sends=0;const observed:any[]=[];let pending:any;
await page.route("**/api/research/agent",async r=>{
 const b=r.request().postDataJSON();
 if(b.action==="recoverable-turns")return r.fulfill({contentType:"application/json",body:JSON.stringify({ok:true,data:[]})});
 if(b.action==="ack"){
   assert(pending);assert.equal(b.turn,pending.turn);assert.equal(b.id,pending.requestId);
   if(pending.status==="rendered"){
     assert.deepEqual(b.actual,pending.actual,"actual must come from exact independently loaded archive view");
     assert.equal(b.focus.studyId,identity.studyId);assert.deepEqual(b.focus.path,identity.path);
     assert.equal(b.focus.panel,"strategy");assert.equal(b.focus.seat,identity.seat);
     assert.equal(b.focus.combo.match(/../g).sort().join(""),positive.combo!.match(/../g)!.sort().join(""));
   }else{
     assert.equal(b.actual,null,"invalid loaded source must not echo requested proof");
     assert.equal(b.focus,null);
   }
   observed.push({status:pending.status,actual:b.actual,focus:b.focus});
   return r.fulfill({contentType:"application/json",body:JSON.stringify({ok:true,data:{}})});
 }
 if(b.action!=="start-turn")return r.continue();
 const proof=sends++===0?positive:negative;
 const requestId=randomUUID(),turn=b.request.turn;
 const running=turnAttempt.parse({version:"asksolver-harness/1",conversation:b.conversation,turn,attempt:randomUUID(),parentAttempt:null,state:"running",failure:"none",authorizationScopeSha256:sha("scripted"),frozenIdentity:null,viewRevision:null,coverage:{state:"unanswered",verified:[],missing:["ANSWER"]},budget:null,evidence:[],sideEffectIds:[],recovery:"none"});
 const valid=proof===positive;
 pending=presentationAck.parse({version:"asksolver-harness/1",turn,requestId,viewRevision:randomUUID(),target:proof,status:valid?"rendered":"unavailable",actual:valid?proof:null});
 const terminal=turnAttempt.parse(valid?{...running,state:"complete",coverage:{state:"complete",verified:[],missing:[]}}:{...running,state:"partial",failure:"tool-failure",coverage:{state:"partial",verified:[],missing:["RANGE_EVIDENCE_INCOMPLETE"]},recovery:"none"});
 const lines=[{type:"attempt",attempt:running},{type:"display",command:{...prepared.data,id:requestId,proofTarget:proof}},{type:"presentation-ack",ack:pending},{type:"attempt",attempt:terminal},{type:"done",result:{answer:valid?"Scripted source request verified by the rendered workbench.":"Scripted rejected source request; no current source is claimed.",context:"D typed probe"}}];
 return r.fulfill({contentType:"application/x-ndjson",body:lines.map(l=>JSON.stringify(l)).join("\n")+"\n"});
});
try{
 await page.goto(base+root.route);await page.locator(".hu-research-workbench").waitFor();
 await page.locator("button.rl-tutor-launch").click();
 await page.getByRole("button",{name:"模型设置",exact:true}).click();
 await page.locator(".rl-profile-fields select").first().selectOption("compatible");
 await page.locator('.rl-profile-fields input[maxlength="128"]').fill("d-typed-ack-fixture");
 await page.locator('input[type="url"]').fill("http://127.0.0.1:9/v1/chat/completions");
 await page.getByRole("button",{name:"返回问答",exact:true}).click();
 const send=async(q:string)=>{
  await page.locator(".rl-tutor textarea, #rl-research-assistant textarea").last().fill(q);
  await page.locator(".rl-send .rl-tutor-primary").click();
 };
 await send("请定位并展示这手牌在河牌的策略。");
 const rendered=page.locator('[data-presentation-ack="rendered"]');
 await rendered.waitFor({timeout:30000});assert.equal(await rendered.getAttribute("data-current"),"true");
 assert.equal(observed.length,1);
 await page.screenshot({path:join(out,"typed-positive-real-render-zh.png")});
 await page.locator(".product-language-select").selectOption("en");
 await page.getByText("Source view verified",{exact:true}).waitFor();
 await page.screenshot({path:join(out,"typed-positive-real-render-en.png")});
 await page.locator(".rl-present-controls button").click();
 await page.getByText("Previous source view verified",{exact:true}).waitFor();
 assert.equal(await rendered.getAttribute("data-current"),"false");
 await send("Try the deliberately wrong source fingerprint.");
 const bad=page.locator('[data-presentation-ack="unavailable"]');
 await bad.waitFor({timeout:30000});assert.equal(await bad.getAttribute("data-current"),"false");
 assert.equal(observed.length,2);assert.equal(await page.locator(".rl-present-controls").count(),0);
 await page.locator("[data-agent-coverage=partial]").waitFor();
 assert.equal(await page.locator("[data-recoverable-turn]").count(),0);
 assert(await page.getByText("The archive lacks some legal rows; retrying will not fill them.",{exact:true}).isVisible());
 await page.screenshot({path:join(out,"typed-negative-no-render-en.png")});
 assert.deepEqual(errors,[]);
 writeFileSync(join(out,"acceptance.json"),JSON.stringify({pass:true,scope:"D actual loaded native source/rendered combo and UI ACK payload; scripted B wire, no model or B runtime-quality claim",observed,fixture:accepted.fixture,errors},null,2));
}catch(e){
 await page.screenshot({path:join(out,"failure.png")}).catch(()=>{});
 writeFileSync(join(out,"acceptance.json"),JSON.stringify({pass:false,error:String(e),observed,errors},null,2));throw e;
}finally{await browser.close();await runtime.close();}