import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { residentStorageCapability } from "../../desktop/stage-resident.mjs";

const hash = (x) => createHash("sha256").update(x).digest("hex");
function fixture() {
  const root=mkdtempSync(join(tmpdir(),"asksolver-stage-contract-"));
  const gpu=join(root,"gpu"), study=join(root,"study-runtime");
  const workerPins={}, studyPins={};
  function put(base,path,bytes=path){
    const file=join(base,path);
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,bytes);
    return hash(bytes);
  }
  for(const name of ["worker.py","packed_native.py","export_fast.py","game.py","resident_layout.py","e6m9.py","reader.py"])
    workerPins[name]=put(gpu,"cuda/worker/"+name);
  for(const name of ["gpu_frozen.py","frozen_source.py","storage_target.py","archive.py","capacity.py",
    "parallel_full.py","stream_eval.py","replay.py","codec.py","physical.py","policy_archive.py","stream.py","store.py"])
    studyPins[name]=put(study,"study/"+name);
  for(const name of ["study/stream_eval.cpp","study/policy_codec.hpp","cuda/worker/native.cpp"])put(study,name);
  put(gpu,"target/resident/resident.dll","not a real DLL: fixture");
  put(gpu,"target/resident/resident.sha256","fixture stamp");
  const evaluator="stream-"+"a".repeat(64);
  const evaluatorHash=put(study,"target/study/"+evaluator+".dll","not a real evaluator: fixture");
  put(study,"target/study/"+evaluator+".sha256",evaluatorHash);
  const encoder=createHash("sha256");
  for(const name of ["gpu_frozen.py","archive.py","parallel_full.py","stream_eval.py","replay.py","codec.py",
      "capacity.py","physical.py","frozen_source.py","storage_target.py"])
    encoder.update(Buffer.from(studyPins[name],"hex"));
  for(const digest of [workerPins["export_fast.py"],workerPins["packed_native.py"],evaluatorHash])encoder.update(Buffer.from(digest,"hex"));
  const mapping=createHash("sha256");
  for(const name of ["game.py","e6m9.py","resident_layout.py","reader.py","packed_native.py"])
    mapping.update(name+"\0").update(Buffer.from(workerPins[name],"hex"));
  const commit="a".repeat(40),nativeHash="b".repeat(64);
  const probe={ok:true,protocol:"riverline-cuda-worker/1",storageCapability:"gpu-native-frozen-s3/1",
    sourceCommit:commit,sourceCommitBasis:"host-pinned",nativeBuildSha256:nativeHash,
    encoderSha256:encoder.digest("hex"),mappingImplementationSha256:mapping.digest("hex"),cudaInitialized:false,
    recovery:"native-frozen-writer-index/lease",nativeFormat:"research-gpu-packed-native/1",
    frozenSourceFormat:"asksolver-frozen-policy-source/1",workerPins,studyPins,
    profiles:{
      full:{profile:"s3-valued-full/1",mode:"full",layout:"physical",strategyEncoding:"raw-average-fp32",valueCoverage:"precomputed-front/lossless-river-replay"},
      standard:{profile:"s3-valued-standard/1",mode:"standard",layout:"physical-3",strategyEncoding:"river-positive-simplex/1",valueCoverage:"precomputed-front/residual-river-replay"},
      compact:{profile:"s3-valued-compact/1",mode:"compact",layout:"physical-2",strategyEncoding:"river-positive-simplex/2",valueCoverage:"precomputed-front/residual-river-replay"},
    }};
  return {root,gpu,study,probe,commit,nativeHash,run:(p=probe)=>residentStorageCapability(p,commit,nativeHash,gpu,study,root)};
}

test("stage capability binds exact payload files and only the real probed profile set",t=>{
  const f=fixture(); t.after(()=>rmSync(f.root,{recursive:true,force:true}));
  const cap=f.run();
  assert.equal(cap.protocol,"asksolver-storage-target/1");
  assert(!("libraryBudget" in cap));
  assert.equal(f.run({...f.probe,libraryBudget:"workspace-bytes/1"}).libraryBudget,"workspace-bytes/1");
  assert.throws(()=>f.run({...f.probe,libraryBudget:"workspace-bytes/2"}),/handshake/);
  assert.equal(cap.buildSha256,f.nativeHash);
  assert.deepEqual(cap.profiles,["s3-valued-full/1","s3-valued-standard/1","s3-valued-compact/1"]);
  assert(cap.files.some(x=>x.path==="gpu/cuda/worker/packed_native.py"));
  assert(cap.files.some(x=>x.path==="study-runtime/study/stream_eval.cpp"));
  assert(cap.files.some(x=>x.path.endsWith(".dll")));
  assert(!cap.files.some(x=>x.path.includes("resident-manifest.json")));
});
test("wrong native hash, initialized CUDA, partial producer, tampered files do not advertise target capability",t=>{
  const f=fixture(); t.after(()=>rmSync(f.root,{recursive:true,force:true}));
  for(const p of [{...f.probe,nativeBuildSha256:"e".repeat(64)},{...f.probe,cudaInitialized:true},{...f.probe,encoderSha256:"d".repeat(64)},
    {...f.probe,mappingImplementationSha256:"d".repeat(64)},
    {...f.probe,profiles:{full:f.probe.profiles.full}},
    {...f.probe,profiles:{...f.probe.profiles,compact:{...f.probe.profiles.compact,layout:"physical"}}},
    {...f.probe,studyPins:Object.fromEntries(Object.entries(f.probe.studyPins).filter(([k])=>k!=="frozen_source.py"))}])
    assert.throws(()=>f.run(p));
  writeFileSync(join(f.gpu,"cuda/worker/packed_native.py"),"corrupt");
  assert.throws(()=>f.run(),/source hash mismatch/);
});

test("GPU policy profile requires explicit producer, independently hashed encoder and reader pins",t=>{
 const f=fixture();t.after(()=>rmSync(f.root,{recursive:true,force:true}));const p=f.probe;
 p.profiles.policy={profile:"policy-lossless-1",mode:"compact",layout:"policy-lossless-1",strategyEncoding:"raw-average-fp32",valueCoverage:"strategy-reach-only/fixed-policy-lazy"};
 p.policyProducer="gpu-native-frozen-policy/1";p.policyRecovery="asksolver-gpu-native-policy-recovery/1";
 for(const name of ["gpu_policy_frozen.py","policy_view.py","policy_views.py","policy_equity.py","policy_hybrid.py"]){const value=Buffer.from(name);writeFileSync(join(f.study,"study",name),value);p.studyPins[name]=hash(value);}
 const encoder=createHash("sha256");for(const name of ["gpu_policy_frozen.py","gpu_frozen.py","policy_archive.py","codec.py","capacity.py","frozen_source.py","storage_target.py"])encoder.update(Buffer.from(p.studyPins[name],"hex"));
 for(const name of ["export_fast.py","packed_native.py"])encoder.update(Buffer.from(p.workerPins[name],"hex"));encoder.update(Buffer.from(hash("not a real evaluator: fixture"),"hex"));p.policyEncoderSha256=encoder.digest("hex");
 const result=f.run();assert.equal(result.gpuPolicy.encoderSha256,p.policyEncoderSha256);assert.deepEqual(result.policyStartStreets,["flop"]);assert.equal(result.profiles.at(-1),"policy-lossless-1");
 assert.throws(()=>f.run({...p,policyProducer:undefined}));assert.throws(()=>f.run({...p,policyEncoderSha256:"d".repeat(64)}),/Policy encoder identity/);
 assert.throws(()=>f.run({...p,profiles:{...p.profiles,policy:{...p.profiles.policy,layout:"physical-2"}}}));for(const missing of ["policy_view.py","policy_equity.py","policy_hybrid.py"])assert.throws(()=>f.run({...p,studyPins:Object.fromEntries(Object.entries(p.studyPins).filter(([k])=>k!==missing))}),/Missing policy reader/);
});
