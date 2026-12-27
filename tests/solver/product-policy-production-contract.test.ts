import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { basename, join } from "node:path";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { startRuntime } from "../../runtime/server.ts";
import { tmpdir } from "node:os";
import { productCpuStorage,productGpuStorage } from "../../src/modules/analysis/storage-selection.ts";
import { automaticallyReadValues } from "../../src/modules/analysis/archive-query.ts";
import { requireFreshPolicy, storageTargetExpectation, type StorageTargetCapability } from "../../contracts/solver/storage-target.ts";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { authenticateFrozenPolicyPublication } from "../../runtime/engines/policy-publication.ts";
import { nativeReceipt, assertNativeProducer, nativePlan } from "../../runtime/engines/resident-native-contract.ts";
import { bindPolicyLease, retirePolicyLease, publishNative, nativeTarget, freezeResidentFlop, residentApi } from "../../runtime/engines/resident-flop.ts";
import { PolicyArchiveReader } from "../../runtime/engines/policy-archive-reader.ts";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";
import { dcfr } from "../../runtime/engines/resident-adapter.ts";
const intent={profile:"policy-lossless-1",audit:"writer-and-index",qualityAudit:false} as const;
const base={ready:true,boardSize:3,bits:16,preferNative:true,byteAudit:false};
const cpuPolicy={storageTargets:["policy-lossless-1"] as const};const digest="a".repeat(64);
test("new Product storage cannot select valued/RLP profiles or unsupported streets",()=>{
 assert.equal(productCpuStorage({...base,features:{storageTargets:["s3-valued-compact/1"]}}).blocked,"unavailable");assert.deepEqual(productCpuStorage({...base,features:cpuPolicy}).target,intent);
 for(const boardSize of [4,5]){assert.equal(productCpuStorage({...base,boardSize,features:cpuPolicy}).blocked,"street");assert.deepEqual(productCpuStorage({...base,boardSize,features:{...cpuPolicy,policyStartStreets:["flop","turn","river"]}}).target,intent);}
 assert.equal(storageTargetExpectation("policy-lossless-1","cpu","river").layout,"policy-lossless-1");assert.throws(()=>storageTargetExpectation("policy-lossless-1","gpu","turn"));
 assert.equal(productGpuStorage({ready:true,dcfr:true,byteAudit:false,profiles:["s3-valued-compact/1"]}).blocked,"unavailable");assert.equal(productGpuStorage({ready:true,dcfr:false,byteAudit:false,profiles:["policy-lossless-1"]}).blocked,"algorithm");assert.deepEqual(productGpuStorage({ready:true,dcfr:true,byteAudit:false,profiles:["policy-lossless-1"]}).targetIntent,intent);
 assert.throws(()=>requireFreshPolicy(undefined));assert.throws(()=>requireFreshPolicy({profile:"s3-valued-compact/1",audit:"writer-and-index",qualityAudit:false}));
});
test("automatic metrics require a selected policy/stored position; chance menu stays lightweight",()=>{
 const view=(profile:string,kind:string,mass=1)=>({kind,study:{profile},rows:[{compatibleMass:mass}]} as ArchivedStudyView);
 assert.equal(automaticallyReadValues(view("fixed-policy-lazy/1","decision",0)),false);
 assert.equal(automaticallyReadValues(view("fixed-policy-lazy/1","decision"),false),true);assert.equal(automaticallyReadValues(view("fixed-policy-lazy/1","terminal")),true);
 assert.equal(automaticallyReadValues(view("fixed-policy-lazy/1","chance")),false);assert.equal(automaticallyReadValues(view("stored-values/1","decision"),false),false);assert.ok(!automaticallyReadValues(undefined));
});
const request={profile:"resident-flop-dcfr/1",minBetCbb:100,vramCapBytes:2048*2**20,input:{caseId:"policy-fixture",schemaVersion:8,board:["2s","7s","Jh"],pot:200,stack:500,ranges:[{"AcKc":.6,"AdKd":.6,"QsTs":.3},{"AcQc":.7,"AdQd":.7,"KsTs":.4,"AsQs":.2}],streetMenus:Object.fromEntries(["flop","turn","river"].map(x=>[x,[{bet:"50%",raise:""},{bet:"jam",raise:""}]])),limits:{maxIterations:4,maxMemoryBytes:2048*2**20,maxSeconds:60,targetExploitability:0},locks:[]}};
function install(cap:StorageTargetCapability){return {python:"ignored",worker:"ignored",sourceCommit:mainlineWorkerSource,buildSha256:cap.buildSha256,storageTargets:cap};}
const capBase={protocol:"asksolver-storage-target/1",sourceCommit:mainlineWorkerSource,buildSha256:digest,profiles:["s3-valued-compact/1"],files:[{path:"gpu/cuda/worker.py",sha256:digest}]} as StorageTargetCapability;
test("actual native argument builder uses dedicated policy producer; desktop guard rejects old fresh requests",async()=>{
 const frozen=freezeResidentFlop(request);assert.equal(frozen.algorithm,dcfr);
 assert.throws(()=>nativeTarget(install({...capBase,profiles:["policy-lossless-1"]}),frozen,intent),/CUDA_STORAGE_TARGET_UNAVAILABLE/);
 const cap:StorageTargetCapability={...capBase,profiles:[...capBase.profiles,"policy-lossless-1"],gpuPolicy:{producer:"gpu-native-frozen-policy/1",encoderSha256:digest,recovery:"asksolver-gpu-native-policy-recovery/1"}};
 const target=nativeTarget(install(cap),frozen,intent);assert(target.flags.includes("--direct-policy-study"));assert(!target.flags.includes("--direct-study"));assert(nativeTarget(install(cap),frozen,{...intent,profile:"s3-valued-compact/1"}).flags.includes("--direct-study"));
 const dir=mkdtempSync(join(tmpdir(),"policy-product-guard-"));const api=residentApi(install(cap),dir,undefined,undefined,undefined,true);
 try{for(const op of ["plan","solve"]){await assert.rejects(api({op,request}),/CUDA_POLICY_STORAGE_REQUIRED/);await assert.rejects(api({op,request,targetIntent:{...intent,profile:"s3-valued-compact/1"}}),/CUDA_POLICY_STORAGE_REQUIRED/);}}finally{api.close();rmSync(dir,{recursive:true,force:true});}
});
test("actual HTTP production routes retire all legacy valued archive conversion requests before work",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"policy-production-retired-"));
 const runtime=startRuntime({directory:dir,workspaceId:"policy-retired-http",port:0,serve:true,residentFlop:install(capBase)});
 try{
  await once(runtime.server,"listening");const address=runtime.server.address();assert(address&&typeof address!=="string");
  const base="http://127.0.0.1:"+address.port;const session=await(await fetch(base+"/api/analysis/session")).json();
  assert.equal(session.residentFlop,true);assert.notEqual(session.residentDirectFull,true);assert.notEqual(session.residentReducedSave,true);
  const post=async(path:string,body:unknown)=>{const res=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json","x-riverline-session":session.token},body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
  const cpu=await post("/api/analysis/cpu-study",{solutionId:"legacy",contentHash:digest,path:[]});assert.equal(cpu.status,422);assert.equal(cpu.body.code,"CPU_POLICY_STORAGE_REQUIRED");
  const id=randomUUID();for(const cmd of [{op:"archive"},{op:"archive",storageMode:"standard"},{op:"archive",storageMode:"compact"},{op:"evaluate"}]){
    const r=await post("/api/analysis/resident-flop",{...cmd,id,manifest:digest});assert.equal(r.status,422);assert.equal(r.body.code,"CUDA_LEGACY_WRITER_RETIRED");
  }
  const catalog=await post("/api/analysis/resident-flop",{op:"catalog"});assert.equal(catalog.status,200);assert.deepEqual(catalog.body,[]);assert(!existsSync(join(dir,"resident-flop-v1",id)));
 }finally{await runtime.close();rmSync(dir,{recursive:true,force:true});}
});
test("valued telemetry is separately validated; profile cannot pass as policy",()=>{
 const valued={...intent,profile:"s3-valued-compact/1"} as const,source={format:"asksolver-frozen-policy-source/1",backend:"gpu",encoding:"research-gpu-packed-native/1",inputSha256:digest,topologySha256:digest,gameId:digest,sourceCommit:mainlineWorkerSource,buildSha256:digest,algorithm:dcfr,rounds:4,publicNodes:100,scope:"complete-tree",qualityBasis:"not-evaluated",sourceQualitySha256:digest,artifactSha256:digest,artifactBytes:100,logicalPolicyBytes:120,policySha256:null,mappingSha256:digest,trainingLayoutSha256:digest,precisionSha256:digest};
 const r={requestedMode:"compact",actualMode:"compact",mode:"compact",pipeline:"gpu-native-frozen-s3/1",manifestSha256:digest,gameId:digest,nodes:100,archiveBytes:100,targetIntent:valued,targetWitness:{},frozenSource:source,frozenSourceSha256:digest,physicalPolicySha256:digest,logicalPolicyBytesConsumed:120,archiveSampledReadback:true,archiveByteVerified:false,nativeSourceVerified:true,sourceQuality:null};assertNativeProducer(nativeReceipt.parse(r),valued);
 const a={encoderWorkers:2,serialHostBytes:100,estimatedHostBytes:200,parallelHostBytes:200,denseBankBytes:10,optionalParallelBytes:100,hostRoomBytes:10**9,physicalAvailableBytes:2*10**9,commitAvailableBytes:10**9,reason:null};const measured={...r,encoderAdmission:a,plan:{encoderWorkers:2,reopenHostEstimateBytes:100},saveTimings:{encoder_workers:2}};
 assertNativeProducer(nativeReceipt.parse(measured),valued);assert.throws(()=>nativeReceipt.parse({...measured,encoderAdmission:{...a,commitAvailableBytes:10}}));assert.throws(()=>assertNativeProducer(nativeReceipt.parse({...measured,saveTimings:{encoder_workers:1}}),valued));assert.throws(()=>assertNativeProducer(nativeReceipt.parse(measured),intent));
 const policy={...r,pipeline:"gpu-native-frozen-policy/1",requestedProfile:"policy-lossless-1",actualProfile:"policy-lossless-1",layout:"policy-lossless-1",metricsState:"not-materialized",sourceRetained:true,retainedNativeSourcePath:"/fixture/one.native",retainedLeasePath:"/fixture/one.native.receipt.json",leaseSha256:digest,targetIntent:intent,plan:{profile:"policy-lossless-1",mode:"compact",valueEvaluationBytes:0,encoderWorkers:2},saveTimings:{encoder_workers:2},writerVerification:{sourcePolicyShaComputed:true,sourceBankShaAuthenticated:true,frozenRawAndLogicalAuthenticated:true}};
 assertNativeProducer(nativeReceipt.parse(policy),intent);assert.throws(()=>assertNativeProducer(nativeReceipt.parse({...policy,plan:{...policy.plan,valueEvaluationBytes:16}}),intent));assert.throws(()=>assertNativeProducer(nativeReceipt.parse({...policy,saveTimings:{encoder_workers:1}}),intent));assert.throws(()=>assertNativeProducer(nativeReceipt.parse({...policy,writerVerification:{...policy.writerVerification,sourceBankShaAuthenticated:false}}),intent));
});
const fixture=process.env.GPU_POLICY_PRODUCT_FIXTURE,core=process.env.GPU_POLICY_PRODUCT_CORE,python=process.env.GPU_POLICY_PRODUCT_PYTHON;
test("actual Core host fake-device worker -> Product policy reader -> catalog -> metrics and exact retirement",{skip:!(fixture&&core&&python)},async()=>{
 const evidence=JSON.parse(readFileSync(join(fixture!,"worker.json"),"utf8"));const s=assertNativeProducer(nativeReceipt.parse(evidence.result.study),intent);assert(s.pipeline==="gpu-native-frozen-policy/1");assert.throws(()=>assertNativeProducer(s,{...intent,profile:"s3-valued-compact/1"}));assert.throws(()=>nativeReceipt.parse({...s,actualProfile:"s3-valued-compact/1"}));
 const plan=nativePlan.parse(evidence.plan);assert.equal(plan.requestedProfile,"policy-lossless-1");assert.equal(plan.studyPlan.profile,"policy-lossless-1");
 const catalog=managedStudies(fixture!),host={python:python!,evaluationRoot:core!,compact:true as const};const lib={catalog,host:{...host,policyHost:host},acquire:()=>()=>{},open:async(d:string)=>{const e=catalog.find(d);assert(e&&e.analysisProfile==="fixed-policy-lazy/1");const reader=await PolicyArchiveReader.open(host,{archive:e.archive,manifestSha256:e.digest,label:e.label});await reader.close();}};
 const config={...install({...capBase,sourceCommit:evidence.cap.sourceCommit,buildSha256:evidence.cap.nativeBuildSha256,profiles:["policy-lossless-1"],gpuPolicy:{producer:evidence.cap.policyProducer,encoderSha256:evidence.cap.policyEncoderSha256,recovery:evidence.cap.policyRecovery}}),sourceCommit:evidence.cap.sourceCommit};
 const file=join(catalog.library,evidence.job+".rls"),source=s.retainedNativeSourcePath,lease=s.retainedLeasePath;const proof=await bindPolicyLease(s,config,lib,evidence.job,intent);assert.equal(await retirePolicyLease(s,config,lib,evidence.job,intent,proof),false);assert(existsSync(source)&&existsSync(lease));
 await assert.rejects(bindPolicyLease({...s,leaseSha256:digest},config,lib,evidence.job,intent));const original=readFileSync(lease);writeFileSync(lease,Buffer.concat([original,Buffer.from(" ")]));await assert.rejects(bindPolicyLease(s,config,lib,evidence.job,intent));writeFileSync(lease,original);
 assert.equal(s.archiveByteVerified,!!evidence.recovered);const result=await publishNative(config,lib,{inputSha256:s.frozenSource.inputSha256,pot:200},file,s,intent,s.nodes,!!evidence.recovered);assert.equal(result.study,s.manifestSha256);assert.notEqual(result.status,"registered-open-failed");assert.equal(catalog.list().entries[0].receipt.analysisProfile,"fixed-policy-lazy/1");assert.equal(catalog.list().entries[0].receipt.retainedNativeSourcePath,undefined);
 const entry=catalog.find(s.manifestSha256)!;const reader=await PolicyArchiveReader.open(host,{archive:entry.archive,manifestSha256:entry.digest,label:entry.label});try{const root=await reader.node([]);assert.equal(root.valueStatus,"deferred");assert.deepEqual(root.ev,[null,null]);const values=await reader.metricRange([],0,new AbortController().signal);assert.equal(values.node.valueStatus,"ready");assert.notEqual(values.node.ev[0],null);await reader.verify();}finally{await reader.close();}
 assert.equal(await retirePolicyLease(s,config,lib,evidence.job,intent,proof),true);assert(!existsSync(source)&&!existsSync(lease)&&existsSync(entry.archive));
});
const multiblock=process.env.GPU_POLICY_MULTIBLOCK_FIXTURE;
test("a registered GPU study needs intact non-root banks and a matching durable catalog before source retirement",
 {skip:!(multiblock&&core&&python)},async t=>{
 const dir=mkdtempSync(join(tmpdir(),"policy-gpu-retirement-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const catalog=managedStudies(dir),host={python:python!,evaluationRoot:core!,compact:true as const};
 const lib={catalog,host:{...host,policyHost:host},acquire:()=>()=>{},open:async(d:string)=>{
  const e=catalog.find(d)!;
  const reader=await PolicyArchiveReader.open(host,{archive:e.archive,manifestSha256:d,label:e.label});
  try{assert.equal((await reader.node([])).kind,"decision");}finally{await reader.close();}
 }};
 const raw=JSON.parse(readFileSync(join(multiblock!,"gpu.json"),"utf8")),sourceCommit=raw.study.frozenSource.sourceCommit;
 const config={...install({...capBase,sourceCommit,buildSha256:raw.buildSha256,profiles:["policy-lossless-1"],
  gpuPolicy:{producer:"gpu-native-frozen-policy/1",encoderSha256:raw.encoderSha256,recovery:"asksolver-gpu-native-policy-recovery/1"}}),sourceCommit};
 const id=randomUUID(),nativeFile="."+id+"."+randomUUID().replaceAll("-","")+".candidate.native";
 const file=join(catalog.library,id+".rls"),source=join(catalog.library,nativeFile),lease=source+".receipt.json";
 const original=join(multiblock!,basename(raw.study.retainedNativeSourcePath));
 copyFileSync(join(multiblock!,"output.rls"),file);
 copyFileSync(original,source);
 const relocated=JSON.stringify({...JSON.parse(readFileSync(original+".receipt.json","utf8")),nativeFile});
 writeFileSync(lease,relocated);
 const s=assertNativeProducer(nativeReceipt.parse({...raw.study,retainedNativeSourcePath:source,
  retainedLeasePath:lease,leaseSha256:createHash("sha256").update(relocated).digest("hex")}),intent);
 assert(s.pipeline==="gpu-native-frozen-policy/1");
 const proof=await bindPolicyLease(s,config,lib,id,intent);
 const result=await publishNative(config,lib,{inputSha256:s.frozenSource.inputSha256,pot:2000},file,s,intent,s.nodes);
 assert.equal(result.status,undefined);
 const archive=catalog.find(s.manifestSha256)!.archive;
 const bytes=readFileSync(archive),corrupt=Buffer.from(bytes);
 corrupt[Math.floor(bytes.length/2)]^=1;
 writeFileSync(archive,corrupt);
 await lib.open(s.manifestSha256);
 await assert.rejects(authenticateFrozenPolicyPublication(host,archive,catalog.registeredReceipt(s.manifestSha256),true));
 const retire=()=>retirePolicyLease(s,config,lib,id,intent,proof);
 await assert.rejects(retire(),/CUDA_NATIVE_RECOVERY_TARGET_UNVERIFIED/,"a readable root cannot authorize source removal");
 assert(existsSync(source)&&existsSync(lease));
 writeFileSync(archive,bytes);
 const registry=join(catalog.home,"catalog.json"),saved=readFileSync(registry);
 writeFileSync(registry,"[]");
 await assert.rejects(retire(),/CUDA_NATIVE_RECOVERY_TARGET_UNVERIFIED/);
 assert(existsSync(source)&&existsSync(lease));
 writeFileSync(registry,saved);
 await assert.rejects(retirePolicyLease({...s,physicalPolicySha256:digest},config,lib,id,intent,proof),/CUDA_NATIVE_RECOVERY_TARGET_UNVERIFIED/);
 assert.equal(await retirePolicyLease(s,config,lib,id,intent),false);
 assert.equal(await retirePolicyLease(s,config,lib,id,intent,{...proof,leaseSha256:digest}),false);
 const replaced={...lib,open:async(d:string)=>{await lib.open(d);writeFileSync(archive,corrupt);}};
 await assert.rejects(retirePolicyLease(s,config,replaced,id,intent,proof),/CUDA_NATIVE_RECOVERY_TARGET_UNVERIFIED/);
 writeFileSync(archive,bytes);
 assert(existsSync(source)&&existsSync(lease));
 assert.equal(await retire(),true);
 assert(!existsSync(source)&&!existsSync(lease));
 assert.deepEqual(readFileSync(archive),bytes);
});
const current=process.env.CPU_POLICY_PRODUCT_FIXTURES,oldCore=process.env.POLICY_PRODUCT_OLD_CORE;
test("actual CPU current turn/river policy reader; unsupported older reader fails safely",{skip:!(current&&core&&python)},async()=>{
 const host={python:python!,evaluationRoot:core!,compact:true as const};for(const street of [4,5]){const folder=join(current!,"cpu"+street),archive=join(folder,"policy.rls"),r=JSON.parse(readFileSync(join(folder,"receipt.json"),"utf8")),original=readFileSync(archive),entry={archive,manifestSha256:r.manifestSha256,label:"public current-street fixture"};
 const reader=await PolicyArchiveReader.open(host,entry);try{assert.equal(reader.meta.policyGeometry,"current-street-physical/1");const root=await reader.node([]);assert.equal(root.board.length,street);assert.equal(root.valueStatus,"deferred");const values=await reader.metricRange([],0);assert.equal(values.node.valueStatus,"ready");assert.notEqual(values.node.eq[0],null);await reader.verify();}finally{await reader.close();}
 if(oldCore)await assert.rejects(PolicyArchiveReader.open({...host,evaluationRoot:oldCore},entry));assert.deepEqual(readFileSync(archive),original);}
});

test("authenticates real policy archive before durable publish, then full recovery after interrupted journal",{skip:!(current&&core&&python)},async()=>{
 const host={python:python!,evaluationRoot:core!,compact:true as const};const source=join(current!,"cpu5","policy.rls"),raw=JSON.parse(readFileSync(join(current!,"cpu5","receipt.json"),"utf8"));
 const folder=mkdtempSync(join(tmpdir(),"policy-authenticated-publish-"));
 try{
  const initial=managedStudies(folder,{checkpoint:phase=>{if(phase==="after-journal")throw Error("injected process stop after journal");}}),id=randomUUID(),archive=join(initial.library,id+".rls");copyFileSync(source,archive);
  const reader=await PolicyArchiveReader.open(host,{archive,manifestSha256:raw.manifestSha256,label:"public fixture"});let receipt;
  try{receipt={...raw.provenance,analysisProfile:"fixed-policy-lazy/1",mode:"compact",manifestSha256:raw.manifestSha256,gameId:reader.meta.gameId,board:reader.meta.game.board,nodes:reader.meta.provenance.nodes,archiveBytes:raw.archiveBytes,source:"CPU"};}finally{await reader.close();}
  const identity=await authenticateFrozenPolicyPublication(host,archive,receipt,false);
  await assert.rejects(authenticateFrozenPolicyPublication(host,archive,{...receipt,physicalPolicySha256:digest},false),/POLICY_PUBLICATION_BINDING/);
  assert.throws(()=>initial.publishGpu(id,receipt,"public strategy",identity),/injected process stop/);assert(existsSync(archive));
  const next=managedStudies(folder);assert.throws(()=>next.ensureWritable());assert.equal(next.pendingPublication()?.manifestSha256,receipt.manifestSha256);
  await assert.rejects(next.recoverAuthenticatedPublication(p=>authenticateFrozenPolicyPublication(host,p.archive,{...p.receipt,gameId:digest},true)));
  assert(existsSync(archive));assert(!next.find(receipt.manifestSha256));
  await next.recoverAuthenticatedPublication(p=>authenticateFrozenPolicyPublication(host,p.archive,p.receipt,true));
  assert(!existsSync(archive));assert.equal(next.pendingPublication(),undefined);assert(next.find(receipt.manifestSha256));next.ensureWritable();
  assert.deepEqual(readFileSync(next.find(receipt.manifestSha256)!.archive),readFileSync(source));
 }finally{rmSync(folder,{recursive:true,force:true});}
});
