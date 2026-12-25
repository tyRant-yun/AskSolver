/** Independent exact oracle + real HTTP reader integration; no solver training/provider. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync,readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
import {once} from "node:events";
import {execFileSync} from "node:child_process";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
const [source,stage,fixture,out]=process.argv.slice(2).map(p=>resolve(p));
assert(source&&stage&&fixture&&out,"args: candidate source, stage, controlled archive dir, new evidence dir");
assert(!existsSync(out),"isolated output must not exist");
mkdirSync(out,{recursive:true});
const root=fileURLToPath(new URL("../fixtures/coach/harness-phase0/",import.meta.url));
const json=(p:string)=>JSON.parse(readFileSync(p,"utf8"));
const golden=json(join(root,"range-golden.json")),input=json(join(root,"range-input.json"));
const ix=json(join(fixture,"index.json"));
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
for(const row of ix.files){assert.equal(sha(join(fixture,row.name)),row.sha256);assert.equal(readFileSync(join(fixture,row.name)).length,row.bytes);}
const candidateHead=execFileSync("git",["rev-parse","HEAD"],{cwd:source,encoding:"utf8"}).trim();
const candidateDirty=execFileSync("git",["status","--porcelain","--untracked-files=no"],{cwd:source,encoding:"utf8"}).trim();
assert.equal(candidateDirty,"","source candidate must be committed");
const get=async(p:string)=>import(pathToFileURL(join(source,p)).href);
const {rangeAnalyzeResult,rangeContrastResult,groupEvidence}=await get("contracts/research-matrix.ts");
const {analyzeRange,contrastRange}=await get("runtime/research/range-matrix.ts");
const {bindEvidence}=await get("runtime/research/evidence.ts");
const frac=(v:string)=>{const [n,d=1]=v.split("/").map(Number);return n/Number(d)};
const near=(v:number,x:number,label:string,tol=1e-6)=>assert.ok(Number.isFinite(v)&&Math.abs(v-x)<=tol,label+": "+v+" != "+x);
const metric=(m:any,v:string,label:string)=>{assert.equal(m.state,"ready",label);near(m.value,frac(v),label)};
const defs=[
 {id:"front",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"direct",suit:"s",privateCards:2},{kind:"flush-draw",street:"current",draw:"direct",suit:"s",privateCards:2}]}},
 {id:"back",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"backdoor",suit:"h",privateCards:2},{kind:"flush-draw",street:"current",draw:"direct",suit:"h",privateCards:2}]}},
];
const labels=["frontdoor-current-direct","backdoor-current-direct"];
const menu=input.identity.actions,path=input.identity.path;
const checkGroup=(gj:any,label:string,withSyntheticValues=false)=>{
 const exp=golden.full[label],cov=golden.legalCoverage[label];
 for(const k of Object.keys(cov))assert.equal(gj.coverage[k],cov[k],label+" "+k);
 near(gj.coverage.jointMass,frac(exp.mass),label+" joint");
 near(gj.coverage.observedRangeJointMass,frac(golden.wholeRangeMass),"whole joint");
 assert.equal(gj.coverage.completeness,"incomplete");
 assert.equal(gj.coverage.physical,cov.legal);
 assert.equal(gj.coverage.boardBlocked,0);
 metric(gj.share,exp.share,label+" share");
 assert.deepEqual(gj.actions.map((a:any)=>a.action),menu);
 for(let i=0;i<menu.length;i++){
  metric(gj.actions[i].conditionalFrequency,exp.frequencies[i],label+" conditional "+i);
  metric(gj.actions[i].observedRangeContribution,exp.wholeRangeBranchContribution[i],label+" contribution "+i);
  if(withSyntheticValues){
   metric(gj.actions[i].fixedActionEvBb,exp.readyFixedActionEvBb[i],label+" fixed EV "+i);
   metric(gj.actions[i].selectionConditionedEvBb,exp.readySelectionConditionedEvBb[i],label+" selection EV "+i);
  }
 }
 if(withSyntheticValues){metric(gj.evBb,exp.readyWeightedStrategyEvBb,label+" EV");metric(gj.equity,exp.readyWeightedEq,label+" EQ")}
};
const checkMatched=(r:any)=>{
 assert.equal(r.relation,"same-node-descriptive-not-causal");
 assert.equal(r.matchedPairs,golden.matched.pairCount);
 assert.equal(r.unmatchedLeft,1);assert.equal(r.unmatchedRight,1);
 near(r.matchedLeftJointMass,frac(golden.matched.commonMass),"matched lhs");
 near(r.matchedRightJointMass,frac(golden.matched.commonMass),"matched rhs");
 assert.deepEqual(r.matchedActions.map((a:any)=>a.action),menu);
 for(let i=0;i<menu.length;i++){
  metric(r.matchedActions[i].leftFrequency,golden.matched.commonWeightedFrequencies.front[i],"matched front "+i);
  metric(r.matchedActions[i].rightFrequency,golden.matched.commonWeightedFrequencies.back[i],"matched back "+i);
  near(r.matchedActions[i].delta.value,frac(golden.matched.commonWeightedFrequencies.back[i])-frac(golden.matched.commonWeightedFrequencies.front[i]),"matched delta "+i);
 }
};
const steps:any[]=[];
let runtime:any;
const evidence:any={pass:false,productCommit:candidateHead,stagePin:sha(join(stage,"compact/manifest.json")),adapter:sha(join(stage,"compact-entry.py")),fixture:ix,oracleSha:sha(join(root,"range-golden.json")),steps};
const step=async(label:string,fn:()=>Promise<any>|any)=>{
 const start=performance.now();
 try{const got=await fn();steps.push({label,pass:true,ms:performance.now()-start});return got;}
 catch(err){steps.push({label,pass:false,error:String(err),ms:performance.now()-start});throw err;}
};
try{
 // Synthetic EV values are tested only here, never asserted against the physical files.
 const synthId="a".repeat(64),gameId="b".repeat(64),contextId="c".repeat(64);
 const node={gameId,path,board:input.board,kind:"decision",actor:0,actions:menu,potBb:20,absoluteReach:.02,frequencies:golden.wholeRange.frequencies.map(frac),ev:[1,1],eq:[.5,.5],eqr:[1,1]};
 const key=(c:string)=>c.match(/../g)!.sort().join("");
 const rows=golden.rows.map((r:any)=>{
  const row=input.hero.find((x:any)=>key(x.combo)===key(r.combo));
  assert(row);
  const f=row.strategy?.map(frac)??null;const ae=row.actionEv?.map(frac)??null;
  const handClass=(()=>{const [a,b]=r.combo.match(/../g)!.sort((a:string,b:string)=>"AKQJT98765432".indexOf(a[0])-"AKQJT98765432".indexOf(b[0]));
   return a[0]+b[0]+(a[0]===b[0]?"":a[1]===b[1]?"s":"o")})();
  return {combo:r.combo,handClass,blocked:false,reach:frac(r.reach),opponentMass:frac(r.opponentMass),jointMass:frac(r.jointMass),
   strategy:f,actionEv:ae,ev:ae?ae.reduce((s:number,a:number,i:number)=>s+a*f[i],0):null,eq:row.eq?frac(row.eq):null,eqr:null,
   bestEvBb:null,actionLossBb:null,strategyLossBb:null};
 });
 const identity={version:"asksolver-harness/1",studyId:synthId,gameId,contextId,seat:0,path,rootBoard:input.flop,board:input.board,kind:"decision",actor:0,actions:menu,archiveKind:"legacy-valued",scope:"complete-tree",encoding:"raw-average-fp32",valueAvailability:"archived-ready",evaluatorSha256:null};
 const snapshot={identity,report:{node,seat:0,rows,jointMass:frac(golden.wholeRangeMass)},sourceQuality:"unknown",rootRelativeReach:.02,sourceLineReach:null,reads:1,cache:"read"};
 const req=(studyId:string)=>({studyId,path,seat:0,includeValues:true,groups:defs,sampleLimit:12});
 await step("synthetic exact rational incl distinct EV estimates",()=>{
  const res=analyzeRange(req(synthId),snapshot);res.groups.forEach((g:any,i:number)=>checkGroup(g,labels[i],true));
  assert.equal(res.proof.projection,"incomplete");
  const mq={studyId:synthId,path,seat:0,includeValues:true,left:defs[0],right:defs[1],match:"same-ranks-and-current-made",matchedWeight:"common-min"};
  const mr=contrastRange(mq,snapshot);checkMatched(mr);
  assert.throws(()=>bindEvidence("range.contrast",mq,{...mr,matchedActions:[...mr.matchedActions].reverse()}));
  assert.throws(()=>analyzeRange({...req(synthId),path:[1,1,"2h"]},snapshot));
  assert.throws(()=>analyzeRange(req(synthId),{...snapshot,report:{...snapshot.report,rows:[...rows,rows[0]]}}));
  const q={...req(synthId),groups:[{id:"states",filter:{allOf:[{kind:"combos",combos:["AhQh","6h5h","QsTs","4s3s"]}]}}]};
  const states=analyzeRange(q,snapshot).groups[0];
  assert.equal(states.samples.find((s:any)=>s.availability==="blocked").jointMass,0);
  assert.equal(states.samples.find((s:any)=>s.availability==="absent").jointMass,null);
  assert.equal(states.samples.find((s:any)=>s.availability==="zero-reach").jointMass,0);
  near(states.samples.find((s:any)=>s.availability==="available").jointMass,.000022,"rare retained",1e-10);
  assert.equal(groupEvidence.safeParse({...states,samples:states.samples.map((s:any)=>s.availability==="absent"?{...s,jointMass:0}:s)}).success,false);
  const partial={...snapshot,report:{...snapshot.report,rows:rows.map((r:any)=>key(r.combo)===key("QhJh")?{...r,ev:null,eq:null,actionEv:null}:r)}};
  const back=analyzeRange(req(synthId),partial).groups[1];assert.notEqual(back.evBb.state,"ready");assert.ok(back.actions.every((a:any)=>a.fixedActionEvBb.state!=="ready"));
 });
 const {startRuntime}=await get("runtime/server.ts");
 process.env.ASKSOLVER_RESEARCH_FILE=join(out,"isolated-research.json"); delete process.env.ASKSOLVER_AGENT_DEV_TRACE; delete process.env.RIVERLINE_RESEARCH_FILE;
 const cfg={root:stage,pin:evidence.stagePin,adapter:evidence.adapter};
 runtime=startRuntime({directory:join(out,"profile"),compact:cfg,policyHost:{python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true},port:0,serve:true,frontendDirectory:join(stage,"dist")});
 await once(runtime.server,"listening");const addr=runtime.server.address();
 const base="http://127.0.0.1:"+addr.port;
 const token=(await(await fetch(base+"/api/analysis/session")).json()).token;
 const headers={"x-riverline-session":token,"Content-Type":"application/json",Origin:base};
 const query=async(tool:string,request:unknown)=>{
  const r=await fetch(base+"/api/research",{method:"POST",headers,body:JSON.stringify({tool,input:request})});
  const d=await r.json();assert.ok(r.ok&&d.ok,JSON.stringify(d));return d.data;
 };
 const full=json(join(fixture,"full-receipt.json")).manifestSha256,policy=json(join(fixture,"policy-receipt.json")).manifestSha256;
 for(const [id,name] of [[full,"controlled-full.rls"],[policy,"controlled-policy.rls"]]){
  await step("HTTP import "+name,async()=>{
   const r=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest:id,name}),{method:"POST",headers:{"x-riverline-session":token},body:readFileSync(join(fixture,name))});assert.ok(r.ok,await r.text());
  });
 }
 const actual=await step("actual Full independently expected mass/frequency",async()=>{
  const r=rangeAnalyzeResult.parse(await query("range.analyze",req(full)));r.groups.forEach((g:any,i:number)=>checkGroup(g,labels[i]));return r;
 });
 const deferred=await step("actual Policy strategy with no implicit evaluation",async()=>{
  const r=rangeAnalyzeResult.parse(await query("range.analyze",{...req(policy),includeValues:false}));
  r.groups.forEach((g:any,i:number)=>{checkGroup(g,labels[i]);assert.equal(g.evBb.state,"deferred");assert.ok(g.actions.every((a:any)=>a.fixedActionEvBb.state==="deferred"))});
  assert.equal(r.proof.identity.valueAvailability,"deferred");assert.equal(r.proof.identity.evaluatorSha256,null);return r;
 });
 await step("actual Policy explicit fixed evaluation equals physical Full",async()=>{
  const r=rangeAnalyzeResult.parse(await query("range.analyze",req(policy)));assert.equal(r.proof.identity.valueAvailability,"fixed-policy-ready");assert.ok(r.proof.identity.evaluatorSha256);
  for(let i=0;i<2;i++){
   const g=r.groups[i],other=actual.groups[i];checkGroup(g,labels[i]);assert.deepEqual(g.coverage,deferred.groups[i].coverage);
   for(const key of ["evBb","equity"]) {assert.equal(g[key].state,"ready");near(g[key].value,other[key].value,key,2e-6)}
   for(let j=0;j<3;j++)for(const key of ["fixedActionEvBb","selectionConditionedEvBb"]){assert.equal(g.actions[j][key].state,other.actions[j][key].state);if(g.actions[j][key].state==="ready")near(g.actions[j][key].value,other.actions[j][key].value,key,2e-6)}
  }
 });
 await step("actual physical matched same ranks/current made",async()=>{
  const r=rangeContrastResult.parse(await query("range.contrast",{studyId:policy,path,seat:0,left:defs[0],right:defs[1],match:"same-ranks-and-current-made",matchedWeight:"common-min"}));checkMatched(r);
 });
 await step("actual separate same-board different action path",async()=>{
  const r=await query("range.analyze",{...req(policy),path:[1,1,"2h"],includeValues:false});assert.deepEqual(r.proof.identity.path,[1,1,"2h"]);assert.deepEqual(r.proof.identity.board,input.board);
  assert.notEqual(r.proof.querySha256,deferred.proof.querySha256);assert.notEqual(r.rootRelativeReach,deferred.rootRelativeReach);
 });
 await step("independent actual CLI/MCP and access revoke",async()=>{
  const granted=await fetch(base+"/api/research/access",{method:"POST",headers,body:JSON.stringify({scope:"read"})});assert.ok(granted.ok);
  const q={...req(policy),includeValues:false};
  const env={...process.env,ASKSOLVER_RESEARCH_FILE:process.env.ASKSOLVER_RESEARCH_FILE!} as Record<string,string>;
  // Async subprocess: the desktop service is in this process and must keep serving requests.
  const {execFile}=await import("node:child_process");
  const {promisify}=await import("node:util");
  const cli=await promisify(execFile)(process.execPath,["--import","tsx",join(source,"runtime/agent/cli.ts"),"range.analyze",JSON.stringify(q)],{cwd:source,env,windowsHide:true,timeout:15000});
  const cliReply=JSON.parse(cli.stdout);assert.ok(cliReply.ok,cli.stdout);
  const cr=rangeAnalyzeResult.parse(cliReply.data);cr.groups.forEach((g:any,i:number)=>checkGroup(g,labels[i]));assert.equal(cr.proof.querySha256,deferred.proof.querySha256);
  const mcp=new Client({name:"independent-e-matrix",version:"1.0.0"});
  try{
   await mcp.connect(new StdioClientTransport({command:process.execPath,args:["--import","tsx",join(source,"runtime/agent/cli.ts"),"mcp"],cwd:source,env,stderr:"pipe"}));
   const qr={studyId:policy,path,seat:0,left:defs[0],right:defs[1],match:"same-ranks-and-current-made",matchedWeight:"common-min"};
   const r=await mcp.callTool({name:"range_contrast",arguments:qr});assert.ok(!r.isError,JSON.stringify(r));
   checkMatched(rangeContrastResult.parse((r.structuredContent as any).data));
   const revoked=await fetch(base+"/api/research/access",{method:"POST",headers,body:JSON.stringify({scope:"off"})});assert.ok(revoked.ok);
   const denied=await mcp.callTool({name:"range_analyze",arguments:q});assert.equal(denied.isError,true);
  }finally{await mcp.close();}
 });
 evidence.pass=true;
}finally{
 if(runtime)await runtime.close();
 writeFileSync(join(out,"acceptance.json"),JSON.stringify(evidence,null,2)+"\n");
}
