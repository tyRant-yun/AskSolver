// Independent, synthetic strategy rows and scripted provider. No model, disk
// archive, credential, desktop or GPU. Use real product HTTP, research service,
// ledger walk, budget, recovery tracker, tool binding, display and charts.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdtemp, realpath, rm} from "node:fs/promises";
import {createServer, type Server} from "node:http";
import {tmpdir} from "node:os";
import {basename, dirname, join} from "node:path";
import {askAgent, type AgentConfig} from "../../contracts/research-agent.ts";
import type {ResearchFocus} from "../../contracts/research.ts";
import {studyMeta,studyRange,studyNode,type StudyNode} from "../../contracts/solver/offline-study.ts";
import {navigateOfflinePosition} from "../../runtime/analysis/offline-study.ts";
import {startRuntime} from "../../runtime/server.ts";
import {wireBreakdown} from "../../runtime/research/coach-wire-catalog.ts";

export const studyId="8".repeat(64);
const gameId="9".repeat(64);
const contextId="2".repeat(64);
export const focus:ResearchFocus={studyId,path:[],seat:0,panel:"strategy",combo:"QdJd"};
export const question="这手在这里为什么要混合过牌和下注？讲讲两种打法的取舍。";
const board=["Js","8d","4c"];
export function syntheticStudy() {
  const meta=studyMeta.parse({
    gameId,contextId,game:{board,paidBb:[0,0]},scope:"complete-tree",
    analysis:"riverline-policy-evaluation/2",mode:"fixed-policy",currency:"bb",
    units:{amount:"cbb",ev:"display-bb",quality:"centred-bb",frequency:"fraction",equity:"fraction"},
    provenance:{nodes:3},strategyEncoding:"raw-average-fp32",
  });
  const pathNode = (path:StudyNode["path"])=>{
    const facing=path[0]===1;
    assert.ok(path.length===0 || path.length===1 && (facing||path[0]===0));
    return studyNode.parse({gameId,path,actor:path.length?1:0,board,kind:"decision",
      actions:facing?["fold","call","raise-to:1800"]:["check","bet-to:600"],
      absoluteReach:path.length?facing?0.35:0.65:1,potBb:facing?18:12,
      frequencies:facing?[0.55,0.30,0.15]:path.length?[0.45,0.55]:[0.65,0.35],
      ev:[null,null],eq:[null,null],eqr:[null,null],valueStatus:"stored-deferred"});
  };
  const reader={available:()=>true,request:async (_:unknown,q:{path:StudyNode["path"]})=>pathNode(q.path)};
  const book={root:pathNode([]),reader,meta:{...meta,spec:{stack:7200}}} as unknown as Parameters<typeof navigateOfflinePosition>[0];
  const reads:{seat?:number;includeValues:boolean;path:StudyNode["path"]}[]=[];
  const state={changeContextAfter:Infinity,allowValues:false};
  function metrics(handClass:string,combo:string,mix:number[]|null,values:boolean) {
    return {combo,handClass,blocked:false,reach:1,opponentMass:1,jointMass:1,
      ev:values?1.2:null,eq:values?0.48:null,eqr:null,strategy:mix,
      actionEv:values && mix?mix.map(()=>1.2):null,bestEvBb:null,actionLossBb:null,strategyLossBb:null};
  }
  return {reads,state,host:{
    hasArchive:async (key:string)=> key==="study-"+studyId,
    reportCapabilities:async()=>({chance:false,contributions:false,evBreakdown:false}),
    fixedPolicyEquityAvailable:async()=>false,
    researchIndices:async (_:string,path:StudyNode["path"])=>path,
    research:async (id:string,path:StudyNode["path"],seat?:0|1,ledger=false,includeValues=false)=>{
      assert.equal(id,studyId);
      const n=pathNode(path);
      reads.push({seat,path,includeValues});
      if(includeValues&&!state.allowValues)throw Object.assign(Error("Unavailable"),{code:"REPORT_UNAVAILABLE"});
      const node=includeValues ? studyNode.parse({...n,valueStatus:undefined,ev:[1.2,1.2],eq:[0.48,0.52]}) : n;
      const acting=seat===node.actor;
      const selected=acting ? path.length?node.frequencies:[0.3,0.7] : null;
      const other=acting ? path.length?node.frequencies:[1,0] : null;
      const a=metrics("QJs","QdJd",selected,includeValues);
      const b=metrics("76s","7s6s",other,includeValues);
      const classes=Object.fromEntries([a,b].map(s=>[s.handClass,{
        combos:[s.combo],share:0.5,jointMass:1,frequencies:s.strategy,ev:s.ev,eq:s.eq,eqr:s.eqr,
      }]));
      return {node,meta:reads.length>state.changeContextAfter?{...meta,contextId:"4".repeat(64)}:meta,
        rootPotBb:12,report:seat!==undefined?studyRange.parse({node,seat,jointMass:2,rows:[a,b],classes}):undefined,
        ledger:ledger?(await navigateOfflinePosition(book,path,n)).ledger:undefined,
        valueStatus:node.valueStatus};
    },
  }};
}

export type Mode="original"|"compact"|"grounded";
export function tool(name:string,args:unknown={},id:string=randomUUID()) {
  return {id,type:"function",function:{name,arguments:typeof args==="string"?args:JSON.stringify(args)}};
}
export const answer="过牌能保留对手的弱牌。下注希望较弱的成牌继续，具体取决于对手范围。";
export const calls=(...tool_calls:ReturnType<typeof tool>[])=>({tool_calls,content:null});
export const reply=(content=answer)=>({content});
type Message=ReturnType<typeof calls>|ReturnType<typeof reply>;
type Script=Message|{http:number;location?:string}|{stream:string}|{stop:string};
type Request={messages:{role:string;content:string;tool_call_id?:string;tool_calls?:ReturnType<typeof tool>[]}[];
  tools?:{function:{name:string;parameters:Record<string,unknown>}}[];max_tokens:number};
export type Wire={body:Request;bytes:number;tools:number;names:string[]};
const base=(server:Server)=>{
  const address=server.address();
  assert.ok(address&&typeof address==="object");
  return "http://127.0.0.1:"+address.port;
};

export async function isolatedCoach(mode:Mode,run:(api:Awaited<ReturnType<typeof client>>)=>Promise<void>,live=false) {
  const temp=await realpath(tmpdir());
  const directory=await mkdtemp(join(temp,"asksolver-local-coach-"));
  const wire:Wire[]=[];
  const nativeFetch=globalThis.fetch;
  // Explicit benchmark only. Never forward a request or proxy the pinned endpoint.
  const localModel="http://127.0.0.1:18763/v1/chat/completions";
  const script:Script[]=[];
  const env={ASKSOLVER_LOCAL_HARNESS:process.env.ASKSOLVER_LOCAL_HARNESS,
    ASKSOLVER_LOCAL_HARNESS_ENDPOINT:process.env.ASKSOLVER_LOCAL_HARNESS_ENDPOINT};
  const fake=createServer(async(req,res)=>{
    assert.equal(req.url,"/v1/chat/completions");
    assert.equal(req.headers.authorization,undefined);
    let data="";req.setEncoding("utf8");
    for await (const buffer of req)data+=buffer;
    const body=JSON.parse(data) as Request;
    const sizes=wireBreakdown(body);
    assert.equal(sizes.totalBytes,Buffer.byteLength(data));
    wire.push({body,bytes:sizes.totalBytes,tools:body.tools ? Buffer.byteLength(JSON.stringify(body.tools)):0,
      names:body.tools?.map(t=>t.function.name)??[]});
    const step=script.shift();
    if(!step){res.writeHead(500);res.end();return;}
    if("http" in step){res.writeHead(step.http,step.location?{Location:step.location}:{});res.end();return;}
    if("stream" in step){
      res.writeHead(200,{"content-type":"text/event-stream"});
      for(const delta of [{content:step.stream},{}])res.write("data: "+JSON.stringify({
        choices:[{index:0,delta,finish_reason:"content" in delta?null:"stop"}]})+"\n\n");
      res.end("data: [DONE]\n\n");return;
    }
    res.writeHead(200,{"content-type":"application/json"});
    res.end(JSON.stringify({choices:["stop" in step?{finish_reason:step.stop,message:{content:""}}:{
      finish_reason:"tool_calls" in step?"tool_calls":"stop",message:step}]}));
  });
  let runtime:ReturnType<typeof startRuntime>|undefined;
  const fixture=syntheticStudy();
  async function client(rt:ReturnType<typeof startRuntime>) {
    const origin=base(rt.server);
    const {token}=await (await fetch(origin+"/api/analysis/session",{headers:{origin}})).json() as {token:string};
    assert.ok(token);
    const post = (payload:unknown,suffix="agent")=>fetch(origin+"/api/research/"+suffix,{
      method:"POST",headers:{"content-type":"application/json","x-riverline-session":token,origin},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(live?180000:12000)});
    const config:AgentConfig={provider:"compatible",endpoint:live?localModel:base(fake)+"/v1/chat/completions",model:live?"qwen2.5-0.5b":"synthetic-local",
        key:"",maxModelRequests:5,maxToolRounds:4,maxOutputTokens:2048};
    const conversation=randomUUID();
    const request=(changes:Record<string,unknown>={})=>askAgent.parse({
      question,turn:randomUUID(),focus,history:[],config,...changes});
    const ask=async (steps:Script[],changes:Record<string,unknown>={},settings:{
      ack?:"rendered"|"stale"|"unavailable";parent?:string;legacy?:boolean}={})=>{
      script.splice(0,script.length,...steps);
      const start=wire.length;
      const q=request(changes);
      const response=await post(settings.legacy?q:settings.parent?
        {action:"continue-turn",conversation,parentAttempt:settings.parent,request:q}:
        {action:"start-turn",conversation,request:q});
      assert.equal(response.status,200);
      assert.ok(response.body);
      const events=[];
      let pending="";
      for await(const chunk of response.body.pipeThrough(new TextDecoderStream())){
        pending+=chunk;
        const lines=pending.split("\n");pending=lines.pop()!;
        for(const line of lines){
          const e=JSON.parse(line);
          events.push(e);
          if(e.type==="display"){
            const c=e.command, actual=c.proofTarget;
            const f={studyId:c.study.slice(6),seat:c.seat,path:actual?.identity.path??c.initialPath,
              panel:c.panel,combo:c.combo,hand:c.hand};
            const r=await post({action:"ack",turn:q.turn,id:c.id,
              focus:settings.ack==="unavailable"?null:f,
              actual:settings.ack==="stale"?{...actual,identity:{...actual.identity,contextId:"6".repeat(64)}}:actual});
            assert.equal(r.status,200);
            await r.text();
          }
        }
      }
      if(pending)events.push(JSON.parse(pending));
      const done=events.find(e=>e.type==="done")?.result;
      const error=events.find(e=>e.type==="error");
      const attempt=events.filter(e=>e.type==="attempt").at(-1)?.attempt;
      return {q,events,done,error,attempt,sent:wire.slice(start)};
    };
    return {post,ask,wire,config,request,conversation,fixture};
  }
  try {
    fake.listen(0,"127.0.0.1");await once(fake,"listening");
    process.env.ASKSOLVER_LOCAL_HARNESS=mode;
    if(live) globalThis.fetch=async (url,init)=>{
      if(String(url)===localModel){
        assert.equal(typeof init?.body,"string");
        const body=JSON.parse(String(init?.body)) as Request;
        wire.push({body,bytes:Buffer.byteLength(String(init?.body)),tools:Buffer.byteLength(JSON.stringify(body.tools??[])),
          names:body.tools?.map(t=>t.function.name)??[]});
      }
      return nativeFetch(url,init);
    };
    process.env.ASKSOLVER_LOCAL_HARNESS_ENDPOINT=live?localModel:base(fake)+"/v1/chat/completions";
    runtime=startRuntime({directory,workspaceId:"isolated-local-coach",port:0,disableFixedReference:true});
    Object.assign(runtime.service.real.offlineStudies,fixture.host);
    await once(runtime.server,"listening");
    await run(await client(runtime));
  } finally {
    if(live)globalThis.fetch=nativeFetch;
    for(const [key,v] of Object.entries(env))if(v===undefined)delete process.env[key];else process.env[key]=v;
    await runtime?.close();
    fake.closeAllConnections();
    await new Promise<void>(resolve=>fake.close(()=>resolve()));
    assert.equal(dirname(directory),temp);
    assert.ok(basename(directory).startsWith("asksolver-local-coach-"));
    await rm(directory,{recursive:true,force:true,maxRetries:3});
  }
}
