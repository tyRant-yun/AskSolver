import { z } from "zod";
import { studyDigest } from "./offline-study";
const count = z.number().int().positive().safe();
export const storageProfile = z.enum([
  "s3-valued-full/1", "s3-valued-standard/1", "s3-valued-compact/1",
  "policy-lossless-1", "resident-policy/1",
]);
export type StorageProfile = z.infer<typeof storageProfile>;
export const policyStreet=z.enum(["flop","turn","river"]);
export type PolicyStreet=z.infer<typeof policyStreet>;
export const policyStartStreets=z.array(policyStreet).min(1).max(3).refine(x=>new Set(x).size===x.length);
// Existing authenticated CPU capability covered only flop; later streets need explicit proof.
export function policyStartSupported(profiles:readonly StorageProfile[]|undefined,streets:readonly PolicyStreet[]|undefined,street:PolicyStreet){
  return !!profiles?.includes("policy-lossless-1")&&(streets??["flop"]).includes(street);
}
export function requireFreshPolicy(intent:StorageTargetIntent|undefined){
  if(intent?.profile!=="policy-lossless-1"||intent.qualityAudit)throw Error("POLICY_STORAGE_REQUIRED");
  return intent;
}
export const storageTargetIntent = z.strictObject({
  profile: storageProfile,
  audit: z.enum(["writer-and-index","independent-full"]),
  qualityAudit: z.boolean(),
}).refine(v=>!v.qualityAudit||(v.profile!=="policy-lossless-1"&&v.profile!=="resident-policy/1"),"Strategy-only save cannot audit whole-tree quality");
export type StorageTargetIntent = z.infer<typeof storageTargetIntent>;
export const frozenPolicySource = z.strictObject({
  format:z.literal("asksolver-frozen-policy-source/1"),
  backend:z.enum(["cpu","gpu"]),
  encoding:z.enum(["physical-average/2","physical-average-native/1","resident-policy/1","research-gpu-packed-native/1"]),
  inputSha256:studyDigest,topologySha256:studyDigest,gameId:studyDigest,
  sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),buildSha256:studyDigest,
  algorithm:z.string().regex(/^[a-zA-Z0-9./_-]{1,128}$/),rounds:count,publicNodes:count,
  scope:z.enum(["complete-tree","complete-subtree"]),
  qualityBasis:z.enum(["training-source","physical-source","gpu-checkpoint-not-evaluated","not-evaluated"]),
  sourceQualitySha256:studyDigest,artifactSha256:studyDigest,artifactBytes:count,logicalPolicyBytes:count,
  policySha256:studyDigest.nullable(),mappingSha256:studyDigest.nullable(),
  trainingLayoutSha256:studyDigest,precisionSha256:studyDigest,
}).superRefine((s,ctx)=>{
  const cpu=s.encoding==="physical-average/2"||s.encoding==="physical-average-native/1";
  const invalid=(reason:string)=>ctx.addIssue({code:"custom",message:reason});
  if(cpu!==(s.backend==="cpu") || (cpu&&s.qualityBasis==="gpu-checkpoint-not-evaluated")||s.logicalPolicyBytes%4!==0)
    invalid("Frozen source encoding/quality/word extent mismatch");
  if(s.encoding==="physical-average/2"&&(s.artifactSha256!==s.policySha256||s.artifactBytes!==s.logicalPolicyBytes||s.mappingSha256!==null))
    invalid("Physical CPU source binding mismatch");
  if(s.encoding==="physical-average-native/1"&&(!s.policySha256||!s.mappingSha256||s.artifactBytes>s.logicalPolicyBytes))
    invalid("CPU native source binding mismatch");
  if(s.encoding==="research-gpu-packed-native/1"&&!s.mappingSha256)invalid("GPU packed map missing");
  if(s.encoding==="resident-policy/1"&&(s.mappingSha256!==null||s.artifactBytes<s.logicalPolicyBytes))invalid("RLP extent mismatch");
});
export const storageVerification = z.strictObject({
  byteScope:z.enum(["writer-index","full-readback"]),
  numericAudit:z.enum(["not-independent","independent-physical-fp64"]),
  rootReadback:z.literal(true),
  indexedOnAccess:z.literal(true),
});
export type StorageVerification = z.infer<typeof storageVerification>;
export const storageValueCoverage=z.enum([
  "precomputed-front/lossless-river-replay","precomputed-front/residual-river-replay",
  "precomputed-current/lossless-river-replay","strategy-reach-only/fixed-policy-lazy","strategy-reach-only/explicit-fixed-policy",
]);
export const storageTargetWitness=z.strictObject({
  profile:storageProfile,mode:z.enum(["full","standard","compact","rlp"]),
  layout:z.enum(["physical","physical-3","physical-2","current-1","policy-lossless-1","resident-policy/1"]),
  strategyEncoding:z.enum(["raw-average-fp32","river-positive-simplex/1","river-positive-simplex/2"]),
  valueCoverage:storageValueCoverage,
  frozenSourceSha256:studyDigest,physicalPolicySha256:studyDigest,verification:storageVerification,
});
export function storageTargetExpectation(profile:StorageProfile,backend:"cpu"|"gpu",street:"flop"|"turn"|"river"){
  if(backend==="gpu"&&street!=="flop")throw Error("GPU storage requires flop-start");
  if(profile==="policy-lossless-1"){
    return {mode:"compact",layout:profile,strategyEncoding:"raw-average-fp32",valueCoverage:"strategy-reach-only/fixed-policy-lazy"};
  }
  if(profile==="resident-policy/1"){
    if(backend!=="gpu")throw Error("RLP is GPU-only");
    return {mode:"rlp",layout:profile,strategyEncoding:"raw-average-fp32",valueCoverage:"strategy-reach-only/explicit-fixed-policy"};
  }
  const mode=profile==="s3-valued-full/1"?"full":(profile==="s3-valued-standard/1"?"standard":"compact");
  if(street!=="flop")return {mode,layout:"current-1",strategyEncoding:"raw-average-fp32",valueCoverage:"precomputed-current/lossless-river-replay"};
  if(mode==="full")return {mode,layout:"physical",strategyEncoding:"raw-average-fp32",valueCoverage:"precomputed-front/lossless-river-replay"};
  return {mode,layout:mode==="standard"?"physical-3":"physical-2",strategyEncoding:mode==="standard"?"river-positive-simplex/1":"river-positive-simplex/2",
    valueCoverage:"precomputed-front/residual-river-replay"};
}
export function modeForStorageProfile(profile:StorageProfile){
  return storageTargetExpectation(profile,profile==="resident-policy/1"?"gpu":"cpu","flop").mode;
}
export function storageIntentForMode(mode:"full"|"standard"|"compact"|"policy"|"rlp", independentBytes=false, qualityAudit=false):StorageTargetIntent {
  return storageTargetIntent.parse({
    profile: mode === "policy" ? "policy-lossless-1" : mode === "rlp" ? "resident-policy/1" : "s3-valued-"+mode+"/1",
    audit:independentBytes?"independent-full":"writer-and-index",qualityAudit,
  });
}
export function assertStorageVerification(intent:StorageTargetIntent, raw:unknown, releaseGate=false) {
  const proof=storageVerification.parse(raw);
  if((!releaseGate&&intent.audit==="writer-and-index"&&proof.byteScope!=="writer-index") || ((releaseGate||intent.audit==="independent-full") && proof.byteScope!=="full-readback") ||
     (intent.qualityAudit!==(proof.numericAudit==="independent-physical-fp64")))
    throw Error("Requested storage proof not satisfied");
  return proof;
}
export function storageVerificationLabel(raw:unknown,locale:"zh-CN"|"en",coverage?:unknown){
  const parsed=storageVerification.safeParse(raw); if(!parsed.success)return "";
  const p=parsed.data,en=locale==="en";
  const metrics=storageValueCoverage.safeParse(coverage);
  return [
    p.byteScope==="full-readback"?(en?"All archive bytes checked":"存档全字节校验"):(en?"Writer/index checks only":"写入与索引校验"),
    ...(metrics.success?[metrics.data.startsWith("strategy-reach-only")?(en?"EV/EQ deferred":"EV/EQ 按需计算"):(en?"EV/EQ stored":"EV/EQ 已存")]:[]),
    p.numericAudit==="independent-physical-fp64"?(en?"Independent numerical audit":"独立数值复核"):(en?"Not independently numerically audited":"未独立数值复核"),
  ].join(" · ");
}

export const storageTargetCapability=z.strictObject({
 protocol:z.literal("asksolver-storage-target/1"),sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),
 buildSha256:studyDigest,profiles:z.array(storageProfile).min(1).max(5).refine(x=>new Set(x).size===x.length),
 libraryBudget:z.literal("workspace-bytes/1").optional(),
 policyStartStreets:policyStartStreets.optional(),
 policyEvaluationProtocol:z.literal("fixed-policy-hybrid/1").optional(),
 gpuPolicy:z.strictObject({producer:z.literal("gpu-native-frozen-policy/1"),encoderSha256:studyDigest,recovery:z.literal("asksolver-gpu-native-policy-recovery/1")}).optional(),
 files:z.array(z.strictObject({path:z.string().regex(/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+$/).refine(p=>!p.split("/").some(x=>x==="."||x==="..")),sha256:studyDigest})).min(1).max(128),
}).refine(x=>new Set(x.files.map(f=>f.path)).size===x.files.length&&(!x.policyStartStreets||x.profiles.includes("policy-lossless-1"))&&(!x.gpuPolicy||x.profiles.includes("policy-lossless-1"))&&(!x.policyEvaluationProtocol||(!x.gpuPolicy&&x.profiles.includes("policy-lossless-1")&&["policy_view.py","policy_views.py","policy_equity.py","policy_hybrid.py"].every(name=>x.files.some(f=>f.path==="compact/solver/study/"+name)))));
export type StorageTargetCapability=z.infer<typeof storageTargetCapability>;
