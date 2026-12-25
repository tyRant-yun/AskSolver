import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { frozenPolicySource, storageTargetIntent } from "../../contracts/solver/storage-target.ts";
import { studyDigest as digest } from "../../contracts/solver/offline-study.ts";
const positive=z.number().int().positive().safe();
const size=z.number().int().nonnegative().safe();
const profile=z.literal("policy-lossless-1");
export const nativeMode=z.enum(["full","standard","compact"]);
export const nativePlan=z.object({requestedMode:nativeMode,requestedProfile:profile.optional(),encoderSha256:digest,
  hostAvailable:z.object({commit:size,ram:size}),
  studyPlan:z.object({mode:nativeMode,profile:profile.optional(),archiveEstimateBytes:positive,nativeStagingUpperBytes:positive,
    estimatedTemporaryPeakBytes:positive,physicalPolicyBytes:positive,reopenHostEstimateBytes:positive,encoderWorkers:positive})});
const common=z.object({requestedMode:nativeMode,actualMode:nativeMode,mode:nativeMode,
  manifestSha256:digest,gameId:digest,nodes:positive,archiveBytes:positive,
  targetIntent:storageTargetIntent,targetWitness:z.unknown(),frozenSource:frozenPolicySource,
  frozenSourceSha256:digest,physicalPolicySha256:digest,logicalPolicyBytesConsumed:positive,
  archiveSampledReadback:z.literal(true),archiveByteVerified:z.boolean(),nativeSourceVerified:z.literal(true),sourceQuality:z.unknown(),
}).passthrough();
const admission=z.strictObject({encoderWorkers:z.union([z.literal(1),z.literal(2)]),serialHostBytes:positive,
  estimatedHostBytes:positive,parallelHostBytes:positive,denseBankBytes:positive,optionalParallelBytes:positive,
  hostRoomBytes:size.nullable(),physicalAvailableBytes:size.nullable(),commitAvailableBytes:size.nullable(),
  reason:z.enum(["profile-or-audit","small-bank","single-cpu","unknown-host-room","memory-headroom"]).nullable(),
}).superRefine((a,ctx)=>{
  if(a.parallelHostBytes!==a.serialHostBytes+a.optionalParallelBytes||a.estimatedHostBytes!==(a.encoderWorkers===2?a.parallelHostBytes:a.serialHostBytes)||
     (a.encoderWorkers===2)!==(a.reason===null)||(a.physicalAvailableBytes===null)!==(a.commitAvailableBytes===null)||
     (a.physicalAvailableBytes!==null&&(a.hostRoomBytes===null||a.hostRoomBytes>Math.min(a.physicalAvailableBytes,a.commitAvailableBytes!)))||
     (a.encoderWorkers===2&&(a.hostRoomBytes===null||a.estimatedHostBytes>a.hostRoomBytes-768*2**20)))
    ctx.addIssue({code:"custom",message:"Invalid GPU encoder admission evidence"});
});
export const nativeReceipt=z.discriminatedUnion("pipeline",[
  common.extend({pipeline:z.literal("gpu-native-frozen-s3/1"),encoderAdmission:admission.optional()}),
  common.extend({pipeline:z.literal("gpu-native-frozen-policy/1"),requestedProfile:profile,actualProfile:profile,
    requestedMode:z.literal("compact"),actualMode:z.literal("compact"),mode:z.literal("compact"),layout:profile,
    metricsState:z.literal("not-materialized"),sourceRetained:z.literal(true),retainedNativeSourcePath:z.string().min(1),retainedLeasePath:z.string().min(1),leaseSha256:digest}),
]);
export type NativeReceipt=z.infer<typeof nativeReceipt>;
export function assertNativeProducer(s:NativeReceipt,intent:z.infer<typeof storageTargetIntent>){
  const policy=intent.profile==="policy-lossless-1";
  if(policy!==(s.pipeline==="gpu-native-frozen-policy/1")||!isDeepStrictEqual(s.targetIntent,intent)||
     (policy&&(s.frozenSource.backend!=="gpu"||s.frozenSource.encoding!=="research-gpu-packed-native/1")))throw Error("CUDA_STORAGE_TARGET_BINDING");
  if(s.pipeline==="gpu-native-frozen-policy/1"){
    // A profile label alone cannot establish that no value planes were built.
    const p=z.object({profile:z.literal("policy-lossless-1"),mode:z.literal("compact"),valueEvaluationBytes:z.literal(0),encoderWorkers:positive}).parse(s.plan);
    const t=z.object({encoder_workers:positive}).parse(s.saveTimings);
    const verification=z.object({sourcePolicyShaComputed:z.literal(true),sourceBankShaAuthenticated:z.literal(true),frozenRawAndLogicalAuthenticated:z.literal(true)}).parse(s.writerVerification);
    if(p.encoderWorkers!==t.encoder_workers||!verification.frozenRawAndLogicalAuthenticated)throw Error("CUDA_STORAGE_TARGET_BINDING");
  }
  if(s.pipeline==="gpu-native-frozen-s3/1"&&s.encoderAdmission){
    const p=z.object({encoderWorkers:positive,reopenHostEstimateBytes:positive}).parse(s.plan),t=z.object({encoder_workers:positive.optional()}).parse(s.saveTimings);
    if(p.encoderWorkers!==s.encoderAdmission.encoderWorkers||(s.mode!=="full"?t.encoder_workers!==p.encoderWorkers:t.encoder_workers!==undefined&&t.encoder_workers!==p.encoderWorkers)||
       p.reopenHostEstimateBytes!==s.encoderAdmission.serialHostBytes||((s.mode==="full"||intent.audit==="independent-full"||intent.qualityAudit)&&p.encoderWorkers!==1))throw Error("CUDA_STORAGE_TARGET_BINDING");
  }return s;
}
