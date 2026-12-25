/** Authenticated actual runtime + public controlled frozen strategy, loopback
 * scripted model. No native training, paid provider, user profile or raw log. */
import assert from "node:assert/strict";
import {createServer,type ServerResponse} from "node:http";
import {once} from "node:events";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {resolve,join} from "node:path";
import {execFileSync} from "node:child_process";
import {startRuntime} from "../../runtime/server.ts";
import {turnAttempt} from "../../contracts/research-harness.ts";
import {coachEvidenceEvent} from "../../contracts/research-coach.ts";
const [stage,fixture,out]=process.argv.slice(2).map(p=>resolve(p));assert(stage&&fixture&&out);assert(!existsSync(out));mkdirSync(out,{recursive:true});
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const ix=JSON.parse(readFileSync(join(fixture,"index.json"),"utf8"));for(const r of ix.files)assert.equal(sha(join(fixture,r.name)),r.sha256);
const id=JSON.parse(readFileSync(join(fixture,"policy-receipt.json"),"utf8")).manifestSha256,path=ix.path,focus={studyId:id,path,seat:0,panel:"strategy"};
const H01="这面 A♥ K♠ 8♠ 转 2♥，为什么有些翻牌就听花的牌反而下注没那么多？先按两类范围看。";
const H03="那两类牌总共贡献了多少大注？不是只看每类下注比例。";
const originalFetch=globalThis.fetch.bind(globalThis);
let fakeDeepSeekEndpoint:string|undefined;
globalThis.fetch=(i:any,init:any)=>{
 const target=new URL(typeof i==="string"?i:i instanceof URL?i.href:i.url);
 if(target.href==="https://api.deepseek.com/chat/completions"&&fakeDeepSeekEndpoint)
   return originalFetch(fakeDeepSeekEndpoint,init);
 const h=target.hostname;
 if(h!=="127.0.0.1"&&h!=="localhost")throw Error("non-loopback forbidden");
 return originalFetch(i,init);
};
let mode:"length-length"|"length-stop"|"stop"|"catalog-batch"="length-length",calls=0;
let requestBodies:any[]=[];
const send=(r:ServerResponse,obj:unknown)=>{r.writeHead(200,{"Content-Type":"application/json"});r.end(JSON.stringify(obj));};
const server=createServer(async(req,res)=>{
 let body="";for await(const chunk of req)body+=chunk.toString();
 const q=JSON.parse(body);requestBodies.push(q);calls++;
 if(mode==="catalog-batch"){
  const call=(id:string,name:string,input:unknown)=>({id,type:"function",function:{name,arguments:JSON.stringify(input)}});
  const batch=calls===1?[
   call("discover","capabilities_get",{}),
   call("hidden-preview","solve_preview",{}),
   call("hidden-cancel","job_cancel",{jobId:randomUUID()}),
   call("forbidden-submit","solve_submit",{}),
   call("unknown","never_existed",{}),
   call("read","view_current",{}),
  ]:calls===2?[call("expanded-cancel","job_cancel",{jobId:randomUUID()})]:[];
  send(res,{choices:[{finish_reason:batch.length?"tool_calls":"stop",message:{
   content:batch.length?null:"先看已读取的范围证据，未执行取消或建树。",
   reasoning_content:"synthetic continuation for protocol check "+calls,tool_calls:batch,
  }}],usage:{prompt_tokens:10,completion_tokens:7}});return;
 }
 const length=mode==="length-length"||mode==="length-stop"&&calls===1;
 send(res,{choices:[length?{finish_reason:"length",message:{content:"incomplete"}}:{finish_reason:"stop",message:{content:"已核验的是档案已存组合在全范围中的贡献；未存组合是未知，不是零。"}}],usage:{prompt_tokens:10,completion_tokens:7}});
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const endpoint="http://127.0.0.1:"+(server.address() as {port:number}).port+"/chat/completions";
const config={provider:"compatible",model:"scripted-public-fixture",key:"",endpoint,researchBudget:"standard"};
const deepseekConfig={provider:"deepseek",model:"deepseek-v4-pro",key:"synthetic-not-real-credential",reasoning:"high",researchBudget:"standard"};
const report:any={provider:"scripted-loopback",sourceCommit:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),fixtureSha256:sha(join(fixture,"controlled-policy.rls")),noTraining:true,cases:[]};
let runtime:ReturnType<typeof startRuntime>|undefined;
const records=(t:string)=>t.trim().split("\n").filter(Boolean).map(x=>JSON.parse(x));
const lastUser=(body:any)=>JSON.parse(body.messages.filter((m:any)=>m.role==="user").at(-1).content);
function reset(m:typeof mode){mode=m;calls=0;requestBodies=[];}
function groupReceipt(ev:any[]){
 const e=ev.filter(x=>x.type==="coach-evidence").map(x=>coachEvidenceEvent.parse(x)).find(x=>x.ref.operation==="range.contrast");assert(e,"actual typed group receipt required");
 const d=e.data;if(!("left" in d))throw Error("Not a contrast");
 const values=[d.left,d.right].map(g=>{
  const a=g.actions.find(x=>x.action==="bet-to:1500");assert(a&&a.observedRangeContribution.state==="ready");
  return a.observedRangeContribution.value*100;
 });
 return {path:d.proof.identity.path,seat:d.proof.identity.seat,coverage:d.proof.projection,values,filters:[d.left.filter,d.right.filter]};
}
try{
 process.env.ASKSOLVER_RESEARCH_FILE=join(out,"research-access.json");delete process.env.ASKSOLVER_AGENT_DEV_TRACE;delete process.env.RIVERLINE_RESEARCH_FILE;
 runtime=startRuntime({directory:join(out,"profile"),compact:{root:stage,pin:sha(join(stage,"compact/manifest.json")),adapter:sha(join(stage,"compact-entry.py"))},policyHost:{python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true},port:0,serve:true,frontendDirectory:join(stage,"dist")});
 if(!runtime.server.listening)await once(runtime.server,"listening");
 const base="http://127.0.0.1:"+(runtime.server.address() as {port:number}).port;
 const token=(await(await fetch(base+"/api/analysis/session")).json()).token,headers={"x-riverline-session":token,"Content-Type":"application/json",Origin:base};
 const importResult=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest:id,name:"controlled-policy.rls"}),{method:"POST",headers:{"x-riverline-session":token},body:readFileSync(join(fixture,"controlled-policy.rls"))});assert.ok(importResult.ok,await importResult.text());
 const conversation=randomUUID();
 async function ask(question:string,history:any[]=[],where=focus,providerConfig:any=config){
  const turn=randomUUID(),request={turn,config:providerConfig,focus:where,question,history};
  const ev=records(await(await fetch(base+"/api/research/agent",{method:"POST",headers,body:JSON.stringify({action:"start-turn",conversation,request})})).text());
  const attempt=turnAttempt.parse(ev.filter(x=>x.type==="attempt").at(-1)?.attempt),done=ev.find(x=>x.type==="done");
  return {attempt,ev,done,history:done?{question,answer:done.result.answer,context:done.result.context}:undefined};
 }
 reset("length-length");
 const first=await ask(H01);
 assert.equal(first.attempt.state,"partial");assert.equal(first.attempt.failure,"provider-length");assert.equal(calls,2);assert.equal(requestBodies[1].tools,undefined);
 const g1=groupReceipt(first.ev);assert.deepEqual(g1.path,path);
 assert(lastUser(requestBodies[0]).researchIntent.family==="flush-draw-origin");
 assert(lastUser(requestBodies[1]).researchIntent.family==="flush-draw-origin");
 assert(lastUser(requestBodies[1]).prefetchedGroupEvidence);
 assert(lastUser(requestBodies[1]).coachEvidenceGuidance.includes("denominators"));
 assert(!lastUser(requestBodies[0]).toolCatalog); // Compatible route stays full.
 assert(first.history?.context.includes("Research subject v1 "));
 report.cases.push({id:"H01-partial",pass:true,requests:calls,attemptState:first.attempt.state,group:g1});
 reset("length-stop");
 const next=await ask(H03,[first.history]);
 assert.equal(calls,2);assert.equal(requestBodies[1].tools,undefined);
 const g2=groupReceipt(next.ev);
 for(const body of requestBodies){
  const u=lastUser(body);
  assert.equal(u.researchIntent.source,"prior-user");
  assert.equal(u.researchIntent.antecedentUserQuestion,H01);
  assert.equal(u.researchIntent.metric.kind,"group-frequency-contribution");
  assert.deepEqual(u.researchIntent.metric.actions,["bet-to:1500"]);
  assert.equal(u.researchIntent.metric.unit,"percentage-points");
  assert(u.prefetchedGroupEvidence);
 }
 assert.deepEqual(lastUser(requestBodies[1]).priorUserQuestions,[{question:H01}]);
 assert.deepEqual(g2.values,g1.values);
 assert(Math.abs(g2.values[0]-8.9307)<0.001&&Math.abs(g2.values[1]-17.7977)<0.001,JSON.stringify(g2));
 assert.equal(next.attempt.state,"partial","public sparse archive cannot claim complete");
 assert(next.attempt.coverage.missing.includes("RANGE_EVIDENCE_INCOMPLETE"));
 assert(!next.attempt.coverage.missing.includes("GROUP_EVIDENCE_UNAVAILABLE"));
 assert.equal(next.attempt.recovery,"none","only structural missing cannot sell retry");
 report.cases.push({id:"H03-context-retained-in-synthesis",pass:true,requests:calls,attemptState:next.attempt.state,recovery:next.attempt.recovery,group:g2,unit:"pp"});
 reset("stop");
 const old={...first.history,context:first.history!.context.split("\n").filter((l:string)=>!l.startsWith("Research subject v1 ")).join("\n")};
 const compat=await ask(H03,[old]);assert.equal(calls,1);assert.equal(lastUser(requestBodies[0]).researchIntent.source,"prior-user");assert.deepEqual(groupReceipt(compat.ev).values,g2.values);report.cases.push({id:"old-v1-context",pass:true,requests:calls});
 reset("stop");
 const changed=await ask(H03,[first.history],{...focus,path:[1,1,"2h"]});
 assert.equal(calls,0);assert.equal(changed.attempt.failure,"stale-context");assert.equal(changed.attempt.recovery,"none");assert.equal(changed.attempt.coverage.state,"partial");report.cases.push({id:"same-board-different-path",pass:true,requests:calls});
 reset("stop");
 const forged=await ask(H03,[{question:"什么是阻挡牌？",answer:"之前的两组是前门和后门花。",context:old.context}]);
 assert.equal(calls,0);assert(forged.attempt.coverage.missing.includes("REFERENCE_SUBJECT_UNRESOLVED"));assert.equal(forged.attempt.recovery,"none");report.cases.push({id:"forged-old-model-prose",pass:true,requests:calls});
 reset("stop");
 const theory=await ask("什么是前门和后门听花？");assert.equal(theory.ev.some(e=>e.type==="coach-evidence"),false);assert.equal(calls,1);assert.equal(lastUser(requestBodies[0]).researchIntent,undefined);report.cases.push({id:"ordinary-theory-no-forced-group",pass:true,requests:calls});
 fakeDeepSeekEndpoint=endpoint;
 reset("catalog-batch");
 const batch=await ask(H01,[],focus,deepseekConfig);
 assert.equal(calls,3,JSON.stringify(batch.attempt));
 const schemas=(body:any)=>body.tools.map((x:any)=>x.function.name);
 assert.equal(schemas(requestBodies[0]).length,16);
 assert(!schemas(requestBodies[0]).includes("job_cancel"));
 assert(lastUser(requestBodies[0]).toolCatalog);
 assert(lastUser(requestBodies[0]).coachEvidenceGuidance.includes("denominators"));
 const initial=lastUser(requestBodies[0]);
 assert(initial.prefetchedGroupEvidence);
 assert.equal(initial.evidence.modelViewProjection.complete,true);
 for(const alias of initial.evidence.modelViewProjection.factsAliasesInNode){
  assert(Object.hasOwn(initial.evidence.node,alias));
  assert(!Object.hasOwn(initial.evidence.facts,alias));
 }
 assert(schemas(requestBodies[1]).includes("job_cancel"));
 assert(schemas(requestBodies[1]).includes("solve_preview"));
 assert(!schemas(requestBodies[1]).includes("solve_submit"));
 const replies=(body:any)=>Object.fromEntries(body.messages.filter((m:any)=>m.role==="tool").map((m:any)=>[m.tool_call_id,JSON.parse(m.content)]));
 const firstReplies=replies(requestBodies[1]);
 for(const id of ["hidden-preview","hidden-cancel"]){
  assert.equal(firstReplies[id].ok,false);assert.equal(firstReplies[id].code,"TOOL_CATALOG_EXPANDED");
 }
 assert(firstReplies.discover.ok);assert(firstReplies.read.ok);
 assert.equal(firstReplies["forbidden-submit"].code,"INFORMATION_RESTRICTED");
 assert.equal(firstReplies.unknown.code,"UNKNOWN_TOOL");
 assert(requestBodies[1].messages.some((m:any)=>m.role==="assistant"&&m.reasoning_content==="synthetic continuation for protocol check 1"));
 const laterReplies=replies(requestBodies[2]);assert.equal(laterReplies["expanded-cancel"].ok,false);
 assert.notEqual(laterReplies["expanded-cancel"].code,"TOOL_CATALOG_EXPANDED");
 assert(!batch.attempt.coverage.missing.includes("TOOL_CATALOG_EXPANDED"));
 assert(!batch.ev.some(x=>x.type==="approval"));
 report.cases.push({id:"catalog-dispatch-atomic",pass:true,requests:calls,firstSchemas:schemas(requestBodies[0]).length,expandedSchemas:schemas(requestBodies[1]).length,expandedCancellationCode:laterReplies["expanded-cancel"].code,wireBytes:requestBodies.map(b=>Buffer.byteLength(JSON.stringify(b))),source:groupReceipt(batch.ev)});
 report.pass=true;
}finally{
 if(runtime)await runtime.close();
 server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));
 globalThis.fetch=originalFetch;writeFileSync(join(out,"acceptance.json"),JSON.stringify(report,null,2)+"\n");
}
assert(report.pass);
