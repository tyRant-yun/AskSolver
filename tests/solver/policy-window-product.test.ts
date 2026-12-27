import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID,createHash} from "node:crypto";
import {readFileSync,mkdtempSync,copyFileSync,rmSync} from "node:fs";
import {tmpdir,freemem} from "node:os";
import {join} from "node:path";
import {execFile} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:http";
import {text} from "node:stream/consumers";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {researchService} from "../../runtime/research/service.ts";
import {setTimeout as delay} from "node:timers/promises";
import {managedStudies} from "../../runtime/analysis/managed-studies.ts";
import {authenticateManagedPolicyPublication} from "../../runtime/engines/policy-publication.ts";
import {readArchiveMetrics} from "../../src/modules/analysis/archive-query.ts";
import type {ArchivedStudyView} from "../../contracts/solver/offline-turn-source.ts";
import {OfflineStudies} from "../../runtime/analysis/offline-study.ts";
import {PolicyArchiveReader,policyArchiveLayout,verifyPolicyImport} from "../../runtime/engines/policy-archive-reader.ts";
import {lockService} from "../../runtime/research/lock.ts";
import {observations,type Cpu} from "../../runtime/research/observe.ts";
import {lockPlan} from "../../contracts/research.ts";
import {lockBlock} from "../../src/modules/analysis/node-availability.ts";
import {preview as uiPreview,job as uiJob} from "../../src/modules/analysis/constraints/research.ts";
import {loadedHarnessIdentity} from "../../src/modules/analysis/presentation.ts";
const core=process.env.POLICY_WINDOW_CORE, files=process.env.POLICY_WINDOW_FIXTURE, python=process.env.POLICY_QA_PYTHON;

// The same frozen response can round its unlocked diagnostic differently across
// native math libraries. Authenticate both files separately. Keep the compressed
// strategy, source, constraint and every other manifest field exact.
function checkResponseArchive(archive:string,id:string,bytes:number,expected:{file:string,digest:string,sha256:string}){
 const sha=(data:Buffer)=>createHash("sha256").update(data).digest("hex");
 const frozen=readFileSync(join(files!,expected.file)), actual=readFileSync(archive);
 assert.equal(sha(frozen),expected.sha256);
 assert.equal(frozen.length,2943);
 assert.equal(actual.length,bytes);
 if(id===expected.digest){assert.equal(sha(actual),expected.sha256);return;}
 function readWindow(data:Buffer,digest:string){
   assert.equal(data.subarray(-8).toString(),"RLSTUDY3");
   const size=Number(data.readBigUInt64LE(data.length-16));
   assert(size>0 && size<=data.length-56);
   const manifest=data.subarray(-48-size,-48);
   assert.equal(data.subarray(-48,-16).toString("hex"),digest);
   assert.equal(sha(manifest),digest);
   return {body:data.subarray(0,-48-size),manifest:JSON.parse(manifest.toString("utf8"))};
 }
 const source=readWindow(frozen,expected.digest),result=readWindow(actual,id);
 assert.deepEqual(result.body,source.body);
 const unlocked=result.manifest.meta.nodeLock.unlocked, reference=source.manifest.meta.nodeLock.unlocked;
 for(const key of ["halfNashConvBb","halfNashConvPctPot"]){
   const a=unlocked[key],b=reference[key];
   assert(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=2*Number.EPSILON*Math.abs(b),key);
   unlocked[key]=b;
 }
 assert.deepEqual(result.manifest,source.manifest);
}

test("actual public frozen river strategy → approved lock → strategy-only derived archive → EV/EQ and UI contract",{
 skip:!core||!files||!python,
},async t=>{
 const proof=JSON.parse(readFileSync(join(files!,"proof.json"),"utf8"));
 const dir=mkdtempSync(join(tmpdir(),"policy-window-product-"));
 const host={python:python!,evaluationRoot:core!,compact:true as const,policyWindow:true as const};
 const catalog=managedStudies(dir),studies=new OfflineStudies(()=>true);
 const before=join(files!,proof.reference.file),sha=()=>createHash("sha256").update(readFileSync(before)).digest("hex");
 assert.equal(sha(),proof.reference.sha256);
 const reference=join(catalog.library,randomUUID()+".rls");
 copyFileSync(before,reference);
 const receipt=await verifyPolicyImport(host,{archive:reference,manifestSha256:proof.reference.digest,label:"public"});
 catalog.publish(reference,receipt,"public",proof.reference.digest);
 let busy=false;
 // Only CPU training/admission shim; the constraint worker, readers, catalog,
 // job journal and evidence projection are the actual Product implementations.
 const cpu:Cpu={host:{...host,policyHost:host,legacyLock:false},threadLimit:1,solveSource:"pinned-core-fixture",policyLockSource:"pinned-core-fixture",
  lockSource:undefined,catalog,busy:()=>busy,acquire:()=>{assert(!busy);busy=true;return()=>{busy=false;}},
  find:catalog.find,request:async()=>assert.fail("No desktop solve"),research:async()=>assert.fail("No base solver"),
  researchProgress:()=>undefined,cancel:()=>{},cancelDesktop:()=>false,close:async()=>{}};
 const lock=lockService(cpu,()=>true,()=>Math.max(freemem(),3*1024**3));
 const read=observations(studies,cpu);
 t.after(async()=>{await lock.close();await studies.close();rmSync(dir,{recursive:true,force:true});});
 const {action:_,...request}=proof.request,plan=lockPlan.parse({...request,rounds:1});
 const source=cpu.find(plan.studyId)!;await studies.trial(source,cpu.host);
 const legacy=lockService({...cpu,lockSource:"old-valued-writer",find:(id)=>{const e=catalog.find(id);return e?{...e,analysisProfile:undefined}:e;}},()=>true,()=>3*1024**3);
 try{await assert.rejects(legacy.preview(plan),{code:"LOCK_UNAVAILABLE"});}finally{await legacy.close();}

 const originalView=await studies.view("study-"+plan.studyId,plan.path.join("."),1);
 assert.equal(originalView.study.lockReference.policy,"exact");assert.equal(lockBlock(originalView,true,false),undefined);
 const start=performance.now(),raw=await lock.preview(plan),p=uiPreview.parse(raw);
 const previewMs=performance.now()-start;
 assert.equal(p.referencePolicySha256,proof.preview.referencePolicySha256);
 assert.equal((raw as Record<string,unknown>).reportSha256,proof.preview.reportSha256);
 assert.equal(p.referencePolicy,"exact");assert.deepEqual(p.plan,plan);
 await assert.rejects(lock.preview({...plan,referencePolicy:"decoded"}),{code:"LOCK_UNAVAILABLE"});
 const input={plan,previewId:p.previewId,intentId:p.intentId,requestId:randomUUID()};
 assert.throws(()=>lock.submit({...input,plan:{...plan,rounds:2}}),{code:"STALE_PREVIEW"});
 const jobStart=performance.now(),submitted=lock.submit(input);
 let done=lock.jobs.get(submitted.jobId);
 for(let i=0;i<400&&["queued","running"].includes(done.status);i++){await delay(25);done=lock.jobs.get(submitted.jobId);}
 assert.equal(done.status,"succeeded",JSON.stringify(done));assert(uiJob.safeParse(done).success,JSON.stringify(done));
 const elapsedMs=performance.now()-jobStart, result=done.result as any,id=result.studyId;
 assert.equal(result.layout,"policy-explicit-river-window/1");assert.equal(result.mode,"compact");assert.equal(result.referenceStudyId,plan.studyId);
 assert.equal(typeof id,"string");
 const derived=cpu.find(id)!;assert(derived);assert.equal(policyArchiveLayout(derived.archive,id),"policy-explicit-river-window/1");
 checkResponseArchive(derived.archive,id,result.archiveBytes,proof.derived);
 assert.equal(sha(),proof.reference.sha256);assert.equal(createHash("sha256").update(readFileSync(source.archive)).digest("hex"),proof.reference.sha256);
 assert.equal(catalog.list().entries.length,2);
 const imported=await verifyPolicyImport(host,{archive:derived.archive,manifestSha256:id,label:"derived"});
 assert.equal(imported.sourceKind,"locked-river-window/1");assert.equal(imported.referenceStudyId,plan.studyId);
 await assert.rejects(PolicyArchiveReader.open({...host,policyWindow:undefined},{archive:derived.archive,manifestSha256:id,label:"derived"}),/not enabled/);
 const limited=await PolicyArchiveReader.open({...host,metricBudgetBytes:1024},{archive:derived.archive,manifestSha256:id,label:"limited"});
 try{
   await assert.rejects(limited.metricRange([],1),{code:"POLICY_VALUE_RESOURCE_LIMIT"});
   assert.equal((await limited.range([],1)).node.valueStatus,"deferred");
 }finally{await limited.close();}

 const inspected=(await read.inspect(id,[],1)).observation;
 assert.equal(inspected.lockReference.policy,"unsupported");assert.equal(inspected.valueStatus,"deferred");
 assert.equal(inspected.harnessIdentity?.archiveKind,"policy-explicit-river-window/1");
 assert.deepEqual(inspected.ev,[null,null]);
 const derivedView=await studies.view("study-"+id,null,1);
 assert.equal(lockBlock(derivedView,true,false),"encoding");assert.equal(derivedView.study.policyLayout,"policy-explicit-river-window/1");
 assert.equal(loadedHarnessIdentity(derivedView)?.archiveKind,"policy-explicit-river-window/1");
 const metrics=await studies.view("study-"+id,null,1,null,new AbortController().signal);
 assert.equal(("evaluation" in metrics.study?metrics.study.evaluation?.method:undefined),"explicit-river-window-fixed-policy/1");
 assert.deepEqual(metrics.study.evBb,proof.metrics.ev);assert.deepEqual(metrics.study.equity,proof.metrics.eq);
 const locked=metrics.rows?.find(x=>x.combo==="9hTd");assert(locked);assert.deepEqual(locked.allocation,[0.25,0.75]);
 assert.equal(loadedHarnessIdentity(metrics)?.valueAvailability,"fixed-policy-ready");
 const descendant=(await read.inspect(id,[1],0,false,true)).observation;
 assert.equal(descendant.kind,"terminal");assert.equal(descendant.valueStatus,"ready");
 const compared=await read.compare(plan.studyId,plan.path,id,[],"direct-derivation",true);
 assert.equal(compared.relation,"direct-derivation");assert(compared.delta.ev.every(x=>typeof x==="number"));
 await assert.rejects(lock.preview({...plan,studyId:id,root:[],path:[]}),{code:"LOCK_UNAVAILABLE"});
 assert.equal(lock.submit({...input,requestId:randomUUID()}).jobId,submitted.jobId);
 // Separate constrained-equilibrium case with ancestor/root != selected node.
 const aggregate=lockPlan.parse({...plan,root:[],mode:"equilibrium",rounds:2,rule:{kind:"aggregate",action:"fold",deltaPp:10}});
 const ap=await lock.preview(aggregate),aj=lock.submit({plan:aggregate,previewId:ap.previewId,intentId:ap.intentId,requestId:randomUUID()});
 let settled=lock.jobs.get(aj.jobId);
 for(let i=0;i<400&&["queued","running"].includes(settled.status);i++){await delay(25);settled=lock.jobs.get(aj.jobId);}
 assert.equal(settled.status,"succeeded",JSON.stringify(settled));assert(uiJob.safeParse(settled).success,JSON.stringify(settled));
 const ar=settled.result as any;
 assert.equal(ar.quality.solution.rounds,2);assert.equal(ar.quality.solution.targets.length,1);
 assert(Math.abs(ar.quality.solution.targets[0].target-ar.quality.solution.targets[0].onReference)<1e-10);
 assert.equal((await read.compare(plan.studyId,plan.path,ar.studyId,[1],"direct-derivation",true)).relation,"direct-derivation");
 console.log(JSON.stringify({aggregate:ar.studyId,rounds:ar.quality.solution.rounds,target:ar.quality.solution.targets[0]}));

 console.log(JSON.stringify({previewMs,elapsedMs,bytes:result.archiveBytes,reference:plan.studyId,derived:id,
   restricted:result.quality.solution.restricted.halfNashConvPctPot,unlocked:result.quality.solution.unlocked.halfNashConvPctPot}));
});

test("real research service over isolated loopback: CLI and MCP share authorized NodeLock jobs and derived values",{
 skip:!core||!files||!python,timeout:30000,
},async t=>{
 const proof=JSON.parse(readFileSync(join(files!,"proof.json"),"utf8"));
 const dir=mkdtempSync(join(tmpdir(),"policy-window-research-"));
 const host={python:python!,evaluationRoot:core!,compact:true as const,policyWindow:true as const};
 const catalog=managedStudies(dir), studies=new OfflineStudies(()=>true);
 const reference=join(catalog.library,randomUUID()+".rls");copyFileSync(join(files!,proof.reference.file),reference);
 const receipt=await verifyPolicyImport(host,{archive:reference,manifestSha256:proof.reference.digest,label:"public"});
 catalog.publish(reference,receipt,"public",proof.reference.digest);
 let busy=false;
 const cpu:Cpu={host:{...host,policyHost:host,legacyLock:false},threadLimit:1,solveSource:"fixture-host",policyLockSource:"fixture-host",lockSource:undefined,
  catalog,busy:()=>busy,acquire:()=>{assert(!busy);busy=true;return()=>{busy=false;}},find:catalog.find,
  request:async()=>assert.fail("No desktop solve"),research:async()=>assert.fail("No base solver"),researchProgress:()=>undefined,cancel:()=>{},cancelDesktop:()=>false,close:async()=>{}};
 const file=join(dir,"access.json"),old=process.env.ASKSOLVER_RESEARCH_FILE;
 process.env.ASKSOLVER_RESEARCH_FILE=file;
 const service=researchService(studies,()=>true,cpu,undefined,join(dir,"knowledge.sqlite"));
 // Actual service, auth, public client and MCP transport; intentionally a
 // test loopback HTTP mount rather than claiming a Windows desktop handshake.
 const server=createServer(async(req,res)=>{
  const grant=service.access.authorize(req.headers.authorization);
  if(req.url!=="/api/research"||req.method!=="POST"||grant==="off"){res.writeHead(403).end();return;}
  const q=JSON.parse(await text(req));res.end(JSON.stringify(await service.call(q.tool,q.input,grant==="compute")));
 });
 const client=new Client({name:"policy-window-test",version:"1"});
 t.after(async()=>{await client.close();server.close();server.closeAllConnections();await service.close();await studies.close();
  if(old===undefined)delete process.env.ASKSOLVER_RESEARCH_FILE;else process.env.ASKSOLVER_RESEARCH_FILE=old;
  rmSync(dir,{recursive:true,force:true});});
 server.listen(0,"127.0.0.1");await once(server,"listening");const port=(server.address() as {port:number}).port;
 service.access.set("compute",port);
 const args=["--import","tsx","runtime/agent/cli.ts"];
 const cli=(tool:string,input:unknown)=>new Promise<any>((resolve,reject)=>{
  const child=execFile(process.execPath,[...args,tool,"-"],{env:{...process.env,ASKSOLVER_RESEARCH_FILE:file},timeout:12000,encoding:"utf8"},
   (err,stdout)=>{if(err&&err.code!==1)reject(err);else resolve(JSON.parse(stdout));});child.stdin?.end(JSON.stringify(input));
 });
 await client.connect(new StdioClientTransport({command:process.execPath,args:[...args,"mcp"],env:{ASKSOLVER_RESEARCH_FILE:file}}));
 const cap=await cli("capabilities.get",{});assert(cap.ok,JSON.stringify(cap));assert.deepEqual(cap.data.lock.streets,["river"]);
 assert.equal(cap.data.lock.policyWindow,"policy-explicit-river-window/1");
 const {action:_,...request}=proof.request,plan=lockPlan.parse({...request,rounds:1});
 const p=await cli("constraint.preview",plan);assert(p.ok,JSON.stringify(p));assert.equal(p.data.referencePolicySha256,proof.preview.referencePolicySha256);
 const payload={plan:p.data.plan,previewId:p.data.previewId,intentId:p.data.intentId}; // Client supplies stable requestId.
 const submitted=await client.callTool({name:"experiment_submit",arguments:payload});assert(!submitted.isError,JSON.stringify(submitted));
 const first=(submitted.structuredContent as any);assert(first.ok,JSON.stringify(first));
 const alias=await cli("experiment.submit",payload);assert(alias.ok);assert.equal(alias.data.jobId,first.data.jobId);
 let done:any;for(let i=0;i<200;i++){const q=await service.call("job.get",{jobId:first.data.jobId},true);assert(q.ok,JSON.stringify(q));done=q.data;
  if(!["queued","running"].includes(done.status))break;await delay(25);}
 assert.equal(done.status,"succeeded",JSON.stringify(done));checkResponseArchive(catalog.find(done.result.studyId)!.archive,done.result.studyId,done.result.archiveBytes,proof.derived);
 const derived=await client.callTool({name:"node_inspect",arguments:{studyId:done.result.studyId,path:[],includeValues:true}});
 const out=derived.structuredContent as any;assert(out.ok,JSON.stringify(out));assert.deepEqual(out.data.ev,proof.metrics.ev);
 const comparison=await cli("node.compare",{studyId:plan.studyId,path:plan.path,otherStudyId:done.result.studyId,otherPath:[],requireRelation:"direct-derivation"});
 assert(comparison.ok,JSON.stringify(comparison));assert(comparison.data.delta.ev.every((v:unknown)=>typeof v==="number"));
 service.access.set("read",port);assert(!(await client.listTools()).tools.some(x=>x.name==="constraint_preview"));
 assert.equal((await client.callTool({name:"experiment_submit",arguments:payload})).isError,true);
 assert.equal(catalog.list().entries.length,2);
});

test("actual derived policy window recovers interrupted publication only through authenticated window reader",{skip:!core||!files||!python},async()=>{
 const proof=JSON.parse(readFileSync(join(files!,"proof.json"),"utf8"));const dir=mkdtempSync(join(tmpdir(),"policy-window-recovery-"));
 const host={python:python!,evaluationRoot:core!,compact:true as const,policyWindow:true as const};
 try{
  const first=managedStudies(dir,{checkpoint:p=>{if(p==="after-journal")throw Error("stop after journal");}}),id=randomUUID(),archive=join(first.library,id+".rls");
  copyFileSync(join(files!,proof.derived.file),archive);const receipt=await verifyPolicyImport(host,{archive,manifestSha256:proof.derived.digest,label:"public lock"});
  const identity=await authenticateManagedPolicyPublication(host,archive,receipt);
  assert.throws(()=>first.publishGpu(id,receipt,"public lock",identity),/stop after journal/);
  const restored=managedStudies(dir);
  await assert.rejects(restored.recoverAuthenticatedPublication(p=>authenticateManagedPolicyPublication({...host,policyWindow:undefined},p.archive,p.receipt)),/POLICY_WINDOW_NOT_ENABLED/);
  await assert.rejects(restored.recoverAuthenticatedPublication(p=>authenticateManagedPolicyPublication(host,p.archive,{...p.receipt,referencePolicySha256:"a".repeat(64)})),/POLICY_PUBLICATION_BINDING/);
  assert.equal(restored.pendingPublication()?.manifestSha256,proof.derived.digest);
  await restored.recoverAuthenticatedPublication(p=>authenticateManagedPolicyPublication(host,p.archive,p.receipt));
  assert(restored.find(proof.derived.digest));assert.equal(restored.pendingPublication(),undefined);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("dual-capability host exposes hybrid only on actual complete physical archive; window combined values remain exact",{
 skip:!core||!files||!python,
},async t=>{
 const proof=JSON.parse(readFileSync(join(files!,"proof.json"),"utf8"));
 const host={python:python!,evaluationRoot:core!,compact:true as const,policyWindow:true as const,evaluationProtocol:"fixed-policy-hybrid/1" as const};
 const studies=new OfflineStudies(()=>true);t.after(()=>studies.close());
 const attach=async(r:{file:string;digest:string})=>studies.trial({
  archive:join(files!,r.file),digest:r.digest,label:"public",analysisProfile:"fixed-policy-lazy/1"
 },{...host,policyHost:host});
 const physical=await attach(proof.reference),window=await attach(proof.derived);
 // A window and a full physical study can coexist. Only a window uses the
 // standalone metric worker on a dual-capability host.
 const entry={archive:join(files!,proof.derived.file),manifestSha256:proof.derived.digest,label:"derived"};
 const low=await PolicyArchiveReader.open({...host,metricBudgetBytes:1024},entry);
 try {
  await assert.rejects(low.metricRange([],0), (error:unknown)=>{
   const f=error as {code:string;reason:string;limitDetail:{unit:string;stage:string;limit:number;required:number}};
   assert.equal(f.code,"POLICY_VALUE_RESOURCE_LIMIT");
   assert.equal(f.reason,"VALUE_LIMIT_WORKSPACE");
   assert.equal(f.limitDetail.stage,"river");
   assert.equal(f.limitDetail.unit,"bytes");
   assert.equal(f.limitDetail.limit,1024);
   assert(f.limitDetail.required>1024);
   return true;
  });
  assert.equal((await low.range([],0)).node.valueStatus,"deferred");
 } finally {await low.close();}
 const large=await PolicyArchiveReader.open({...host,metricBudgetBytes:1024**3},entry);
 try {
  const data=await large.metricRange([],1);
  assert.deepEqual(data.node.ev,proof.metrics.ev);
 } finally {await large.close();}
 const source=await studies.view(physical,null,0),derived=await studies.view(window,null,0);
 assert.equal(source.study.policyEvaluationProtocol,"fixed-policy-hybrid/1");
 assert.equal(derived.study.policyLayout,"policy-explicit-river-window/1");
 assert.equal(derived.study.policyEvaluationProtocol,undefined);
 await assert.rejects(studies.researchEquity(proof.derived.digest,[],0));
 await assert.rejects(studies.policyEvaluation(proof.derived.digest,"start-root"));
 await assert.rejects(studies.view(window,null,0,null,new AbortController().signal,true));
 const values=await studies.view(window,null,0,null,new AbortController().signal);
 assert("evaluation" in values.study);assert.equal(values.study.evaluation?.method,"explicit-river-window-fixed-policy/1");
 assert.deepEqual(values.study.evBb,proof.metrics.ev);
 // Exercise the same identity check the renderer uses after reopening.
 let reply: unknown = values;
 t.mock.method(globalThis,"fetch",async()=>Response.json(reply));
 const read=()=>readArchiveMetrics(derived as ArchivedStudyView,null,new AbortController().signal);
 const restored=await read();
 assert.deepEqual(restored.study.evBb,proof.metrics.ev);
 assert.deepEqual(restored.rows,values.rows);
 for (const change of [
  {policyLayout:"policy-lossless-1"},
  {evaluation:{...values.study.evaluation,method:"fixed-subtree-native/1"}},
  {evaluation:{...values.study.evaluation,archiveSha256:proof.reference.digest}},
 ]) {
  reply={...values,study:{...values.study,...change}};
  await assert.rejects(read(),/identity mismatch/);
 }
 const eq=await studies.researchEquity(proof.reference.digest,[],0);
 assert.equal(eq.node.valueStatus,"equity-ready");
 assert.deepEqual(eq.node.ev,[null,null]);
});

test("fresh authorized managed strategy mounts before explicit independent EQ capability check; unsupported host does not evaluate",{
 skip:!core||!files||!python,
},async t=>{
 const proof=JSON.parse(readFileSync(join(files!,"proof.json"),"utf8")),dir=mkdtempSync(join(tmpdir(),"policy-cold-eq-"));
 const host={python:python!,evaluationRoot:core!,compact:true as const,policyWindow:true as const,evaluationProtocol:"fixed-policy-hybrid/1" as const};
 const catalog=managedStudies(dir),archive=join(catalog.library,randomUUID()+".rls");
 copyFileSync(join(files!,proof.reference.file),archive);
 const receipt=await verifyPolicyImport(host,{archive,manifestSha256:proof.reference.digest,label:"public cold policy"});
 catalog.publish(archive,receipt,"public cold policy",proof.reference.digest);
 const readers=[new OfflineStudies(()=>true),new OfflineStudies(()=>true)];
 t.after(async()=>{for(const reader of readers)await reader.close();rmSync(dir,{recursive:true,force:true});});
 const query={studyId:proof.reference.digest,path:[],seat:0,target:{kind:"range"}};
 for(const [i,studies] of readers.entries()){
  const availableHost=i===0?host:{...host,evaluationProtocol:undefined};
  const cpu:Cpu={host:{...availableHost,policyHost:availableHost},threadLimit:1,solveSource:"public-only",policyLockSource:undefined,lockSource:undefined,
   catalog,busy:()=>false,acquire:()=>assert.fail("no training"),find:catalog.find,request:async()=>assert.fail("no training"),
   research:async()=>assert.fail("no training"),researchProgress:()=>undefined,cancel:()=>{},cancelDesktop:()=>false,close:async()=>{}};
  const service=researchService(studies,()=>true,cpu,undefined,join(dir,"knowledge-"+i+".sqlite"));
  try{
   assert.equal(await studies.hasFixedPolicyEquity(proof.reference.digest),false);
   const result=await service.call("range.equity",query,false);
   assert.equal(result.ok,i===0,JSON.stringify(result));
   assert.equal(await studies.hasFixedPolicyEquity(proof.reference.digest),i===0);
   if(!result.ok)assert.match(JSON.stringify(result),/POLICY_EQUITY_UNAVAILABLE/);
  }finally{await service.close();}
 }
});
