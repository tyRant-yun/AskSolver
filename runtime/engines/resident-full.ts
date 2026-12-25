import { gpuResourcesFit, type GpuResource } from "../../contracts/solver/gpu-preflight.ts";
import { isDeepStrictEqual } from "node:util";
import { basename } from "node:path";
import { statfsSync } from "node:fs";
import { z } from "zod";
import {
  studyDigest,
  studyMeta,
  studyNode,
} from "../../contracts/solver/offline-study.ts";
import {
  cap,
  regular,
  archivePublicationIdentity,
  managedLibraryBytes,
  type managedStudies,
} from "../analysis/managed-studies.ts";
import { OfflineReaderDeadline } from "./offline-study-reader.ts";
import { StudyStream } from "./study-stream.ts";
import type { StudyHost } from "./resident-evaluation.ts";
import type { FullRecoveryRecord } from "./resident-recovery.ts";
import { dcfr } from "./resident-adapter.ts";

const count = z.number().int().positive();
const bytes = z.number().int().nonnegative();
const pair = z.tuple([z.number().finite(), z.number().finite()]);
export const physicalQuality = z.object({
  method: z.literal("physical-fp64/1"),
  evBb: pair,
  brBb: pair,
  nashConvBb: z.number().finite(),
  halfPct: z.number().finite().nonnegative(),
});
const quality = physicalQuality;
const targetResult = z.boolean().nullable().optional();
const phase = z.object({
  samples: count,
  owned: count,
  localFloor: count,
  localPeak: count,
  nonlocalPeak: bytes,
});
export const fullBudget = z.object({
  archiveBytes: count,
  reserveBytes: count,
  taskBytes: count,
});
export const fullPlan = {
  fullPlan: fullBudget,
  encoderSha256: studyDigest,
  hostAvailable: z.object({ commit: bytes, ram: bytes }),
};
export const fullFields = {
  ...fullPlan,
  policyExport: z.literal("gpu-direct-full/1"),
  quality,
  qualityTargetMet: targetResult,
  archiveVerified: z.boolean(),
  residency: z.object({ training: phase, export: phase }),
  study: z.object({
    pipeline: z.literal("gpu-direct-full/1"),
    mode: z.literal("full"),
    manifestSha256: studyDigest,
    gameId: studyDigest,
    nodes: count,
    archiveBytes: count,
    encoderSha256: studyDigest,
    quality,
    qualityTargetMet: targetResult,
    workers: count.max(16),
    archiveVerified: z.boolean(),
    gpuMaxDeltaBb: z.number().nonnegative().lt(0.0002),
  }),
};
const direct = z.object({
  ...fullFields,
  inputSha256: studyDigest,
  buildSha256: studyDigest,
  manifestSha256: studyDigest,
  publicNodes: count,
  algorithm: z.literal(dcfr),
  gpu: z.object({
    owned: count,
    rounds: count,
    bb_ev: z.number(),
    sb_ev: z.number(),
    bb_br: z.number(),
    sb_br: z.number(),
  }),
  memory: z.object({
    local_peak: count,
    local_floor: count,
    nonlocal_base: bytes,
    resident_samples: count,
  }),
});
type Direct = z.infer<typeof direct>;
export function verifyDirect(raw: unknown, target: number | undefined) {
  const r = direct.parse(raw);
  const { training, export: output } = r.residency;
  const m = r.memory,
    s = r.study;
  const physical = [...r.quality.evBb, ...r.quality.brBb];
  const delta = Math.max(
    ...[r.gpu.bb_ev, r.gpu.sb_ev, r.gpu.bb_br, r.gpu.sb_br].map((v, i) =>
      Math.abs(v - physical[i]),
    ),
  );
  if (
    training.owned !== r.gpu.owned ||
    output.owned >= training.owned ||
    training.samples + output.samples !== m.resident_samples ||
    Math.min(training.localFloor, output.localFloor) !== m.local_floor ||
    [training, output].some(
      (p) =>
        p.localFloor < p.owned ||
        p.localPeak < p.localFloor ||
        p.localPeak > m.local_peak ||
        p.nonlocalPeak > m.nonlocal_base,
    ) ||
    s.nodes !== r.publicNodes ||
    s.manifestSha256 !== r.manifestSha256 ||
    s.encoderSha256 !== r.encoderSha256 ||
    s.archiveVerified !== r.archiveVerified ||
    !isDeepStrictEqual(s.quality, r.quality) ||
    delta >= 0.0002 ||
    Math.abs(delta - s.gpuMaxDeltaBb) > 1e-12 ||
    (r.qualityTargetMet === undefined
      ? target !== undefined && r.quality.halfPct > target // legacy receipt
      : r.qualityTargetMet !== (target === undefined ? null : r.quality.halfPct <= target) ||
        s.qualityTargetMet !== r.qualityTargetMet)
  )
    throw Error("CUDA_FULL_INVALID");
  return r;
}

const fullMeta = studyMeta.extend({
  storageMode: z.literal("full"),
  scope: z.literal("complete-tree"),
  analysis: z.literal("riverline-policy-evaluation/2"),
  provenance: studyMeta.shape.provenance.extend({
    producer: z.literal("gpu-direct-full/1"),
    buildSha256: studyDigest,
    encoderSha256: studyDigest,
    quality,
    targetHalfPct: z.number().nullable(),
    qualityTargetMet: targetResult,
    trainingLayout: z.object({}).passthrough(),
  }),
});
export type FullLibrary = {
  catalog: ReturnType<typeof managedStudies>;
  host: StudyHost & { compact: true; policyHost?:import("./policy-archive-reader.ts").PolicyHost };
  acquire: (dir: string) => () => void;
  open: (digest: string) => Promise<void>;
};
function archiveResources(library: string, requiredBytes: number): GpuResource[] {
  const disk = statfsSync(library);
  const used = managedLibraryBytes(library);
  return [
    { kind: "disk", requiredBytes, availableBytes: disk.bavail * disk.bsize },
    { kind: "library", requiredBytes, availableBytes: Math.max(0, cap - used) },
  ];
}

export function fullResources(
  budget: z.infer<typeof fullBudget>,
  availableCommit: number,
  library: string,
): GpuResource[] {
  return [
    { kind: "commit", requiredBytes: budget.taskBytes + budget.reserveBytes, availableBytes: availableCommit },
    // Matches the worker admission limit for a single export task.
    { kind: "encoding", requiredBytes: budget.taskBytes, availableBytes: 5632 * 2 ** 20 },
    ...archiveResources(library, budget.archiveBytes),
  ];
}

export function checkCapacity(library: string, estimate: number) {
  if (!gpuResourcesFit(archiveResources(library, estimate)))
    throw Error("CUDA_FULL_DISK");
}

// The candidate already exists here. Do not conflate worker-save and publication-reader deadlines.
export function pendingFullPublicationCode(error:unknown) {
  if(error instanceof OfflineReaderDeadline)return "CUDA_FULL_READER_TIMEOUT";
  if(error instanceof Error && error.message==="CUDA_FULL_INVALID")return "CUDA_FULL_BINDING_REJECTED";
  return "CUDA_FULL_RECOVERY_READY";
}

export async function publishFull(
  lib: FullLibrary,
  archive: string,
  r: Direct,
  layout: unknown,
  pot: number,
  target?: number,
  onRegistered?: () => void,
  independentByteReadback = false,
) {
  const manifestSha256 = r.manifestSha256;
  if (Math.abs(r.quality.halfPct - (5000 * r.quality.nashConvBb) / pot) > 1e-8)
    throw Error("CUDA_FULL_INVALID");
  const reader = new StudyStream(lib.host, {
    archive,
    manifestSha256,
    label: "GPU",
  },600_000);
  const title = "GPU 翻牌研究";
  try {
    const meta = await reader.request(fullMeta, { op: "meta" });
    const p = meta.provenance;
    const root = await reader.request(studyNode, { op: "node", path: [] });
    if (
      regular(archive) !== r.study.archiveBytes ||
      meta.gameId !== r.study.gameId ||
      p.inputSha256 !== r.inputSha256 ||
      p.algorithm !== dcfr ||
      p.nodes !== r.publicNodes ||
      p.manifestSha256 !== undefined ||
      p.rounds !== r.gpu.rounds ||
      p.encoderSha256 !== r.encoderSha256 ||
      p.buildSha256 !== r.buildSha256 ||
      !isDeepStrictEqual(p.quality, r.quality) ||
      !isDeepStrictEqual(p.trainingLayout, layout) ||
      p.targetHalfPct !== (target ?? null) ||
      (r.qualityTargetMet !== undefined && p.qualityTargetMet !== r.qualityTargetMet) ||
      root.gameId !== meta.gameId ||
      root.path.length ||
      root.kind !== "decision" ||
      !root.actions.length ||
      !isDeepStrictEqual(root.board, meta.game.board)
    )
      throw Error("CUDA_FULL_INVALID");
    // The worker's archiveVerified flag is producer evidence, not an
    // independent consumer readback. Full-byte SHA scan does no EV/BR replay.
    const independentlyVerified=independentByteReadback||r.archiveVerified;
    if(independentlyVerified) await reader.request(z.object({verified:z.literal(true)}),{op:"verify"});
    const fileIdentity=archivePublicationIdentity(archive);
    await reader.close();
    lib.catalog.publishGpu(
      basename(archive, ".rls"),
      {
        ...r.study,
        archiveVerified:independentlyVerified,
        storageVerification:{byteScope:independentlyVerified?"full-readback":"writer-index",rootReadback:true,indexedOnAccess:true,numericAudit:"not-independent"},
        valueCoverage:"precomputed-front/lossless-river-replay",
        board: root.board,
        source: "GPU",
        pot,
        inputSha256: p.inputSha256,
        buildSha256: p.buildSha256,
        rounds: p.rounds,
        trainingLayout: layout,
        scoreSource: "physical",
        halfCbb: (p.quality.halfPct * pot) / 100,
        targetCbb: target === undefined ? undefined : (target * pot) / 100,
        targetMet: target === undefined ? undefined : r.quality.halfPct <= target,
        stop: target !== undefined && r.quality.halfPct <= target ? "target" : "rounds",
      },
      title,fileIdentity,
    );
  } finally {
    await reader.close();
  }
  try {
    onRegistered?.();
    await lib.open(manifestSha256);
  } catch {
    throw Object.assign(Error("CUDA_FULL_SAVED"),{study:manifestSha256});
  }
  return {
    study: manifestSha256,
    rounds: r.gpu.rounds,
    halfPct: r.quality.halfPct,
    nodes: r.publicNodes,
    peak: r.memory.local_peak,
    archiveBytes: r.study.archiveBytes,
  };
}

// A recovered worker receipt does not contain a successful Direct result. Read
// authoritative provenance and root from the retained bytes before registration;
// do not invent the absent training/encoder statistics.
export async function publishRecoveredFull(lib:FullLibrary,archive:string,r:FullRecoveryRecord,alreadyRegistered=false){
  const c=r.context,q=r.quality;
  if((r.kind!=="verified-full"&&r.kind!=="completed-full")||!r.contextVerified||!q||
    Math.abs(q.halfPct-(5000*q.nashConvBb)/c.pot)>1e-8 ||
    r.qualityTargetMet !== (c.target===null?null:q.halfPct<=c.target))
    throw Error("CUDA_RECOVERY_INVALID");
  lib.catalog.ensureWritable();
  const reader=new StudyStream(lib.host,{archive,manifestSha256:r.manifestSha256,label:"GPU"},600_000);
  try{
    const meta=await reader.request(fullMeta,{op:"meta"}),p=meta.provenance;
    const root=await reader.request(studyNode,{op:"node",path:[]});
    if(regular(archive)!==r.archiveBytes||p.inputSha256!==c.inputSha256||
       p.buildSha256!==c.buildSha256||p.encoderSha256!==c.encoderSha256||
       p.algorithm!==dcfr||p.nodes!==c.nodes||!p.rounds||p.rounds>c.limit||
       !isDeepStrictEqual(p.trainingLayout,c.trainingLayout)||
       !isDeepStrictEqual(p.quality,q)||p.targetHalfPct!==c.target||
       p.qualityTargetMet!==r.qualityTargetMet||p.manifestSha256!==undefined||
       root.gameId!==meta.gameId||root.path.length||root.kind!=="decision"||!root.actions.length||
       !isDeepStrictEqual(root.board,c.board)||!isDeepStrictEqual(meta.game.board,c.board))
      throw Error("CUDA_RECOVERY_INVALID");
    // A recovered candidate crosses an uncertain trust boundary; size/root
    // alone cannot establish integrity of unread river chunks.
    await reader.request(z.object({verified:z.literal(true)}),{op:"verify"});
    const fileIdentity=archivePublicationIdentity(archive);
    await reader.close();
    if(!alreadyRegistered)lib.catalog.publishGpu(c.id,{
       pipeline:"gpu-direct-full/1",mode:"full",manifestSha256:r.manifestSha256,gameId:meta.gameId,
       nodes:c.nodes,archiveBytes:r.archiveBytes,encoderSha256:c.encoderSha256,quality:q,
       board:root.board,source:"GPU",pot:c.pot,inputSha256:c.inputSha256,buildSha256:c.buildSha256,
       rounds:p.rounds,trainingLayout:p.trainingLayout,scoreSource:"physical",
       halfCbb:q.halfPct*c.pot/100,targetCbb:c.target===null?undefined:c.target*c.pot/100,
       targetMet:r.qualityTargetMet??undefined,stop:r.qualityTargetMet===true?"target":"rounds",
       archiveVerified:true,archiveSemanticVerified:false,recovered:true,
       storageVerification:{byteScope:"full-readback",rootReadback:true,indexedOnAccess:true,numericAudit:"not-independent"},
       valueCoverage:"precomputed-front/lossless-river-replay",
    },"GPU 恢复研究",fileIdentity);
  }finally{await reader.close();}
  return {study:r.manifestSha256};
}
