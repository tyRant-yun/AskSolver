import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {OfflineStudies} from "../../runtime/analysis/offline-study.ts";
import {researchService} from "../../runtime/research/service.ts";
import {runAgent} from "../../runtime/research/agent-engine.ts";
import {askAgent} from "../../contracts/research-agent.ts";
import {lineageResult} from "../../contracts/research-lineage.ts";
import {StudyReader} from "../../runtime/engines/offline-study-reader.ts";
import {studyRange} from "../../contracts/solver/offline-study.ts";
import {lineAttributionPlan} from "../../runtime/research/line-attribution.ts";


const root=process.env.VALUED_QA_PROFILES, core=process.env.VALUED_QA_CORE,
 oldCore=process.env.VALUED_QA_OLD_CORE, python=process.env.VALUED_QA_PYTHON;
const enabled=!!(root&&core&&oldCore&&python);
const path=[0,0,"2c"];
function input(mode:string){
 const data=JSON.parse(readFileSync(join(root!,"new",mode+".json"),"utf8"));
 return {archive:join(root!,"new",mode+".rls"),digest:data.manifestSha256,label:"Public test "+mode};
}
const response=(message:Record<string,unknown>)=>new Response(JSON.stringify({choices:[{finish_reason:message.tool_calls?"tool_calls":"stop",message}]}),{headers:{"Content-Type":"application/json"}});
test("real stored archive + model transport: explicit prior street equity is read, strategy alone never requests values",{skip:!enabled},async(t)=>{
 const lib=new OfflineStudies(()=>true),service=researchService(lib,()=>true),host={python:python!,evaluationRoot:core!,compact:true as const};
 const old=new StudyReader({...host,evaluationRoot:oldCore!},{archive:input("compact").archive,manifestSha256:input("compact").digest,label:"public reference"});
 t.after(async()=>{await old.close();await service.close();await lib.close()});
 const meter:{op:string}[]=[];const original=StudyReader.prototype.request;
 t.mock.method(StudyReader.prototype,"request",function(this:StudyReader,...args:Parameters<StudyReader["request"]>){meter.push({op:args[1].op});return original.apply(this,args)});
 const entry=input("compact");
 await lib.trial(entry,host);await old.start();
 // Test publishes only this isolated synthetic identity; all reads remain native.
 t.mock.method(lib,"hasArchive",async(k:string)=>k==="study-"+entry.digest);
 const expected:Map<number,number[]>=new Map();
 for(const seat of [0,1] as const){
  const values:number[]=[];
  for(let i=0;i<=path.length;i++){
   const p=await old.request(studyRange,{op:"range",path:path.slice(0,i),seat});
   assert.notEqual(p.node.eq[seat],null);
   values.push(p.node.eq[seat]!);
  }
  expected.set(seat,values);
 }
 const focus={studyId:entry.digest,path,seat:0 as const,panel:"strategy" as const};
 const signal=new AbortController().signal,local={focus,revision:"public-stored-combined",signal,guardRead:()=>signal.throwIfAborted(),show:async()=>{throw Error("not requested");}};
 meter.length=0;
 const first=await service.call("view.current",{},false,local);assert(first.ok,JSON.stringify(first));
 assert.equal((first.data as any).node.harnessIdentity.valueAvailability,"stored-deferred");
 assert.equal(meter.filter(e=>e.op==="range"||e.op==="node").length,0);
 const query={studyId:entry.digest,path,seat:0 as const,target:{kind:"range" as const}};
 const strategy=await service.call("range.lineage",query,false,local);
 assert(strategy.ok,JSON.stringify(strategy));
 assert(lineageResult.parse(strategy.data).steps.every(x=>x.rangeEquity===null));
 assert.equal(meter.filter(e=>e.op==="range"||e.op==="node").length,0);
 const makeQ=(question:string)=>askAgent.parse({turn:randomUUID(),question,focus,history:[],uiLocale:"en",config:{provider:"deepseek",key:"public-fixture-not-real",model:"deepseek-v4-flash",reasoning:"low",researchBudget:"standard"},fixedReasoning:true});
 const q=makeQ("Why did OOP and IP equity change here on this line compared with the previous street?");
 const plan=lineAttributionPlan(q,first.data);assert(plan?.queries.every(x=>x.includeValues===true));
 let lineReplies=0,modelCalls=0;
 const answer=await runAgent(q,first.data,async(name,input)=>{
  const r=await service.call(name,input,false,local);
  if(name==="range.lineage"){
   assert(r.ok,JSON.stringify(r));const receipt=lineageResult.parse(r.data);
   assert.equal(receipt.includeValues,true);
   assert.deepEqual(receipt.steps.map(x=>x.rangeEquity),expected.get(receipt.seat));
   assert.equal(receipt.harnessIdentity?.valueAvailability,"archived-ready");
   lineReplies++;
  }
  return r;
 },signal,async(_url,init)=>{
  modelCalls++;const msg=JSON.parse(String(init?.body)).messages.find((x:any)=>x.role==="user"&&x.content.includes("lineAttribution"));
  const ctx=JSON.parse(msg.content);assert.equal(ctx.lineAttribution.complete,true);
  assert.equal(ctx.lineAttribution.seats.length,2);
  for(const seat of ctx.lineAttribution.seats)assert.deepEqual(seat.steps.map((x:any)=>x.equity),expected.get(seat.seat));
  return response({content:"Public fixture evidence verified; no real model."});
 });
 assert.match(answer,/Public fixture evidence verified/);assert.equal(lineReplies,2);assert.equal(modelCalls,1);
 assert(meter.some(e=>e.op==="range"));
 // A separate explicit current-node EV and EQ request must dispatch real values,
 // not reuse the deferred evidence or a different study.
 let rounds=0,explicit:any;
 const nodeQ=makeQ("What are the exact EV and EQ at this node?");
 const answer2=await runAgent(nodeQ,first.data,async(name,arg)=>{
  const r=await service.call(name,arg,false,local);
  if(name==="node.inspect"){assert(r.ok,JSON.stringify(r));explicit=r.data;assert.equal(explicit.harnessIdentity.valueAvailability,"archived-ready");assert(explicit.ev.some((n:unknown)=>n!==null));}
  return r;
 },signal,async(_url,init)=>{
  const body=JSON.parse(String(init?.body));
  if(rounds++===0){
   assert(body.tools.some((x:any)=>x.function.name==="node_inspect"));
   return response({reasoning_content:"fixture protocol continuation sentinel",tool_calls:[{id:"public-ev",type:"function",function:{name:"node_inspect",arguments:JSON.stringify({studyId:entry.digest,path,includeValues:true})}}]});
  }
  const tool=body.messages.find((x:any)=>x.role==="tool"&&x.tool_call_id==="public-ev");
  assert(tool);assert(explicit);return response({content:"Public explicit value fixture passed."});
 });
 assert.match(answer2,/Public explicit value fixture passed/);assert.equal(rounds,2);
});
test("policy-only lineage never initiates bulk evaluation even when equity was requested",{skip:!enabled},async(t)=>{
 const lib=new OfflineStudies(()=>true),service=researchService(lib,()=>true),host={python:python!,evaluationRoot:core!,compact:true as const};
 t.after(async()=>{await service.close();await lib.close()});
 const meter:string[]=[],original=StudyReader.prototype.request;
 t.mock.method(StudyReader.prototype,"request",function(this:StudyReader,...args:Parameters<StudyReader["request"]>){meter.push(args[1].op);return original.apply(this,args)});
 const f=input("policy");await lib.trial({...f,analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
 t.mock.method(lib,"hasArchive",async(k:string)=>k==="study-"+f.digest);
 const r=await service.call("range.lineage",{studyId:f.digest,path,seat:0,target:{kind:"range"},includeValues:true},false);
 assert(r.ok,JSON.stringify(r));const got=lineageResult.parse(r.data);
 assert(got.steps.every(x=>x.rangeEquity===null));assert.equal(got.includeValues,true);
 assert.equal(got.harnessIdentity?.valueAvailability,"deferred");
 assert(!meter.includes("metric-range"));
});
