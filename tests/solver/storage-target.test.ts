import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, writeFileSync, utimesSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { storageTargetCapability, storageIntentForMode, modeForStorageProfile, assertStorageVerification, storageVerificationLabel } from "../../contracts/solver/storage-target.ts";
import { managedStudies, archivePublicationIdentity } from "../../runtime/analysis/managed-studies.ts";
const digest="a".repeat(64), proof={byteScope:"writer-index",rootReadback:true,indexedOnAccess:true,numericAudit:"not-independent"};
test("full storage is a mode, not independently verified bytes/EV; policy metrics explicitly deferred",()=>{
 for(const mode of ["full","standard","compact"] as const){
  const target=storageIntentForMode(mode); assert.equal(modeForStorageProfile(target.profile),mode);
  assert.equal(target.audit,"writer-and-index"); assert.equal(target.qualityAudit,false);
  assert.deepEqual(assertStorageVerification(target,proof),proof);
  assert.throws(()=>assertStorageVerification(storageIntentForMode(mode,true),proof));
  assert.throws(()=>assertStorageVerification(storageIntentForMode(mode,false,true),proof));
 }
 assert.equal(modeForStorageProfile(storageIntentForMode("policy").profile),"compact");
 assert.throws(()=>storageIntentForMode("policy",false,true));
 assert.match(storageVerificationLabel(proof,"en","strategy-reach-only/fixed-policy-lazy"),/EV\/EQ deferred/);
 assert.match(storageVerificationLabel(proof,"en"),/Writer\/index checks only.*Not independently numerically audited/);
 assert.doesNotMatch(storageVerificationLabel(proof,"en"),/All archive bytes checked/);
 assert.match(storageVerificationLabel({...proof,byteScope:"full-readback"},"zh-CN"),/全字节校验.*未独立数值复核/);
});
test("publication checks exact immutable file identity, not just same-length content or manifest receipt",()=>{
 const dir=mkdtempSync(join(tmpdir(),"ask-pub-identity-"));
 try{
  const c=managedStudies(dir),id=randomUUID(),target=join(c.library,id+".rls");
  const receipt={mode:"full",archiveBytes:4,manifestSha256:digest,gameId:digest,board:["Ah","Ks","8s"],nodes:1,storageVerification:proof};
  writeFileSync(target,"abcd"); const original=archivePublicationIdentity(target);
  writeFileSync(target,"ABCD"); const st=statSync(target); utimesSync(target,st.atime,new Date(st.mtimeMs+1000));
  assert.throws(()=>c.publishGpu(id,receipt,"Unchanged?",original),/变化/);
  assert.equal(c.list().entries.length,0); assert.equal(readFileSync(target,"utf8"),"ABCD");
  assert(!existsSync(join(c.home,"gpu-publish.json")));
  assert(!existsSync(join(c.home,"publication-v2.json")));
  // An authentic newly observed writer source may register, still without
  // calling byte/EV audit. This tiny fake is not a real study byte proof.
  const current=archivePublicationIdentity(target);c.publishGpu(id,receipt,"Fixture",current);
  assert.equal(c.list().entries[0].receipt.storageVerification instanceof Object,true);
  assert.equal(c.list().entries[0].receipt.archiveVerified,undefined);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("hybrid CPU capability requires complete explicit source closure without claiming GPU reader capability",()=>{
 const names=["policy_view.py","policy_views.py","policy_equity.py","policy_hybrid.py"];
 const cap={protocol:"asksolver-storage-target/1",sourceCommit:"a".repeat(40),buildSha256:digest,
 profiles:["policy-lossless-1"],policyEvaluationProtocol:"fixed-policy-hybrid/1",
 files:names.map(name=>({path:"compact/solver/study/"+name,sha256:digest}))};
 assert.equal(storageTargetCapability.parse(cap).policyEvaluationProtocol,"fixed-policy-hybrid/1");
 for(const name of names) assert(!storageTargetCapability.safeParse({...cap,files:cap.files.filter(f=>!f.path.endsWith("/"+name))}).success);
 assert(!storageTargetCapability.safeParse({...cap,profiles:["s3-valued-full/1"]}).success);
 assert(!storageTargetCapability.safeParse({...cap,policyEvaluationProtocol:"guessed"}).success);
 assert(storageTargetCapability.safeParse({...cap,policyEvaluationProtocol:undefined,files:cap.files.slice(0,1)}).success);
});


test("recovered CPU receipt only acknowledges the exact strategy, frozen hash and game",async()=>{
 const {assertRecoveredCpuPolicyTarget}=await import("../../runtime/engines/policy-publication.ts");
 const game="b".repeat(64),intent=storageIntentForMode("policy"),receipt={analysisProfile:"fixed-policy-lazy/1",gameId:game,
 frozenSourceSha256:digest,targetIntent:intent};
 assert.doesNotThrow(()=>assertRecoveredCpuPolicyTarget(receipt,game,digest,intent));
 for(const invalid of [{...receipt,targetIntent:storageIntentForMode("compact")},{...receipt,analysisProfile:undefined},
 {...receipt,gameId:digest},{...receipt,frozenSourceSha256:game}])
  assert.throws(()=>assertRecoveredCpuPolicyTarget(invalid,game,digest,intent),/CPU_FROZEN_PUBLICATION_MISMATCH/);
 assert.throws(()=>assertRecoveredCpuPolicyTarget(receipt,game,digest,storageIntentForMode("policy",true)),/CPU_FROZEN_PUBLICATION_MISMATCH/);
});
