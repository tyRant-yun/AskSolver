import { z } from "zod";
import { storageTargetIntent, type StorageTargetIntent, type StorageProfile,type PolicyStreet } from "./storage-target";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const nativeFreezeProtocol = "physical-average-native/1" as const;
export const adaptiveCadenceProtocol = "compact-quality-cadence/1" as const;
export const cpuOptionalProofSchema = z.object({
  nativeFreeze: z.literal(nativeFreezeProtocol).optional(),
  adaptiveCadence: z.literal(adaptiveCadenceProtocol).optional(),
  candidateSha256: digest,
  executableSha256: digest,
  evaluatorFile: z.string().regex(/^stream-[a-f0-9]{64}\.dll$/),
  evaluatorSha256: digest,
  frozenPolicySha256: digest.optional(),
}).strict().refine((p) => !!(p.nativeFreeze || p.adaptiveCadence) &&
  (!p.nativeFreeze || !!p.frozenPolicySha256));

export type CpuOptionalFeatures = {
  nativeFreeze?: typeof nativeFreezeProtocol;
  adaptiveCadence?: typeof adaptiveCadenceProtocol;
  storageTargets?: readonly StorageProfile[];
  policyStartStreets?: readonly PolicyStreet[];
};

export const cpuQualityCadence = z.object({
  profile: z.literal("adaptive-v1"), maxGap: z.number().int().min(1).max(1000),
}).strict();

export type CpuJobOptions = {
  nativeExport?: boolean;
  targetIntent?: StorageTargetIntent;
  qualityCadence?: z.infer<typeof cpuQualityCadence>;
};

export const cpuOptionalSettings = {
  nativeExport: z.boolean().default(false),
  targetIntent:storageTargetIntent.optional(),
  qualityCadence: cpuQualityCadence.optional(),
};

export function verifyCpuOptionalProof(
  dist: { cpuOptions?: unknown; files: { path: string; sha256: string }[] },
  nativeSource: string,
  studySource: string,
  probe: (flag: string) => string,
): CpuOptionalFeatures {
  if (dist.cpuOptions === undefined) return {};
  const p = cpuOptionalProofSchema.parse(dist.cpuOptions);
  if (nativeSource !== studySource) throw Error("CPU_OPTIONAL_SOURCE_MISMATCH");
  const binding = (path: string, sha256: string) => {
    const rows = dist.files.filter((f) => f.path === path);
    if (rows.length !== 1 || rows[0].sha256 !== sha256)
      throw Error("CPU_OPTIONAL_SOURCE_MISMATCH");
  };
  binding("compact-cpu.exe", p.executableSha256);
  binding("solver/study/candidate.py", p.candidateSha256);
  binding("solver/target/study/" + p.evaluatorFile, p.evaluatorSha256);
  if (p.nativeFreeze) {
    binding("solver/study/frozen_policy.py", p.frozenPolicySha256!);
    if (probe("--describe-packed-v1") !==
      "compact-study-packed/1 source=" + nativeSource +
      " average=physical-average-native/1 rounds=1000 bits=8,16,32 streets=3,4,5")
      throw Error("CPU_NATIVE_EXPORT_UNAVAILABLE");
  }
  if (p.adaptiveCadence && probe("--describe-cadence") !==
    "compact-quality-cadence/1 profiles=no-target,fixed-target,adaptive-v1 adaptive-max-gap=1000")
    throw Error("CPU_ADAPTIVE_CADENCE_UNAVAILABLE");
  return { ...(p.nativeFreeze ? {nativeFreeze:p.nativeFreeze} : {}),
    ...(p.adaptiveCadence ? {adaptiveCadence:p.adaptiveCadence} : {}) };
}

export function assertCpuJobOptions(
  features: CpuOptionalFeatures,
  request: CpuJobOptions & { target:number; rounds:number },
) {
  if(request.targetIntent&&!features.storageTargets?.includes(request.targetIntent.profile))throw Error("CPU_STORAGE_TARGET_UNAVAILABLE");
  if (request.nativeExport && !features.nativeFreeze)
    throw Error("CPU_NATIVE_EXPORT_UNAVAILABLE");
  if (request.qualityCadence) {
    if (!features.adaptiveCadence) throw Error("CPU_ADAPTIVE_CADENCE_UNAVAILABLE");
    if (request.target <= 0 || request.qualityCadence.maxGap < Math.min(10,request.rounds))
      throw Error("CPU_ADAPTIVE_CADENCE_INVALID");
  }
}

const packedDescriptor = z.object({
  format:z.literal(nativeFreezeProtocol), dtype:z.enum(["u8","u16le","f32le"]),
  bits:z.union([z.literal(8),z.literal(16),z.literal(32)]),
  slots:z.number().int().positive(), bytes:z.number().int().positive(),
  order:z.literal("physical-average/2"), forcedCode:z.literal(1),
  normalization:z.literal("positive-sum-uniform-zero/1"),
}).strict().refine(p=>p.bytes===p.bits/8*p.slots &&
  p.dtype===({8:"u8",16:"u16le",32:"f32le"}[p.bits]));

const cadenceReceipt = z.object({
  profile:z.literal("adaptive-v1"), interval:z.number().int().positive(),
  maxGap:z.number().int().min(1).max(1000),targetCbb:z.number().positive(),timeMs:z.number().int().positive(),
  checks:z.number().int().positive(),finalCheckedRound:z.number().int().positive(),finalReused:z.boolean(),
  checkedRounds:z.array(z.number().int().positive()).min(1).max(1000),
  checkTriggers:z.array(z.enum(["initial","scheduled","budget","final","final-audit"])).min(1).max(1000),
}).strict().refine(c=>c.interval<=c.maxGap && c.checkedRounds[0]===1 &&
  c.checkedRounds.at(-1)===c.finalCheckedRound && c.checkedRounds.length===c.checks &&
  c.checkTriggers.length===c.checks && c.checkedRounds.slice(1).every((b,i)=>b>c.checkedRounds[i] && b-c.checkedRounds[i]<=c.maxGap) &&
  (c.checkTriggers.at(-1)==="final-audit") === !c.finalReused);

const nativeFreezeRead = z.object({
  nativeSpoolBytes:z.number().int().positive(),logicalSpoolBytes:z.number().int().positive(),
  captureSeconds:z.number().nonnegative(),decodeSeconds:z.number().nonnegative(),
  peakPackedBytes:z.number().int().nonnegative(),peakDecodedBytes:z.number().int().nonnegative(),
  maxReadSlots:z.number().int().nonnegative(),readPackedBytes:z.number().int().nonnegative(),
  freezeSeconds:z.number().nonnegative(),
}).strict();

export function assertCpuOptionalReceipt(
  request: CpuJobOptions & { bits:number; target:number; rounds:number; ms:number },
  raw: unknown,
) {
  const r=z.object({
    policySourceEncoding:z.literal(nativeFreezeProtocol).optional(),
    nativePolicySha256:digest.optional(),nativePolicyDescriptorSha256:digest.optional(),
    policySha256:digest.optional(),nativePolicy:packedDescriptor.optional(),
    nativeFreezeRead:nativeFreezeRead.optional(),
    qualityCadence:cadenceReceipt.optional(),rounds:z.number().int().positive(),
  }).passthrough().parse(raw);
  if (request.nativeExport) {
    if (!r.policySourceEncoding || !r.nativePolicySha256 || !r.nativePolicyDescriptorSha256 ||
      !r.policySha256 || !r.nativePolicy || r.nativePolicy.bits!==request.bits || !r.nativeFreezeRead ||
      r.nativeFreezeRead.nativeSpoolBytes!==r.nativePolicy.bytes ||
      r.nativeFreezeRead.logicalSpoolBytes!==r.nativePolicy.slots*4)
      throw Error("CPU_OPTIONAL_RECEIPT_MISMATCH");
  } else if (r.policySourceEncoding || r.nativePolicy || r.nativeFreezeRead || r.nativePolicySha256 || r.nativePolicyDescriptorSha256)
    throw Error("CPU_OPTIONAL_RECEIPT_MISMATCH");
  if (request.qualityCadence) {
    const q=r.qualityCadence;
    if (!q || q.maxGap!==request.qualityCadence.maxGap || q.interval!==Math.min(10,request.rounds) ||
      q.targetCbb!==request.target || q.timeMs!==request.ms || q.finalCheckedRound!==r.rounds)
      throw Error("CPU_OPTIONAL_RECEIPT_MISMATCH");
  } else if (r.qualityCadence) throw Error("CPU_OPTIONAL_RECEIPT_MISMATCH");
}
