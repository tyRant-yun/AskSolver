/** Optional reproducible local wire benchmark: explicit public fixture and pinned stage only.
 * The actual runtime/reader and provider serializer execute; the network receiver is fake.
 * No provider account or real API requests and no training. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join,resolve } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { askAgent } from "../../contracts/research-agent.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { researchService } from "../../runtime/research/service.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { evidenceIdentity } from "../../runtime/research/turn-recovery.ts";
import { createCoachWireCatalog,wireBreakdown,compactCoachView } from "../../runtime/research/coach-wire-catalog.ts";

const [stage,fixture]=process.argv.slice(2).map(p=>resolve(p));
assert(stage&&fixture,"usage: node --import tsx tests/solver/coach-wire-fixture.mts PUBLIC_STAGE PUBLIC_FIXTURE");
const js=(p:string)=>JSON.parse(readFileSync(p,"utf8"));
const sha=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const ix=js(join(fixture,"index.json"));
for(const f of ix.files) {
 const data=readFileSync(join(fixture,f.name));
 assert.equal(data.length,f.bytes);assert.equal(createHash("sha256").update(data).digest("hex"),f.sha256);
}
const p=js(join(fixture,"policy-receipt.json"));
const lib=new OfflineStudies(()=>true);
const service=researchService(lib,()=>true);
const host={python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true as const};
await lib.mountPreverifiedPolicy({archive:join(fixture,"controlled-policy.rls"),digest:p.manifestSha256,label:"Public E synthetic fixture",policySha256:p.provenance.policySha256,nodes:p.provenance.nodes,sourceManifestSha256:p.provenance.sourceManifestSha256},host);
const focus={studyId:p.manifestSha256,path:[0,0,"2h"],seat:0 as const,panel:"strategy"};
const signal=new AbortController().signal;
const local={focus,revision:"wire-benchmark",signal,guardRead:()=>signal.throwIfAborted(),show:async()=>{throw Error("not requested");}};
const first=await service.call("view.current",{},false,local);
assert(first.ok,JSON.stringify(first));const evidence=first.data;
assert(evidenceIdentity(evidence));
const front={id:"front",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"direct",suit:"s",privateCards:2},{kind:"flush-draw",street:"current",draw:"direct",suit:"s",privateCards:2}]}};
const back={id:"back",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"backdoor",suit:"h",privateCards:2},{kind:"flush-draw",street:"current",draw:"direct",suit:"h",privateCards:2}]}};
const query={...focus,panel:undefined,left:front,right:back,match:"same-ranks-and-current-made",matchedWeight:"common-min",includeValues:false};
delete query.panel;
const exact=await service.call("range.contrast",query,false,local);
assert.ok(exact.ok,JSON.stringify(exact));
const prepQ="这面 A♥ K♠ 8♠ 转 2♥，为什么有些翻牌就听花的牌反而下注没那么多？先按两类范围看。";
const follow="那两类牌总共贡献了多少大注？不是只看每类下注比例。";
let serverRound=0, received:number[]=[];
const server=createServer(async(req,res)=>{
 const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
 const body=Buffer.concat(chunks);received.push(body.length);
 const x=JSON.parse(body.toString("utf8"));
 assert(x.tools.some((t:any)=>t.function.name==="range_contrast"));
 if(serverRound++===0){
  res.setHeader("Content-Type","application/json");res.end(JSON.stringify({choices:[{finish_reason:"tool_calls",message:{content:null,reasoning_content:"public-test continuation sentinel",tool_calls:[{id:"public-1",type:"function",function:{name:"range_contrast",arguments:JSON.stringify(query)}}]}}]}));
 } else {
  assert(x.messages.some((m:any)=>m.reasoning_content==="public-test continuation sentinel"));
  assert(x.messages.some((m:any)=>m.role==="tool"&&m.tool_call_id==="public-1"));
  res.setHeader("Content-Type","application/json");res.end(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"Synthetic controlled test answer (no real model).",reasoning_content:"public-test completion sentinel"}}]}));
 }
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const address=server.address();assert(address&&typeof address==="object");
const endpoint="http://127.0.0.1:"+address.port;
const results:any[]=[];
try{
 for(const question of [prepQ,follow]){
  for(const candidate of [false,true]){
   for(let i=0;i<5;i++){
    const q=askAgent.parse({turn:randomUUID(),question,focus,history:question===follow?[{question:prepQ,answer:"Public synthetic fixture example; no solver result is asserted here.",context:"Test history refers to the same public turn node and two groups."}]:[],config:{provider:"deepseek",key:"public-test-key-not-real",model:"deepseek-v4-pro",reasoning:"low",researchBudget:"standard"},fixedReasoning:true,uiLocale:"zh-CN"});
    serverRound=0;received=[];let catalog:ReturnType<typeof createCoachWireCatalog<any>>|undefined;
    const records:any[]=[], toolDigests:string[]=[];
    const answer=await runAgent(q,evidence,async(name,input)=>{
     const result=await service.call(name,input,false,local);
     if(name==="range.contrast"){assert.deepEqual(result,exact);toolDigests.push(sha(result));}
     return result;
    },signal,async(_url,init)=>{
     const baselineBody=String(init?.body), x=JSON.parse(baselineBody);
     const a=wireBreakdown(x);assert.equal(a.totalBytes,Buffer.byteLength(baselineBody));
     const start=performance.now();
     if(candidate){
      catalog??=createCoachWireCatalog(q,evidence,x.tools);
      assert.equal(catalog.mode,"verified-group-coach");
      x.tools=catalog.tools();
      for(let m=0;m<x.messages.length;m++){const msg=x.messages[m];if(msg.role!=="user")continue;let context;try{context=JSON.parse(msg.content)}catch{continue};if(context&&typeof context==="object"&&Object.hasOwn(context,"question")&&Object.hasOwn(context,"evidence")){const reduced:any=compactCoachView(context.evidence);if(reduced.modelViewProjection){for(const k of reduced.modelViewProjection.factsAliasesInNode)assert.deepEqual(reduced.node[k],context.evidence.facts[k]);}context.evidence=reduced;x.messages[m]={...msg,content:JSON.stringify(context)};}}
      x.messages[0]={...x.messages[0],content:x.messages[0].content+"\n\n"+catalog.notice};
     }
     const body=JSON.stringify(x),localMs=performance.now()-start;
     const b=wireBreakdown(x);
     assert.equal(b.totalBytes,Buffer.byteLength(body));
     if(candidate)assert(b.totalBytes<a.totalBytes);
     const partition={base:a,actual:b,toolBytes:x.tools.map((t:any)=>({name:t.function.name,bytes:Buffer.byteLength(JSON.stringify(t))})),localMs};
     records.push(partition);
     return fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body});
    });
    assert.match(answer,/Synthetic controlled test answer/);
    assert.equal(records.length,2);
    assert.deepEqual(received,records.map(r=>r.actual.totalBytes));
    assert.deepEqual(toolDigests,[sha(exact)]);
    results.push({question:question===prepQ?"H01":"H03",candidate,records,toolDigests});
   }
  }
 }
 const percentile=(n:number[],p:number)=>[...n].sort((a,b)=>a-b)[Math.ceil(n.length*p)-1];
 console.log(JSON.stringify({publicSource:ix.sourceManifestSha256,localFixturePolicy:p.manifestSha256,rangeResultSha256:sha(exact),summary:["H01","H03"].flatMap(question=>[false,true].map(candidate=>{
  const subset=results.filter(r=>r.question===question&&r.candidate===candidate), times=subset.flatMap(r=>r.records.map((x:any)=>x.localMs));
  return {question,candidate,first:subset[0].records[0],second:subset[0].records[1],serializationMs:{p50:percentile(times,.5),p95:percentile(times,.95)}};
 }))},null,2));
}finally{server.close();await service.close();await lib.close();}


