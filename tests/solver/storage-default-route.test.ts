import test from "node:test";
import assert from "node:assert/strict";
import { gpuStorageSelection, cpuStorageSelection, matchesStoragePlan, type GpuStorageMode, type CpuStorageMode } from "../../src/modules/analysis/storage-selection";
import { nativeFreezeProtocol } from "../../contracts/solver/cpu-optional";
import type { StorageProfile } from "../../contracts/solver/storage-target";
const profiles:StorageProfile[]=["s3-valued-full/1","s3-valued-standard/1","s3-valued-compact/1"];
const modes=["full","standard","compact"] as const;
const gpu=(mode:GpuStorageMode, extra:Partial<Parameters<typeof gpuStorageSelection>[0]>={})=>
  gpuStorageSelection({ready:true,mode,dcfr:true,archiveReplay:false,profiles,legacyFull:true,legacyReduced:true,useLegacy:false,byteAudit:false,qualityAudit:false,...extra});
const cpu=(mode:CpuStorageMode, extra:Partial<Parameters<typeof cpuStorageSelection>[0]>={})=>
  cpuStorageSelection({ready:true,mode,boardSize:3,bits:16,features:{storageTargets:[...profiles,"policy-lossless-1"],nativeFreeze:nativeFreezeProtocol},useLegacy:false,preferNative:true,byteAudit:false,qualityAudit:false,...extra});
test("GPU fresh valued modes default to authenticated direct target with no legacy conversion or independent audit",()=>{
  for(const mode of modes){
    const r=gpu(mode);
    assert.equal(r.blocked,undefined);
    assert.deepEqual(r.targetIntent,{profile:`s3-valued-${mode}/1`,audit:"writer-and-index",qualityAudit:false});
    assert.equal(r.directFull,false);assert.equal(r.reducedArchive,undefined);assert.equal(r.independentByteReadback,false);
  }
});
test("GPU no proven native producer blocks valued mode until explicit compatibility/RLP selection",()=>{
  for(const mode of modes){
    const r=gpu(mode,{profiles:[]});assert.equal(r.blocked,"unavailable");assert.equal(r.targetIntent,undefined);assert.equal(r.reducedArchive,undefined);assert.equal(r.directFull,false);
    const old=gpu(mode,{profiles:[],useLegacy:true});assert.equal(old.blocked,undefined);assert.equal(old.targetIntent,undefined);
    assert.equal(old.directFull,mode==="full");assert.equal(old.reducedArchive,mode==="full"?undefined:mode);
  }
  assert.equal(gpu("compact",{useLegacy:true,legacyReduced:false}).blocked,"unavailable");
  assert.equal(gpu("rlp",{profiles:[],dcfr:false}).blocked,undefined);
  assert.equal(gpu("compact",{dcfr:false}).blocked,"algorithm");
  assert.equal(gpu("full",{ready:false}).blocked,"checking");
});
test("old archive replay remains on frozen identity and never dispatches target even if available",()=>{
  for(const mode of modes){const r=gpu(mode,{archiveReplay:true,useLegacy:true});assert.equal(r.blocked,undefined);assert.equal(r.targetIntent,undefined);assert.equal(r.reducedArchive,undefined);assert.equal(r.directFull,false);}
  const r=gpu("standard",{byteAudit:true,qualityAudit:true});assert.deepEqual(r.targetIntent,{profile:"s3-valued-standard/1",audit:"independent-full",qualityAudit:true});
});
test("CPU native freeze defaults only on proven width-saving capability, including policy profile",()=>{
  for(const mode of [...modes,"policy"] as const){const r=cpu(mode);assert.equal(r.blocked,undefined);assert.equal(r.nativeExport,true);assert.equal(r.target?.profile,mode==="policy"?"policy-lossless-1":`s3-valued-${mode}/1`);}
  assert.equal(cpu("full",{bits:32}).nativeExport,false);assert.equal(cpu("full",{bits:8}).nativeExport,true);assert.equal(cpu("full",{preferNative:false}).nativeExport,false);
  assert.equal(cpu("policy",{boardSize:4}).blocked,"street");assert.equal(cpu("policy",{qualityAudit:true}).target?.qualityAudit,false);
  assert.equal(cpu("full",{features:{storageTargets:profiles}}).nativeExport,false);
  assert.equal(cpu("compact",{features:{}}).blocked,"unavailable");
  assert.equal(cpu("compact",{features:{},useLegacy:true}).blocked,undefined);assert.equal(cpu("compact",{features:{},useLegacy:true}).target,undefined);
  assert.equal(cpu("policy",{features:{},useLegacy:true}).blocked,"unavailable");
});
test("preflight confirms exact mode and verification intent, never accepts stale/fallback proof",()=>{
  const target=gpu("compact").targetIntent!;
  assert.equal(matchesStoragePlan(target,target),true);
  for(const r of [undefined,gpu("full").targetIntent,{...target,audit:"independent-full"},{...target,qualityAudit:true}, {...target,profile:"resident-policy/1"}])assert.equal(matchesStoragePlan(target,r),false);
  assert.equal(matchesStoragePlan(undefined,undefined),true);assert.equal(matchesStoragePlan(undefined,target),false);
});
