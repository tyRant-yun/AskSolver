/** No training or model calls: real existing Full + same-policy archives and external CLI/MCP. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync,existsSync} from "node:fs";
import {resolve,join} from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {once} from "node:events";
import {performance} from "node:perf_hooks";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {startRuntime} from "../runtime/server.ts";
import {rangeAnalyzeResult,rangeContrastResult} from "../contracts/research-matrix.ts";
const [stage,fixture,out]=process.argv.slice(2).map(x=>resolve(x));
mkdirSync(out,{recursive:true});
const profile=join(out,"profile");assert(!existsSync(profile));
const file=join(out,"isolated-research.json");
process.env.ASKSOLVER_RESEARCH_FILE=file;delete process.env.ASKSOLVER_AGENT_DEV_TRACE;delete process.env.RIVERLINE_RESEARCH_FILE;
const hash=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const cfg={root:stage,pin:hash(join(stage,"compact","manifest.json")),adapter:hash(join(stage,"compact-entry.py"))};
const full=JSON.parse(readFileSync(join(fixture,"full-receipt.json"),"utf8")).manifestSha256;
const lazy=JSON.parse(readFileSync(join(fixture,"lazy-receipt-v2.json"),"utf8")).manifestSha256;
const runtime=startRuntime({directory:profile,compact:cfg,policyHost:{python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true},port:0,serve:true,frontendDirectory:join(stage,"dist")});
await once(runtime.server,"listening");const addr=runtime.server.address();assert(addr&&typeof addr==="object");const base="http://127.0.0.1:"+addr.port;
const token=(await(await fetch(base+"/api/analysis/session")).json()).token;
const headers={"x-riverline-session":token,"Content-Type":"application/json",Origin:base};
const steps:any[]=[];
async function query(tool:string,input:unknown){
 const start=performance.now(),r=await fetch(base+"/api/research",{method:"POST",headers,body:JSON.stringify({tool,input})});
 const d=await r.json();steps.push({tool,ok:d.ok,ms:performance.now()-start,bytes:Buffer.byteLength(JSON.stringify(d)),code:d.code});
 assert.ok(r.ok&&d.ok,JSON.stringify(d));return d.data;
}
const path=[0,0,"Ac",0,0,"8c"],seat=0 as const;
const group={id:"whole",filter:{allOf:[]}};
const input=(studyId:string,includeValues=false)=>({studyId,path,seat,includeValues,groups:[group],sampleLimit:10});
const result:any={pass:false,fixture:{full,lazy},source:{pin:cfg.pin,adapter:cfg.adapter,fullFileSha256:hash(join(fixture,"small-full.rls")),policyFileSha256:hash(join(fixture,"small-policy-v2.rls"))},steps};
const mcp=new Client({name:"matrix-archive-acceptance",version:"1.0.0"});
let mcpOpen=false;
try {
 for(const [digest,name] of [[full,"small-full.rls"],[lazy,"small-policy-v2.rls"]]){
  const r=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest,name}),{method:"POST",headers:{"x-riverline-session":token},body:readFileSync(join(fixture,name))});
  assert.ok(r.ok,await r.text());
 }
 const old=rangeAnalyzeResult.parse(await query("range.analyze",input(full)));
 const strategy=rangeAnalyzeResult.parse(await query("range.analyze",input(lazy)));
 assert.equal(old.proof.identity.archiveKind,"legacy-valued");assert.equal(strategy.proof.identity.archiveKind,"policy-lossless-1");
 assert.equal(strategy.proof.identity.valueAvailability,"deferred");
 assert.deepEqual(strategy.proof.identity.board,old.proof.identity.board);assert.deepEqual(strategy.groups[0].coverage,old.groups[0].coverage);
 assert.deepEqual(old.groups[0].actions.map(a=>a.conditionalFrequency),strategy.groups[0].actions.map(a=>a.conditionalFrequency));
 assert.equal(strategy.groups[0].evBb.state,"deferred");assert.equal(strategy.groups[0].equity.state,"deferred");
 assert.ok(strategy.groups[0].actions.every(a=>a.fixedActionEvBb.state==="deferred"||a.fixedActionEvBb.state==="absent"));
 const sample=strategy.groups[0].samples.find(s=>s.availability==="available");assert.ok(sample);
 const oldCombo=await query("combo.inspect",{studyId:full,path,seat,combo:sample.combo});
 const lazyCombo=await query("combo.inspect",{studyId:lazy,path,seat,combo:sample.combo});
 assert.equal(lazyCombo.cardFacts.availability,"available");assert.equal(lazyCombo.ev,null);assert.deepEqual(lazyCombo.strategy,oldCombo.strategy);
 const hand=lazyCombo.handClass;const classRead=await query("range.report",{studyId:lazy,path,seat,hand});
 assert.ok(classRead.handCardFacts.rows.some((x:any)=>x.combo===lazyCombo.combo&&x.availability==="available"));
 const ready=rangeAnalyzeResult.parse(await query("range.analyze",input(lazy,true)));
 assert.equal(ready.proof.identity.valueAvailability,"fixed-policy-ready");assert.ok(ready.proof.identity.evaluatorSha256);
 assert.deepEqual(ready.groups[0].actions,old.groups[0].actions);assert.deepEqual(ready.groups[0].evBb,old.groups[0].evBb);
 assert.deepEqual(ready.groups[0].equity,old.groups[0].equity);
 const second=strategy.groups[0].samples.find(s=>s.availability==="available"&&s.combo!==sample.combo);assert.ok(second);
 const left={id:"left",filter:{allOf:[{kind:"combos",combos:[sample.combo]}]}},right={id:"right",filter:{allOf:[{kind:"combos",combos:[second.combo]}]}};
 const contrastQuery={studyId:lazy,path,seat,left,right,match:"same-ranks",matchedWeight:"own-reach"};
 const contrast=rangeContrastResult.parse(await query("range.contrast",contrastQuery));assert.equal(contrast.relation,"same-node-descriptive-not-causal");
 const turnPath=[0,0,"Ac"],turnGroups=[
   {id:"origin",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"backdoor",suit:"c"}]}},
   {id:"current",filter:{allOf:[{kind:"flush-draw",street:"current",draw:"direct",suit:"c"}]}},
 ];
 const prior=rangeAnalyzeResult.parse(await query("range.analyze",{studyId:full,path:turnPath,seat,groups:turnGroups}));
 const current=rangeAnalyzeResult.parse(await query("range.analyze",{studyId:lazy,path:turnPath,seat,groups:turnGroups}));
 assert.deepEqual(prior.groups.map(g=>g.coverage),current.groups.map(g=>g.coverage));
 assert.deepEqual(prior.groups.map(g=>g.actions.map(a=>a.conditionalFrequency)),current.groups.map(g=>g.actions.map(a=>a.conditionalFrequency)));
 const grant=await fetch(base+"/api/research/access",{method:"POST",headers,body:JSON.stringify({scope:"read"})});assert.ok(grant.ok,await grant.text());assert.ok(existsSync(file));
 // Real public current-view handshake against same archival combo, not provider-generated context.
 const contextPost=async(body:unknown)=>await(await fetch(base+"/api/research/context",{method:"POST",headers,body:JSON.stringify(body)})).json();
 const lease=await contextPost({action:"start"});assert.ok(lease.ok,JSON.stringify(lease));
 const focus={studyId:lazy,path,seat,combo:sample.combo,panel:"strategy"};
 const pulse=()=>contextPost({action:"update",lease:lease.lease,focus});await pulse();
 const ticker=setInterval(()=>void pulse().catch(()=>{}),150);
 try{const view=await query("view.current",{});assert.equal(view.facts.cardFacts.availability,"available");assert.equal(view.facts.combo.ev,null);assert.deepEqual(view.node.harnessIdentity,strategy.proof.identity);}finally{clearInterval(ticker);await contextPost({action:"stop",lease:lease.lease});}
 const env={...process.env,ASKSOLVER_RESEARCH_FILE:file} as Record<string,string>;
 const cli=await promisify(execFile)(process.execPath,["--import","tsx",resolve("runtime/agent/cli.ts"),"range.analyze",JSON.stringify(input(lazy))],{cwd:process.cwd(),env,windowsHide:true});
 const cliReply=JSON.parse(cli.stdout);assert.ok(cliReply.ok,cli.stdout);assert.deepEqual(cliReply.data,strategy);
 await mcp.connect(new StdioClientTransport({command:process.execPath,args:["--import","tsx",resolve("runtime/agent/cli.ts"),"mcp"],cwd:process.cwd(),env,stderr:"pipe"}));mcpOpen=true;
 const tools=await mcp.listTools();assert.ok(tools.tools.some(t=>t.name==="range_analyze"&&t.annotations?.readOnlyHint===true));assert.ok(tools.tools.some(t=>t.name==="range_contrast"&&t.annotations?.readOnlyHint===true));
 const m=await mcp.callTool({name:"range_contrast",arguments:contrastQuery});assert.ok(!m.isError,JSON.stringify(m));assert.deepEqual((m.structuredContent as any).data,contrast);
 const revoke=await fetch(base+"/api/research/access",{method:"POST",headers,body:JSON.stringify({scope:"off"})});assert.ok(revoke.ok);
 const denied=await mcp.callTool({name:"range_analyze",arguments:input(lazy)});assert.ok(denied.isError);
 Object.assign(result,{pass:true,identity:strategy.proof.identity,coverage:strategy.groups[0].coverage,fullValues:old.groups[0].evBb,deferred:strategy.groups[0].evBb,ready:ready.groups[0].evBb,evaluator:ready.proof.identity.evaluatorSha256,publicCombo:sample.combo,contrastPairs:contrast.matchedPairs,turnGeometryMatch:true,currentViewDeferred:true,cliMatch:true,mcpMatch:true,revokeDenied:true});
}finally{
 if(mcpOpen)await mcp.close();
 await runtime.close();writeFileSync(join(out,"acceptance.json"),JSON.stringify(result,null,2));
}
