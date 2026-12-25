/** Independent fault-injection at authenticated real application HTTP boundary.
 * Uses local scripted provider, public controlled archive and isolated profile.
 */
import assert from "node:assert/strict";
import {createServer,type ServerResponse} from "node:http";
import {once} from "node:events";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
const [source,stage,fixture,out]=process.argv.slice(2).map(p=>resolve(p));
assert(source&&stage&&fixture&&out);
assert(!existsSync(out));mkdirSync(out,{recursive:true});
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const ix=JSON.parse(readFileSync(join(fixture,"index.json"),"utf8"));
for(const r of ix.files)assert.equal(sha(join(fixture,r.name)),r.sha256);
const sourceHead=execFileSync("git",["rev-parse","HEAD"],{cwd:source,encoding:"utf8"}).trim();
assert.equal(execFileSync("git",["status","--porcelain","--untracked-files=no"],{cwd:source,encoding:"utf8"}).trim(),"","exact committed source only");
const get=(p:string)=>import(pathToFileURL(join(source,p)).href);
const {startRuntime}=await get("runtime/server.ts");
const {turnAttempt}=await get("contracts/research-harness.ts");
const fixtureReceipt=JSON.parse(readFileSync(join(fixture,"policy-receipt.json"),"utf8"));
const studyId=fixtureReceipt.manifestSha256,path=ix.path,seat=0;
const focus={studyId,path,seat,panel:"strategy"};
const question="这个节点的行动频率是多少？先只说已有策略，不计算 EV。";
const groupQuestion="我这手前门花和转牌才形成的后门花都能听牌，为什么打法不一样？明确比较两类范围。";
const originalFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=(i:any,init:any)=>{
 const h=new URL(typeof i==="string"?i:i instanceof URL?i.href:i.url).hostname;
 if(h!=="127.0.0.1"&&h!=="localhost")throw Error("non-loopback forbidden by independent gate");
 return originalFetch(i,init);
};
type Fault="length"|"empty"|"401"|"429"|"503"|"socket"|"sse-cut"|"protocol"|"duplicate"|"synth-tool"|"cache-scope"|"group-structural"|"group-429"|"off-seat"|"budget"|"bad-combo"|"missing-group"|"hold"|"good";
let fault:Fault="good";
let bodies:any[]=[];
let held:ServerResponse|undefined;
let holdNotify:()=>void=()=>{};
let notifyHeld=Promise.resolve();
const send=(r:ServerResponse,obj:unknown,status=200)=>{r.writeHead(status,{"Content-Type":"application/json"});r.end(JSON.stringify(obj));};
const toolCall=(id:string)=>({id,type:"function",function:{name:"range_report",arguments:JSON.stringify({studyId,path,seat})}});
const response=(calls:number)=>({choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:Array.from({length:calls},(_,i)=>toolCall("test-read-"+i))}}],usage:{prompt_tokens:20,completion_tokens:10}});
const final={choices:[{finish_reason:"stop",message:{content:"当前节点的已保存策略可以分析；尚未计算价值，不把缺少的EV当零。"}}],usage:{prompt_tokens:12,completion_tokens:12}};
const provider=createServer(async(req,res)=>{
 let body="";for await(const c of req)body+=c.toString();
 const data=JSON.parse(body);bodies.push(data);const i=bodies.length-1;
 if(fault==="bad-combo"){
  send(res,{choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"bad-combo-"+i,type:"function",function:{name:"combo_inspect",arguments:JSON.stringify({studyId,path,seat,combo:"6h5h"})}}]}}],usage:{completion_tokens:7}});return;
 }
 if(fault==="budget"){
  const q={studyId,path:i%2===0?path:[1,1,"2h"],seat:i%2};
  send(res,{choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"budget-"+i,type:"function",function:{name:"range_report",arguments:JSON.stringify(q)}}]}}]});return;
 }
 if(i===0){
  if(fault==="group-structural"||fault==="group-429"){
   const filter=(street:string,draw:string,suit:string)=>({kind:"flush-draw",street,draw,suit,privateCards:2});
   const q={studyId,path,seat,left:{id:"front",filter:{allOf:[filter("flop-origin","direct","s"),filter("current","direct","s")]}},right:{id:"back",filter:{allOf:[filter("flop-origin","backdoor","h"),filter("current","direct","h")]}},match:"same-ranks-and-current-made",matchedWeight:"common-min"};
   send(res,{choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"group-read",type:"function",function:{name:"range_contrast",arguments:JSON.stringify(q)}}]}}],usage:{completion_tokens:10}});return;
  }
  if(fault==="off-seat"){
   send(res,{choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:[{id:"unasked-seat",type:"function",function:{name:"range_analyze",arguments:JSON.stringify({studyId,path,seat:1,includeValues:false,groups:[{id:"whole",filter:{allOf:[]}}]})}}]}}],usage:{completion_tokens:10}});return;
  }
  if(fault==="cache-scope"){
   const reqs=[[0,false],[1,false],[0,true]];
   send(res,{choices:[{finish_reason:"tool_calls",message:{content:null,tool_calls:reqs.map(([seat,includeValues],n)=>({id:"scope-"+n,type:"function",function:{name:"range_analyze",arguments:JSON.stringify({studyId,path,seat,includeValues,groups:[{id:"whole",filter:{allOf:[]}}]})}}))}}],usage:{completion_tokens:10}});return;
  }
  send(res,response(fault==="duplicate"?2:1));return;
 }
 if(i>1){send(res,fault==="synth-tool"?response(1):final);return;}
 switch(fault){
 case "synth-tool":
 case "length":send(res,{choices:[{finish_reason:"length",message:{content:"尚未完整"}}],usage:{completion_tokens:3}});break;
 case "empty":send(res,{choices:[{finish_reason:"stop",message:{content:""}}],usage:{completion_tokens:0}});break;
 case "401":send(res,{error:"invalid fixture key"},401);break;
 case "group-429":
 case "429":send(res,{error:"fixture busy"},429);break;
 case "503":send(res,{error:"fixture unavailable"},503);break;
 case "socket":res.destroy();break;
 case "sse-cut":res.writeHead(200,{"Content-Type":"text/event-stream"});res.end('data: {"choices":[{"delta":{"content":"unfinished"}}]}\n\n');break;
 case "protocol":send(res,{choices:[]});break;
 case "hold":held=res;holdNotify();break;
 case "cache-scope":send(res,final);break;
 default:send(res,final);
 }
});
provider.listen(0,"127.0.0.1");await once(provider,"listening");
const providerUrl="http://127.0.0.1:"+(provider.address() as {port:number}).port+"/chat/completions";
const config={provider:"compatible",model:"independent-loopback-fixture",key:"E_GATE_SECRET_NOT_A_REAL_KEY",endpoint:providerUrl,researchBudget:"standard"};
const evidence:any={pass:false,productCommit:sourceHead,fixture:ix,stagePin:sha(join(stage,"compact/manifest.json")),provider:"scripted",cases:[]};
let runtime:any;
const selected=new Set((process.env.ASKSOLVER_E_CASES??"").split(",").filter(Boolean));
const enabled=(id:string)=>!selected.size||selected.has(id);
let base="",headers:any;
const profile=join(out,"profile");
const findDir=(parent:string,name:string):string|undefined=>{
 if(!existsSync(parent))return;
 for(const x of readdirSync(parent,{withFileTypes:true})){
  if(!x.isDirectory())continue;
  if(x.name===name)return join(parent,x.name);
  const f=findDir(join(parent,x.name),name);if(f)return f;
 }
};
process.env.ASKSOLVER_RESEARCH_FILE=join(out,"research-access.json");
delete process.env.ASKSOLVER_AGENT_DEV_TRACE;delete process.env.RIVERLINE_RESEARCH_FILE;
async function boot(){
 runtime=startRuntime({directory:profile,compact:{root:stage,pin:evidence.stagePin,adapter:sha(join(stage,"compact-entry.py"))},policyHost:{python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true},port:0,serve:true,frontendDirectory:join(stage,"dist")});
 await once(runtime.server,"listening");
 base="http://127.0.0.1:"+runtime.server.address().port;
 const token=(await(await fetch(base+"/api/analysis/session")).json()).token;headers={"x-riverline-session":token,"Content-Type":"application/json",Origin:base};
}
const agent=(body:unknown,signal?:AbortSignal)=>fetch(base+"/api/research/agent",{method:"POST",headers,body:JSON.stringify(body),signal});
const lines=(t:string)=>t.trim().split("\n").filter(Boolean).map(x=>JSON.parse(x));
const receipt=(events:any[])=>turnAttempt.parse(events.filter(e=>e.type==="attempt").at(-1)?.attempt);
const ask=(turn=randomUUID())=>({turn,config,focus,question,history:[]});
const start=(conversation:string,q:any,signal?:AbortSignal)=>agent({action:"start-turn",conversation,request:q},signal);
async function testCase(id:string,f:Fault,fn:(ev:any[],a:any,c:string,q:any)=>Promise<void>|void){
 if(!enabled(id))return;
 fault=f;bodies=[];
 const c=randomUUID(),q=ask(),beg=performance.now();if(f==="budget")q.config={...q.config,researchBudget:"quick"};if(f==="missing-group"||f==="group-structural"||f==="group-429")q.question=groupQuestion;if(f==="cache-scope")q.question=groupQuestion+" 同时对照双方范围和对手在同一节点的策略，必要时计算我的行动 EV。";
 let got:any;
 try{
  const ev=lines(await(await start(c,q)).text());const a=receipt(ev);got=a;
  assert.equal(a.conversation,c);assert.equal(a.turn,q.turn);
  assert.equal(a.sideEffectIds.length,0);
  assert.ok(a.budget&&a.budget.providerRequests===bodies.length,"attempted API requests must include failures");
  if(f!=="bad-combo")assert.ok(a.evidence.length>0,"evidence from real reader required");
  await fn(ev,a,c,q);
  evidence.cases.push({id,pass:true,requests:bodies.length,attempt:got,ms:performance.now()-beg});
 }catch(e){evidence.cases.push({id,pass:false,error:String(e),requests:bodies.length,attempt:got,ms:performance.now()-beg});}
}
try{
 await boot();
 const imp=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest:studyId,name:"controlled-policy.rls"}),{method:"POST",headers:{"x-riverline-session":headers["x-riverline-session"]},body:readFileSync(join(fixture,"controlled-policy.rls"))});
 assert.ok(imp.ok,await imp.text());
 for(const [id,f] of [["F01","empty"],["F02","length"]] as const){
  await testCase(id,f,(ev,a)=>{
   assert.equal(bodies.length,3);assert.equal(a.state,"complete");assert.equal(a.budget.synthesis,true);
   assert.equal(bodies[2].tools,undefined);assert.equal(bodies[2].messages.some((m:any)=>m.role==="tool"),false);
   assert.equal(ev.at(-1).type,"done");
  });
 }
 await testCase("F04/auth","401",(_,a)=>{assert.equal(bodies.length,2);assert.equal(a.failure,"provider-auth");assert.equal(a.recovery,"none");assert.notEqual(a.state,"complete");});
 await testCase("F05/rate-limit","429",async(_,a,c,q)=>{
  assert.equal(bodies.length,2);assert.equal(a.failure,"provider-rate-limit");assert.equal(a.recovery,"explicit-continue");
  const other=await(await agent({action:"recoverable-turns",conversation:randomUUID(),config})).json();assert.deepEqual(other.data,[]);
  const listing=await(await agent({action:"recoverable-turns",conversation:c,config})).json();assert.equal(listing.data.length,1);
  // New physical node cannot resume old aim or query. This is not an automatic retry.
  const invalid=lines(await(await agent({action:"continue-turn",conversation:c,parentAttempt:a.attempt,request:{...q,turn:randomUUID(),focus:{...focus,path:[1,1,"2h"]}}})).text());
  assert.equal(invalid[0].type,"error");assert.equal(bodies.length,2);
  const continued=receipt(lines(await(await agent({action:"continue-turn",conversation:c,parentAttempt:a.attempt,request:{...q,turn:randomUUID()}})).text()));
  assert.equal(continued.parentAttempt,a.attempt);assert.equal(continued.state,"complete");assert.equal(bodies.length,3);
  assert.ok(continued.evidence.some((e:any)=>e.read==="verified-reuse"));
  const dup=lines(await(await agent({action:"continue-turn",conversation:c,parentAttempt:a.attempt,request:{...q,turn:randomUUID()}})).text());assert.equal(dup[0].type,"error");assert.equal(bodies.length,3);
 });
 await testCase("F05/server","503",(_,a)=>{assert.equal(bodies.length,2);assert.equal(a.failure,"provider-server");assert.notEqual(a.state,"complete");});
 await testCase("F03/socket","socket",(_,a)=>{assert.equal(bodies.length,2);assert.equal(a.failure,"provider-network-unknown-spend");assert.notEqual(a.state,"complete");assert.equal(a.budget.providerRequests,2);});
 await testCase("F04/protocol","protocol",(_,a)=>{assert.equal(bodies.length,2);assert.equal(a.failure,"provider-protocol");assert.notEqual(a.state,"complete");});
 await testCase("F08","duplicate",(_,a)=>{assert.equal(bodies.length,2);assert.equal(a.state,"complete");assert.ok(a.budget.reusedReads>0||a.budget.rejectedToolAttempts>0,"duplicate tool read must reuse verified identity or reject");});
 await testCase("F03/sse-cut","sse-cut",(_,a)=>{assert.equal(bodies.length,2);assert.equal(a.failure,"provider-network-unknown-spend");assert.notEqual(a.state,"complete");assert.equal(a.budget.providerRequests,2);});
 await testCase("F11","synth-tool",(_,a)=>{assert.equal(bodies.length,3);assert.equal(bodies[2].tools,undefined);assert.notEqual(a.state,"complete");assert.equal(a.sideEffectIds.length,0);});
 await testCase("F17","cache-scope",(_,a)=>{
  assert.equal(bodies.length,2);assert.notEqual(a.state,"complete","a whole-range query is not proof of the requested two group comparison");
  const toolResults=bodies[1].messages.filter((m:any)=>m.role==="tool").map((m:any)=>JSON.parse(m.content));
  assert.equal(toolResults.length,3);assert.ok(toolResults.every((r:any)=>r.ok));
  const ids=toolResults.map((r:any)=>r.data.proof.identity);
  assert.deepEqual(ids.map((p:any)=>p.seat),[0,1,0]);
  assert.deepEqual(ids.map((p:any)=>p.valueAvailability),["deferred","deferred","fixed-policy-ready"]);
  assert.notEqual(ids[2].evaluatorSha256,null);
  assert.ok(toolResults.every((r:any)=>r.data.proof.cache==="read"),"incomplete legal support cannot be falsely marked immutable exact cache hit");
 });
 await testCase("F16","budget",(_,a)=>{
  assert.ok(bodies.length<=3,"quick request cap must never be exceeded");
  assert.notEqual(a.state,"complete","provider never supplied a complete answer");
  assert.ok(a.budget.providerRequests<=a.budget.limitRequests);
  assert.ok(a.budget.chargedCompletionUpperBound>0,"missing usage cannot imply zero charged output");
 });
 await testCase("F12","bad-combo",(_,a)=>{
  assert.notEqual(a.state,"complete","repeated invalid query without an answer cannot be complete");
  assert.ok(bodies.length<=a.budget.limitRequests);
  const results=bodies.flatMap(b=>b.messages.filter((m:any)=>m.role==="tool").map((m:any)=>JSON.parse(m.content)));
  assert.ok(results.some(r=>!r.ok),"at least one absent combo must be rejected");
  assert.ok(results.every(r=>!r.ok),"missing physical combo cannot appear as valid evidence");
 });
 await testCase("F14/explicit-group-missing","missing-group",(_,a)=>{
  assert.equal(bodies.length,2);
  assert.notEqual(a.state,"complete","range.report is not substantiation of the explicitly requested group contrast");
  assert.notEqual(a.coverage.state,"complete");assert.ok(a.coverage.missing.length>0);
  assert.ok(a.evidence.every((e:any)=>e.operation!=="range.contrast"&&e.operation!=="range.analyze"));
 });
 await testCase("F17/opponent-unasked","off-seat",(_,a)=>{
  const got=bodies.flatMap(b=>b.messages.filter((m:any)=>m.role==="tool").map((m:any)=>JSON.parse(m.content)));
  assert.ok(got.length>=1&&got.every(r=>!r.ok),"focus seat alone must not authorize a contrary seat without user intent");
  assert.ok(a.evidence.every((e:any)=>e.identity.seat!==1),"no unauthorized opponent evidence may leak");
 });
 await testCase("F21/structural-no-continue","group-structural",async(ev,a,c)=>{
  assert.equal(bodies.length,2);assert.equal(a.state,"partial");assert.equal(a.coverage.state,"partial");
  assert.equal(a.recovery,"none","a completed observed explanation cannot recover missing archived physical rows by paying again");
  assert.ok(a.evidence.some((e:any)=>e.operation==="range.contrast"));
  const done=ev.find((x:any)=>x.type==="done");assert.ok(done?.result?.answer,"observed explanation remains visible");
  const list=await(await agent({action:"recoverable-turns",conversation:c,config})).json();assert.deepEqual(list.data,[]);
 });
 await testCase("F22/group-429-recovery","group-429",async(_,a,c,q)=>{
  assert.equal(bodies.length,2);assert.equal(a.state,"partial");assert.equal(a.failure,"provider-rate-limit");
  assert.equal(a.recovery,"explicit-continue");
  const list=await(await agent({action:"recoverable-turns",conversation:c,config})).json();assert.equal(list.data.length,1);
  const b=receipt(lines(await(await agent({action:"continue-turn",conversation:c,parentAttempt:a.attempt,request:{...q,turn:randomUUID()}})).text()));
  assert.equal(b.parentAttempt,a.attempt);assert.equal(b.state,"partial");assert.equal(b.recovery,"none","provider recovered but structural archive coverage remains unavailable");
  assert.equal(bodies.length,3);assert.equal(b.sideEffectIds.length,0);
 });
 // Actual application control endpoints and streamed attempt IDs.
 for(const explicit of [true,false]){
  const id=explicit?"F06":"F07";if(!enabled(id))continue;fault="hold";bodies=[];
  const c=randomUUID(),q=ask(),controller=new AbortController();let initial:any;
  notifyHeld=new Promise<void>(r=>holdNotify=r);
  const beg=performance.now();
  try{
   const timer=setTimeout(()=>controller.abort(),15000);const r=await start(c,q,controller.signal);assert.ok(r.body);
   const reader=r.body.getReader(),dec=new TextDecoder();let buf="";
   const first=async()=>{for(;;){
    const b=await reader.read();if(b.done)throw Error("no running attempt event");buf+=dec.decode(b.value,{stream:true});
    const complete=buf.split("\n");buf=complete.pop()!;for(const l of complete){const e=JSON.parse(l);if(e.type==="attempt"){initial=turnAttempt.parse(e.attempt);return;}}
   }};
   await first();assert.equal(initial.state,"running");
   await Promise.race([notifyHeld,new Promise((_,rej)=>setTimeout(()=>rej(Error("provider did not reach hold")),10000))]);
   if(explicit){
    const cancel=await(await agent({action:"cancel-turn",conversation:c,turn:q.turn,attempt:initial.attempt})).json();
    assert.equal(cancel.ok,true);
   }
   clearTimeout(timer);controller.abort();
   // Inject exactly one fault: transport disconnect. Leave the provider open
   // until the host observes that disconnect; destroying both sides races with
   // a provider-network-unknown-spend classification rather than F07.
   let list:any;
   for(let poll=0;poll<12;poll++){
    await new Promise(r=>setTimeout(r,250));
    list=await(await agent({action:"recoverable-turns",conversation:c,config})).json();
    if(explicit||list.data?.length)break;
   }
   held?.destroy();held=undefined;
   if(explicit)assert.deepEqual(list.data,[]);
   else{assert.equal(list.data.length,1);assert.equal(list.data[0].attempt.failure,"interrupted");}
   assert.equal(bodies.length,2);
   evidence.cases.push({id,pass:true,ms:performance.now()-beg,requests:bodies.length,recoverable:list.data.length});
  }catch(e){controller.abort();held?.destroy();held=undefined;evidence.cases.push({id,pass:false,error:String(e),requests:bodies.length});}
 }
 await testCase("F10/cold-checkpoint","503",async(_,a,c,q)=>{
  assert.equal(a.recovery,"explicit-continue");
  const dir=findDir(profile,"agent-turn-checkpoints");assert.ok(dir,"production profile must persist bounded sidecar");
  const checkpoint=join(dir,a.attempt+".json");assert.ok(existsSync(checkpoint));
  const raw=readFileSync(checkpoint,"utf8"),obj=JSON.parse(raw);
  obj.body.checkpoint.question="E tamper";
  writeFileSync(checkpoint,JSON.stringify(obj));
  try{
   const denied=await(await agent({action:"recoverable-turns",conversation:c,config})).json();
   assert.deepEqual(denied.data,[]);assert.equal(bodies.length,2);
  }finally{writeFileSync(checkpoint,raw);}
  await runtime.close();runtime=undefined;await boot();
  const valid=await(await agent({action:"recoverable-turns",conversation:c,config})).json();assert.equal(valid.data.length,1);
  const reopened=receipt(lines(await(await agent({action:"continue-turn",conversation:c,parentAttempt:a.attempt,request:{...q,turn:randomUUID()}})).text()));
  assert.equal(reopened.parentAttempt,a.attempt);assert.equal(reopened.state,"complete");assert.equal(bodies.length,3);
  assert.ok(reopened.evidence.some((e:any)=>e.read==="authenticated"),"cold continuation must revalidate evidence locally");
  assert.equal(existsSync(checkpoint),false);
 });
 const sidecar=findDir(profile,"agent-turn-checkpoints");
 const traceDir=findDir(profile,"agent-dev-trace");
 const noSecret=(value:string)=>!value.includes(config.key)&&!value.includes(providerUrl)&&!value.includes("reasoning_content");
 const leakPaths:string[]=[];
 const checkSidecar=(dir:string)=>{if(!existsSync(dir))return;for(const f of readdirSync(dir)){if(f.endsWith(".json")&&!noSecret(readFileSync(join(dir,f),"utf8")))leakPaths.push(f);}};
 if(sidecar)checkSidecar(sidecar);
 if(enabled("F18"))evidence.cases.push({id:"F18",pass:!!sidecar&&noSecret(JSON.stringify(evidence))&&!leakPaths.length&&!traceDir,leakPaths,tracePresent:!!traceDir,checkpointDirectoryPresent:!!sidecar});
 evidence.pass=evidence.cases.length>0&&evidence.cases.every((c:any)=>c.pass);
}finally{
 if(runtime)await runtime.close();
 provider.closeAllConnections();await new Promise<void>(r=>provider.close(()=>r()));
 globalThis.fetch=originalFetch;
 writeFileSync(join(out,"acceptance.json"),JSON.stringify(evidence,null,2)+"\n");
}
assert(evidence.pass,"Independent lifecycle gate failed; inspect evidence");
