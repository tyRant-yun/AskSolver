import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { mainlineWorkerSource, mainlineModules } from "../../contracts/solver/resident-worker-pin.ts";
import { storageIntentForMode } from "../../contracts/solver/storage-target.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { residentApi, freezeResidentFlop, measuredResidentPreflight } from "../../runtime/engines/resident-flop.ts";

const M=2**20;
const menu=()=>({bet:"33%,75%",raise:"@1:60%"});
const request={
  profile:"resident-flop-dcfr/1",minBetCbb:100,vramCapBytes:8000*M,
  input:{caseId:"preflight-fixture",schemaVersion:8,board:["5h","Jc","7c"],pot:500,stack:10000,
    ranges:[{AsAh:1,KhKd:1},{QdQs:1,"8h8d":1}],
    streetMenus:{flop:[menu(),menu()],turn:[menu(),menu()],river:[menu(),menu()]},
    locks:[],limits:{maxIterations:128,maxMemoryBytes:2048*M,maxSeconds:30,targetExploitability:0}},
};
const plan=freezeResidentFlop(request);
function record(native:boolean, ok=false) {
  const cap=request.vramCapBytes, free=6500*M;
  return {protocol:"riverline-cuda-worker/1",ok,...(ok?{admission:"estimated"}:{code:"gpu-out-of-memory"}),
    inputSha256:plan.inputSha256,publicNodes:123456,limitBytes:cap,availableBytes:free-512*M,
    estimatedGpuBufferBytes:(ok?5000:7000)*M,runtimeMarginBytes:384*M,reserveBytes:512*M,
    fp32TableBytes:2048*M,device:{cudaFreeBytes:6800*M,nvmlFreeBytes:free,uuid:"fixture"},
    policyExport:native?"gpu-native-frozen-s3/1":"physical-pipeline/1",
    trainingLayout:{version:"resident-dcfr-layout/1",turnRiverStorage:"e6m9-weyl/1",archiveAverageEncoding:"little-endian-fp32",
      residentTableBytes:768*M,physicalPolicyBytes:1024*M}};
}

test("validated native and RLP preflight preserve the same actual measurements and distinguish reserves",()=>{
  for (const ok of [true,false]) {
    const native=measuredResidentPreflight(record(true,ok),plan,false,true);
    const rlp=measuredResidentPreflight(record(false,ok),plan);
    assert.equal(native.supported,ok);
    assert.equal(native.supported,rlp.supported);
    assert.deepEqual(native.vram,rlp.vram);
    assert.equal(native.vram.requiredBytes,(ok?5384:7384)*M);
    assert.equal(native.vram.effectiveAvailableBytes,5988*M);
    assert.equal(native.vram.userCapBytes,8000*M);
    assert.equal(native.data.publicNodes,123456);
  }
  const depleted=measuredResidentPreflight({...record(true),device:{cudaFreeBytes:0,nvmlFreeBytes:0,uuid:"fixture"},availableBytes:-512*M},plan,false,true);
  assert.equal(depleted.resource.availableBytes,0);
  assert.equal(depleted.supported,false);
});

test("preflight exposes only a safe model from the matched CUDA and NVML sample", () => {
  const uuid = "GPU-00000000-0000-0000-0000-000000000123";
  const name = "NVIDIA GeForce RTX 4070 SUPER";
  for (const ok of [false, true]) {
    const raw = record(true, ok);
    const read = (label: unknown, id = uuid) => measuredResidentPreflight(
      { ...raw, device: { ...raw.device, name: label, uuid: id } }, plan, false, true);
    const baseline = measuredResidentPreflight(raw, plan, false, true);
    const result = read(name);
    assert.deepEqual(result.vram, { ...baseline.vram, deviceName: name });
    assert.equal(result.supported, ok);
    assert.deepEqual(result.resource, baseline.resource);
    assert(!JSON.stringify(result.vram).includes(uuid));
    for (const invalid of [undefined, null, "", 1, uuid, "NVIDIA " + uuid,
      "NVIDIA\nGPU", "NVIDIA <script>", "NVIDIA C:\\model", "NVIDIA " + "X".repeat(65)]) {
      const unknown = read(invalid);
      assert.deepEqual(unknown.vram, baseline.vram);
      assert.deepEqual(unknown.resource, baseline.resource);
      assert.equal(unknown.supported, ok);
    }
    assert.deepEqual(read(name, "not-a-device-id").vram, baseline.vram);
  }
});

test("malformed, inconsistent or misbound rejection never yields a verified measurement",()=>{
  const raw=record(true);
  for (const invalid of [
    {...raw,inputSha256:"f".repeat(64)},{...raw,limitBytes:1},{...raw,availableBytes:0},
    {...raw,runtimeMarginBytes:0},{...raw,fp32TableBytes:undefined},{...raw,device:undefined},
    {...raw,publicNodes:undefined},{...raw,policyExport:"physical-pipeline/1"},
    {...raw,estimatedGpuBufferBytes:1},{...raw,code:"timeout"},{...raw,ok:true,admission:"estimated"},
  ]) assert.throws(()=>measuredResidentPreflight(invalid,plan,false,true));
});

// Deterministic child fixture, not a GPU benchmark. Executes the real residentApi
// plan/solve dispatch, trusted worker verification, process boundary, trace and
// JSON adapter for every direct storage mode and the legacy route.
const python=process.env.ASKSOLVER_TEST_PREFLIGHT_FIXTURE_PYTHON;
const evaluationRoot=process.env.ASKSOLVER_TEST_PREFLIGHT_FIXTURE_EVALUATION_ROOT;
test("resident API dispatch: all direct modes retain measured OOM, preserve trace and block solve", {skip:process.platform!=="win32"||!python||!evaluationRoot}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ask-resident-plan-fixture-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const installRoot=join(dir,"install"), workerRoot=join(installRoot,"gpu","cuda","worker");
  const worker=join(workerRoot,"worker.py");
  const make=(file:string,contents:string)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,contents);return file;};
  const sha=(data:Buffer|string)=>createHash("sha256").update(data).digest("hex");
  // Use the same worker.main() isolated boot as the actual installed program.
  const source=[
    "import sys, json, hashlib",
    "def main():",
    "    from pathlib import Path",
    "    cmd, args = sys.argv[1], sys.argv[2:]",
    "    policy = '--direct-policy-study' in args",
    "    if policy or cmd == 'resume-policy-study':",
    "        import study",
    "        assert '--direct-study' not in args and '--storage' not in args",
    "    if cmd == 'resume-policy-study':",
    "        assert hashlib.sha256(Path(args[0]).read_bytes()).hexdigest() == args[args.index('--lease-sha256')+1]",
    "        print(json.dumps(dict(protocol='riverline-cuda-worker/1',ok=False,code='rejected',message='incompatible native policy recovery lease')))",
    "        return 1",
    "    if cmd == 'solve':",
    "        assert policy and '--audit' in args and '--study-verify-quality' not in args",
    "        assert int(args[args.index('--cap')+1])==9000*1048576, 'no training after negative admission'",
    "        out = Path(args[1])",
    "        native = out.with_name('.'+out.stem+'.'+'f'*32+'.candidate.native')",
    "        lease = Path(str(native)+'.receipt.json')",
    "        native.write_bytes(b'stub')",
    "        lease.write_bytes(b'{}')",
    "        recovery = dict(kind='native-frozen-writer-index',archivePath=str(native),archiveBytes=4,leasePath=str(lease),leaseSha256=hashlib.sha256(b'{}').hexdigest(),manifestSha256='b'*64,sourceCommit=args[args.index('--source-commit')+1],contextVerified=True,writerIndexVerified=True,requiresFullSourceAuthentication=True)",
    "        print(json.dumps(dict(protocol='riverline-cuda-worker/1',ok=False,code='save-rejected',phase='save',message='fixture-original',recovery=recovery)))",
    "        return 1",
    "    assert cmd == 'preflight'",
    "    mode=args[args.index('--direct-study')+1] if '--direct-study' in args else ('legacyfull' if '--direct-full' in args else None)",
    "    result=json.loads("+JSON.stringify(JSON.stringify(record(false)))+")",
    "    result['inputSha256']=hashlib.sha256(open(args[0],'rb').read()).hexdigest()",
    "    result['limitBytes']=int(args[args.index('--cap')+1])",
    "    if policy: mode='compact'",
    "    if mode in ['full','standard','compact']:",
    "        result.update(policyExport='gpu-native-frozen-s3/1',requestedMode=mode,encoderSha256='a'*64,hostAvailable={'commit':16<<30,'ram':16<<30},studyPlan={'mode':mode,'archiveEstimateBytes':1048576,'nativeStagingUpperBytes':1048576,'estimatedTemporaryPeakBytes':2097152,'physicalPolicyBytes':1024,'reopenHostEstimateBytes':1048576,'encoderWorkers':1})",
    "    if policy:",
    "        result.update(policyExport='gpu-native-frozen-policy/1',requestedProfile='policy-lossless-1')",
    "        result['studyPlan']['profile']='policy-lossless-1'",
    "    if mode=='legacyfull':",
    "        result.update(policyExport='gpu-direct-full/1',encoderSha256='a'*64,hostAvailable={'commit':16<<30,'ram':16<<30},fullPlan={'archiveBytes':1048576,'taskBytes':1048576,'reserveBytes':1048576})",
    "    if result['limitBytes']==9000*1048576:",
    "        result.update(ok=True,admission='estimated',estimatedGpuBufferBytes=5000*1048576)",
    "        del result['code']",
    "    if result['limitBytes']==7000*1048576: del result['device']",
    "    print(json.dumps(result))",
    "    return 0 if result['ok'] else 1",
  ].join("\n");
  const moduleFiles=mainlineModules.map(stem=>make(join(workerRoot,stem+".py"),stem==="worker"?source:"# fixture only"));
  mkdirSync(join(workerRoot,"kernels"));
  const dll=make(join(installRoot,"gpu","target","resident","resident.dll"),"fixture");
  const packed=make(join(workerRoot,"packed_native.py"),"# fixture");
  const deps=["gpu/cuda/worker/packed_native.py","study-runtime/study/gpu_frozen.py","study-runtime/study/frozen_source.py","study-runtime/study/storage_target.py",
    ...["gpu_policy_frozen","policy_archive","policy_view","policy_views","policy_equity","policy_hybrid"].map(name=>"study-runtime/study/"+name+".py")];
  const files=deps.map(path=>({path,sha256:sha(readFileSync(path===deps[0]?packed:make(join(installRoot,...path.split("/")),"# fixture")))}));
  const build=(input:string[])=>{
    const h=createHash("sha256");
    for(const file of [...input].sort())h.update(basename(file)+"\0").update(createHash("sha256").update(readFileSync(file)).digest());
    return h.digest("hex");
  };
  const buildSha256=build([...moduleFiles,dll]);
  const install={python:python!,worker,buildSha256,sourceCommit:mainlineWorkerSource,evaluationRoot:evaluationRoot!,
    storageTargets:{protocol:"asksolver-storage-target/1" as const,sourceCommit:mainlineWorkerSource,
      buildSha256:build([...moduleFiles,dll,packed]),profiles:["s3-valued-full/1","s3-valued-standard/1","s3-valued-compact/1","policy-lossless-1"] as const,files,
      gpuPolicy:{producer:"gpu-native-frozen-policy/1" as const,encoderSha256:"a".repeat(64),recovery:"asksolver-gpu-native-policy-recovery/1" as const}}};
  const data=join(dir,"workspace"),catalog=managedStudies(data);
  mkdirSync(join(catalog.home,"jobs"),{recursive:true});
  const api=residentApi({...install,storageTargets:{...install.storageTargets,profiles:[...install.storageTargets.profiles]}},data,undefined,{
    catalog,host:{python:python!,evaluationRoot:evaluationRoot!,compact:true,policyHost:{python:python!,evaluationRoot:evaluationRoot!,compact:true}},
    acquire:()=>()=>{},open:async()=>{throw Error("Unexpected publication");},
  });
  t.after(()=>api.close());
  const trace=()=>JSON.parse(readFileSync(join(data,"resident-flop-v1","last-gpu-preflight.json"),"utf8"));
  const old=await api({op:"plan",request});
  assert.ok("vram" in old && "supported" in old);
  assert.equal(old.supported,false);
  assert.equal(trace().state,"resource-rejected");
  const previousFull=await api({op:"plan",request,directFull:true});
  assert.ok("vram" in previousFull && "supported" in previousFull);
  assert.equal(previousFull.supported,false);
  assert.deepEqual(previousFull.vram,old.vram);
  const supportedRequest={...request,vramCapBytes:9000*M};
  const legacyPass=await api({op:"plan",request:supportedRequest});
  assert.ok("vram" in legacyPass && "supported" in legacyPass);
  assert.equal(legacyPass.supported,true);
  for(const mode of ["full","standard","compact","policy"] as const){
    const targetIntent=storageIntentForMode(mode);
    const result=await api({op:"plan",request,targetIntent});
    assert.ok("vram" in result && "supported" in result && "targetIntent" in result);
    assert.equal(result.supported,false);
    assert.deepEqual(result.vram,old.vram);
    assert.deepEqual(result.targetIntent,targetIntent);
    const proof=trace();
    assert.equal(proof.state,"resource-rejected");
    assert.equal(proof.probes[0].classification,"CUDA_OVER_BUDGET");
    assert.equal(proof.probes[0].studyRuntimeVerified,true);
    assert.equal(proof.result.nodes,123456);
    assert.deepEqual(proof.result.vram,old.vram);
    await assert.rejects(api({op:"solve",request,targetIntent}),/CUDA_OVER_BUDGET/);
    assert.equal(trace().probes.length,1);
    assert.equal(catalog.list().entries.length,0);
    const success=await api({op:"plan",request:supportedRequest,targetIntent});
    assert.ok("vram" in success && "supported" in success);
    assert.equal(success.supported,true);
    assert.deepEqual(success.vram,legacyPass.vram);
    await assert.rejects(api({op:"plan",request:{...request,vramCapBytes:7000*M},targetIntent}),/CUDA_PREFLIGHT_REJECTED/);
    assert.equal(trace().state,"failed");
    assert.equal(trace().failure,"CUDA_PREFLIGHT_REJECTED");
  }
  // Admit the exact policy request, require --audit, retain the original
  // failure across a rejected lease retry and never register the dummy bytes.
  const targetIntent=storageIntentForMode("policy",true);
  await assert.rejects(api({op:"solve",request:supportedRequest,targetIntent}),/CUDA_NATIVE_SOURCE_RETAINED/);
  const jobs=await api({op:"native-recoveries"});
  assert(Array.isArray(jobs) && jobs.length===1);
  const [job]=jobs;
  assert(job && "kind" in job && job.kind==="native-source");
  const file=join(catalog.home,"jobs",job.id,"native-failure.json");
  const before=readFileSync(file,"utf8"), failure=JSON.parse(before);
  assert.equal(failure.message,"fixture-original");
  await assert.rejects(api({op:"native-recover",id:job.id}),/CUDA_NATIVE_RECOVERY_INVALID/);
  assert.equal(readFileSync(file,"utf8"),before);
  assert.equal(readFileSync(failure.recovery.archivePath,"utf8"),"stub");
  assert.equal(readFileSync(failure.recovery.leasePath,"utf8"),"{}");
  const context=JSON.parse(readFileSync(join(dirname(file),"target-intent.json"),"utf8"));
  const add=(name:string|null,raw:string,version=mainlineWorkerSource as string)=>{
    const id=randomUUID(),folder=join(catalog.home,"jobs",id);
    make(join(folder,"target-intent.json"),JSON.stringify({...context,sourceCommit:version}));
    make(join(folder,"frozen.json"),readFileSync(join(dirname(file),"frozen.json"),"utf8"));
    if(name)make(join(folder,name),raw);
    return id;
  };
  const invalid=add("native-result.json","{}"),torn=add("native-result.json","{");
  const outdated=add("native-failure.json",before,"d".repeat(40));
  const malformedLease=add("native-failure.json",JSON.stringify({ok:false,recovery:{}}));
  add("native-failure.json",JSON.stringify({ok:false,code:"cancelled"}));
  add(null,"");
  const shown=await api({op:"native-recoveries"});
  assert(Array.isArray(shown));
  const bad=[invalid,torn,malformedLease].map(id=>({id,kind:"unavailable",reason:"invalid-record"}));
  const expected=[job,...bad,{id:outdated,kind:"unavailable",reason:"source-version"}];
  assert.deepEqual(new Set<unknown>(shown),new Set<unknown>(expected));
  for(const id of [invalid,torn,outdated,malformedLease])
    await assert.rejects(api({op:"native-recover",id}));
  assert.equal(readFileSync(file,"utf8"),before);
  assert.equal(catalog.list().entries.length,0);
});
