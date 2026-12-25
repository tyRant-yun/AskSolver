import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  nativeFreezeProtocol, adaptiveCadenceProtocol, verifyCpuOptionalProof,
  assertCpuJobOptions, assertCpuOptionalReceipt,
} from "../../contracts/solver/cpu-optional.ts";

const sha="a".repeat(64), exe="b".repeat(64), cand="c".repeat(64),
  dll="d".repeat(64), frozen="e".repeat(64), ev="stream-"+sha+".dll";
const files=[
  {path:"compact-cpu.exe",sha256:exe},
  {path:"solver/study/candidate.py",sha256:cand},
  {path:"solver/target/study/"+ev,sha256:dll},
  {path:"solver/study/frozen_policy.py",sha256:frozen},
];
const proof={
  candidateSha256:cand, executableSha256:exe, evaluatorFile:ev,
  evaluatorSha256:dll,
};
const native={nativeFreeze:nativeFreezeProtocol,frozenPolicySha256:frozen};
const cadence={adaptiveCadence:adaptiveCadenceProtocol};
function probe(flag:string) {
  if(flag==="--describe-packed-v1")return "compact-study-packed/1 source="+sha+
    " average=physical-average-native/1 rounds=1000 bits=8,16,32 streets=3,4,5";
  if(flag==="--describe-cadence")return "compact-quality-cadence/1 profiles=no-target,fixed-target,adaptive-v1 adaptive-max-gap=1000";
  throw Error("Unexpected probe: "+flag);
}
test("legacy stage never probes unsupported options",()=>{
  assert.deepEqual(verifyCpuOptionalProof({files},sha,exe,()=>{throw Error("probed")}),{});
});
test("independently authenticated packed and adaptive handshakes",()=>{
  assert.deepEqual(verifyCpuOptionalProof({files,cpuOptions:{...proof,...native}},sha,sha,probe),{nativeFreeze:nativeFreezeProtocol});
  assert.deepEqual(verifyCpuOptionalProof({files,cpuOptions:{...proof,...cadence}},sha,sha,probe),cadence);
  assert.deepEqual(verifyCpuOptionalProof({files,cpuOptions:{...proof,...native,...cadence}},sha,sha,probe),{nativeFreeze:nativeFreezeProtocol,...cadence});
});
test("reject split sources, missing/different/duplicate module, evaluator or native claim",()=>{
  const cpuOptions={...proof,...native,...cadence};
  assert.throws(()=>verifyCpuOptionalProof({files,cpuOptions},sha,exe,probe),/SOURCE_MISMATCH/);
  for(const f of files) {
    assert.throws(()=>verifyCpuOptionalProof({files:files.filter(x=>x!==f),cpuOptions},sha,sha,probe),/SOURCE_MISMATCH/);
    assert.throws(()=>verifyCpuOptionalProof({files:[...files,f],cpuOptions},sha,sha,probe),/SOURCE_MISMATCH/);
    assert.throws(()=>verifyCpuOptionalProof({files:files.map(x=>x===f?{...x,sha256:sha}:x),cpuOptions},sha,sha,probe),/SOURCE_MISMATCH/);
  }
  assert.throws(()=>verifyCpuOptionalProof({files,cpuOptions},sha,sha,()=>probe("--describe-cadence")),/NATIVE_EXPORT_UNAVAILABLE/);
  assert.throws(()=>verifyCpuOptionalProof({files,cpuOptions},sha,sha,()=>probe("--describe-packed-v1")),/ADAPTIVE_CADENCE_UNAVAILABLE/);
});
const legacy={bits:16,target:0.5,rounds:20,ms:2000};
const adaptive={profile:"adaptive-v1" as const,maxGap:50};
test("job capabilities are separate, and adaptive requires fractional positive target and valid gap",()=>{
  assert.doesNotThrow(()=>assertCpuJobOptions({},legacy));
  assert.throws(()=>assertCpuJobOptions({}, {...legacy,nativeExport:true}),/NATIVE_EXPORT_UNAVAILABLE/);
  assert.throws(()=>assertCpuJobOptions({nativeFreeze:nativeFreezeProtocol},{...legacy,qualityCadence:adaptive}),/CADENCE_UNAVAILABLE/);
  assert.doesNotThrow(()=>assertCpuJobOptions(cadence,{...legacy,qualityCadence:adaptive}));
  assert.throws(()=>assertCpuJobOptions(cadence,{...legacy,target:0,qualityCadence:adaptive}),/CADENCE_INVALID/);
  assert.throws(()=>assertCpuJobOptions(cadence,{...legacy,qualityCadence:{...adaptive,maxGap:2}}),/CADENCE_INVALID/);
});
const nativeReceipt={
  policySourceEncoding:nativeFreezeProtocol,nativePolicySha256:sha,
  nativePolicyDescriptorSha256:exe,policySha256:cand,
  nativePolicy:{format:nativeFreezeProtocol,dtype:"u16le",bits:16,slots:50,bytes:100,order:"physical-average/2",forcedCode:1,normalization:"positive-sum-uniform-zero/1"},
  nativeFreezeRead:{nativeSpoolBytes:100,logicalSpoolBytes:200,captureSeconds:0.1,decodeSeconds:0.1,peakPackedBytes:100,peakDecodedBytes:200,maxReadSlots:50,readPackedBytes:100,freezeSeconds:0.1},
};
const qualityCadence={...adaptive,interval:10,targetCbb:0.5,timeMs:2000,
  checks:3,finalCheckedRound:20,finalReused:true,checkedRounds:[1,10,20],checkTriggers:["initial","scheduled","final"]};
test("receipt must independently certify only requested protocols",()=>{
  assert.doesNotThrow(()=>assertCpuOptionalReceipt(legacy,{rounds:20}));
  assert.doesNotThrow(()=>assertCpuOptionalReceipt({...legacy,nativeExport:true},{rounds:20,...nativeReceipt}));
  assert.doesNotThrow(()=>assertCpuOptionalReceipt({...legacy,qualityCadence:adaptive},{rounds:20,qualityCadence}));
  assert.doesNotThrow(()=>assertCpuOptionalReceipt({...legacy,nativeExport:true,qualityCadence:adaptive},{rounds:20,...nativeReceipt,qualityCadence}));
  assert.throws(()=>assertCpuOptionalReceipt(legacy,{rounds:20,...nativeReceipt}),/RECEIPT_MISMATCH/);
  assert.throws(()=>assertCpuOptionalReceipt(legacy,{rounds:20,qualityCadence}),/RECEIPT_MISMATCH/);
  assert.throws(()=>assertCpuOptionalReceipt({...legacy,nativeExport:true},{rounds:20}),/RECEIPT_MISMATCH/);
  assert.throws(()=>assertCpuOptionalReceipt({...legacy,qualityCadence:adaptive},{rounds:20}),/RECEIPT_MISMATCH/);
});
test("reject wrong native bits/bytes and falsely final-checked quality claims",()=>{
  assert.throws(()=>assertCpuOptionalReceipt({...legacy,bits:8,nativeExport:true},{rounds:20,...nativeReceipt}),/RECEIPT_MISMATCH/);
  assert.throws(()=>assertCpuOptionalReceipt({...legacy,nativeExport:true},{rounds:20,...nativeReceipt,nativePolicy:{...nativeReceipt.nativePolicy,bytes:200}}));
  for(const patch of [{targetCbb:1},{finalCheckedRound:19,checkedRounds:[1,10,19]},{checkedRounds:[1,21,20]},{finalReused:false}])
    assert.throws(()=>assertCpuOptionalReceipt({...legacy,qualityCadence:adaptive},{rounds:20,qualityCadence:{...qualityCadence,...patch}}));
});
