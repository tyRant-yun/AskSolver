import { assertSameReplayInput, replaySourceSummary } from "./resident-replay-source.ts";
import type { DesktopComputeJobs } from "../desktop-compute-jobs.ts";
import { ResidentTrainingControl } from "./resident-training-cancel.ts";
import { archiveReducedPolicy, finishReducedSave, recordReducedIntent, requestedReducedMode, reducedMode, type Mode } from "./resident-archive.ts";
import { gpuResourcesFit, type GpuPlan, type GpuResource, type GpuVramMeasurement } from "../../contracts/solver/gpu-preflight.ts";
import { PreflightTrace, missingWorkerModule, preflightReply, remainingPreflightSeconds } from "./resident-preflight-diagnostics.ts";
import { verifySources } from "./resident-evaluation.ts";
import { checkCapacity, fullBudget, fullResources, fullPlan, fullFields, verifyDirect, pendingFullPublicationCode, publishFull, publishRecoveredFull, type FullLibrary } from "./resident-full.ts";
import { open, rm } from "node:fs/promises";
import { residentVolume } from "./resident-volume.ts";
import { archivePublicationIdentity, regular, type PublicationIdentity } from "../analysis/managed-studies.ts";
import { storageTargetIntent, storageTargetCapability, storageTargetExpectation, frozenPolicySource, type StorageTargetIntent } from "../../contracts/solver/storage-target.ts";
import { verifyStorageTargetBinding, assertStorageCapability } from "./storage-target-binding.ts";
import { studyMeta, studyNode } from "../../contracts/solver/offline-study.ts";
import { StudyStream } from "./study-stream.ts";
import { PolicyArchiveReader } from "./policy-archive-reader.ts";
import { authenticateFrozenPolicyPublication } from "./policy-publication.ts";
import { nativeMode,nativePlan,nativeReceipt,assertNativeProducer,type NativeReceipt } from "./resident-native-contract.ts";
import { legacyTarget, nativeStorage, nativeTarget, workerLaunch, type WorkerRequest } from "./resident-worker-contract.ts";
export { nativeTarget } from "./resident-worker-contract.ts";
import {fullRecoverySeconds,directFailure,classifyFullFailure,recordFullRecovery,recordCompletedFull,loadFullRecovery,recoveryArchive,clearFullRecovery,type FullRecoveryRecord,type RecoveryContext} from "./resident-recovery.ts";
import { execFile } from "node:child_process";
import { residentReader } from "./resident-reader.ts";
import {
  watchTraining,
  type ProgressSink,
} from "./resident-progress.ts";
import {
  algorithmName,
  precisionFromReceipt,
  historicalDcfr,
  checkLayout,
  layoutFields,
} from "./resident-adapter.ts";
import {
  readResidentEquity,
  readResidentPosition,
  withResidentEquity,
} from "./resident-position.ts";
import {
  inRecycleBin, manageResident,
  originalRanges,
  savedView,
  checkRanges,
  readSaved,
  saveView,
  comparison,
  basis,
  exportStudy,
} from "./resident-workspace.ts";
import {
  encodeReducedPolicy,
  prepareEvaluation,
  readEvaluation,
  readResidentAttribution,
  ResidentEvCache,
} from "./resident-evaluation.ts";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  stat,
  lstat,
  rename,
  readFile,
  writeFile,
  readdir,
  unlink,
  rmdir,
} from "node:fs/promises";
import { isAbsolute, join, dirname, basename, resolve } from "node:path";
import { isDeepStrictEqual, promisify } from "node:util";
import { z } from "zod";
import {
  riverBinary16Storage,
  riverBinary16MaxRounds,
  mainlineWorkerSource,
  mainlineModules,
  legacyModules,
  dcfrMaxRounds,
} from "../../contracts/solver/resident-worker-pin.ts";
import {
  cfr,
  dcfr,
  target,
  schedule,
  verifyTraining,
} from "./resident-schedule.ts";
import { cappedGame, legacyGame, freezeMenus, restoreMenus, residentCaps } from "../../contracts/solver/resident-menus.ts";
import { generalPostflopInputSchema } from "../../contracts/solver/general-postflop.ts";

// Separate opt-in profile. Never route this to the legacy DCFR or CPU entry point.
const protocol = "riverline-cuda-worker/1";
const positive = z.number().int().positive();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const MiB = 1024 ** 2;
const request = z
  .object({
    profile: z.enum(["resident-flop-cfr-plus/1", "resident-flop-dcfr/1"]),
    targetHalfPct: target.optional(),
    minBetCbb: positive.max(1_000_000),
    preflightSeconds: positive.max(600).optional(),
    vramCapBytes: positive.max(10240 * MiB),
    averageStorage: z.literal(riverBinary16Storage).optional(),
    input: generalPostflopInputSchema,
  })
  .strict();
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");

export function freezeResidentFlop(raw: unknown) {
  const {
    input,
    minBetCbb,
    vramCapBytes,
    averageStorage,
    profile,
    targetHalfPct,
    preflightSeconds,
  } = request.parse(raw);
  const algorithm = profile === "resident-flop-dcfr/1" ? dcfr : cfr;
  if (averageStorage && (algorithm === dcfr || targetHalfPct !== undefined))
    throw Error("CUDA_AVERAGE_STORAGE_UNAVAILABLE");
  const { board, pot, stack, ranges, streetMenus, limits } = input;
  if (
    board.length !== 3 ||
    limits.maxIterations > (algorithm === dcfr ? dcfrMaxRounds : 512) ||
    limits.targetExploitability !== 0
  )
    throw Error("CUDA_REQUIRES_FLOP_FIXED_ROUNDS");
  if (averageStorage && limits.maxIterations > riverBinary16MaxRounds)
    throw Error("CUDA_BINARY_SIXTEEN_ROUND_LIMIT");
  const { format, ...menus } = freezeMenus(streetMenus);
  const wire = JSON.stringify({
    format,
    board,
    pot,
    stack,
    minBet: minBetCbb,
    ranges,
    ...menus,
  });
  if (Buffer.byteLength(wire) > 512 * 1024) throw Error("CUDA_INPUT_TOO_LARGE");
  return {
    wire, pot, multiRaise: format === cappedGame,
    inputSha256: hash(wire),
    vramCapBytes,
    averageStorage,
    rounds: limits.maxIterations,
    algorithm,
    targetHalfPct,
    timeout: limits.maxSeconds,
    preflightTimeout: preflightSeconds ?? limits.maxSeconds,
  };
}

const preflight = z.object({
  ...layoutFields,
  inputSha256: digest,
  limitBytes: positive,
  estimatedGpuBufferBytes: positive,
  runtimeMarginBytes: z.literal(384 * MiB),
  reserveBytes: z.literal(512 * MiB),
  publicNodes: positive,
  fp32TableBytes: positive.optional(),
  averageStorage: z.literal(riverBinary16Storage).optional(),
  residentTableBytes: positive.optional(),
  residentAverageBytes: positive.optional(),
  archiveAverageEncoding: z.literal("little-endian-fp32").optional(),
  maxAverageRounds: z.literal(riverBinary16MaxRounds).optional(),
  device: z.object({
    uuid: z.string().min(1),
    name: z.unknown().optional(),
    cudaFreeBytes: z.number().int().nonnegative(),
    nvmlFreeBytes: z.number().int().nonnegative(),
  }),
});
type Frozen = ReturnType<typeof freezeResidentFlop>;
type Storage = Pick<
  z.infer<typeof preflight>,
  | "averageStorage"
  | "fp32TableBytes"
  | "residentTableBytes"
  | "residentAverageBytes"
  | "archiveAverageEncoding"
  | "maxAverageRounds"
>;
function checkStorage(
  data: Storage,
  expected?: Frozen["averageStorage"],
  stateBytes?: number,
) {
  if (data.averageStorage !== expected)
    throw Error("CUDA_AVERAGE_STORAGE_MISMATCH");
  if (!expected) {
    if (
      data.residentTableBytes !== undefined ||
      data.residentAverageBytes !== undefined ||
      data.archiveAverageEncoding !== undefined ||
      data.maxAverageRounds !== undefined
    )
      throw Error("CUDA_AVERAGE_STORAGE_MISMATCH");
    return;
  }
  const fp32 = data.fp32TableBytes,
    physical = data.residentTableBytes,
    average = data.residentAverageBytes;
  if (
    fp32 === undefined ||
    physical === undefined ||
    average === undefined ||
    physical > fp32 ||
    average !== physical - fp32 / 2 ||
    fp32 % 8 !== 0 ||
    physical % 4 !== 0 ||
    average % 4 !== 0 ||
    data.archiveAverageEncoding !== "little-endian-fp32" ||
    data.maxAverageRounds !== riverBinary16MaxRounds ||
    (stateBytes !== undefined && physical !== stateBytes)
  )
    throw Error("CUDA_AVERAGE_STORAGE_MISMATCH");
}
function validateMeasuredAdmission(raw: unknown, plan: Frozen, full: boolean, native: boolean, rejected: boolean) {
  const data = rejected
    ? preflight.extend({ ok: z.literal(false), code: z.literal("gpu-out-of-memory"), availableBytes: z.number().int() }).parse(raw)
    : preflight.extend({ admission: z.literal("estimated"), availableBytes: positive }).parse(raw);
  if ((data.policyExport === "gpu-direct-full/1") !== full || (["gpu-native-frozen-s3/1","gpu-native-frozen-policy/1"].includes(data.policyExport??"")) !== native)
    throw Error("CUDA_LAYOUT_MISMATCH");
  checkStorage(data, plan.averageStorage);
  checkLayout(plan.algorithm, data);
  const available = Math.min(plan.vramCapBytes,
    Math.min(data.device.cudaFreeBytes, data.device.nvmlFreeBytes) - data.reserveBytes);
  const required = data.estimatedGpuBufferBytes + data.runtimeMarginBytes;
  if (data.inputSha256 !== plan.inputSha256 || data.limitBytes !== plan.vramCapBytes ||
      data.availableBytes !== available || !Number.isSafeInteger(required) ||
      (required > available) !== rejected)
    throw Error("CUDA_PREFLIGHT_REJECTED");
  return data;
}

export function residentAdmission(raw: unknown, plan: Frozen, full=false, native=false) {
  return validateMeasuredAdmission(raw, plan, full, native, false);
}

// The pinned worker compares CUDA and NVML IDs before returning these
// samples. Optional display metadata must never affect admission or expose IDs.
function sampledModel({ uuid, name }: { uuid: string; name?: unknown }) {
  if (!/^GPU-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uuid) ||
      typeof name !== "string" || name.length > 64 ||
      !/^[A-Za-z0-9][A-Za-z0-9 .()+-]*$/.test(name) ||
      /(?:GPU-|[a-f0-9]{8}-[a-f0-9]{4}-|[a-f0-9]{16})/i.test(name))
    return;
  return name.trim();
}

// A negative admission can provide evidence; it is never permission to solve.
export function measuredResidentPreflight(raw: unknown, plan: Frozen, full=false, native=false) {
  const envelope = z.object({protocol:z.literal(protocol),ok:z.boolean()}).parse(raw);
  const data = validateMeasuredAdmission(raw, plan, full, native, !envelope.ok);
  if (!data.fp32TableBytes) throw Error("CUDA_PREFLIGHT_REJECTED");
  const deviceName = sampledModel(data.device);
  const vram: GpuVramMeasurement = {
    ...(deviceName ? { deviceName } : {}),
    userCapBytes: data.limitBytes,
    cudaFreeBytes: data.device.cudaFreeBytes,
    nvmlFreeBytes: data.device.nvmlFreeBytes,
    reserveBytes: data.reserveBytes,
    estimatedGpuBufferBytes: data.estimatedGpuBufferBytes,
    runtimeMarginBytes: data.runtimeMarginBytes,
    requiredBytes: data.estimatedGpuBufferBytes + data.runtimeMarginBytes,
    effectiveAvailableBytes: Math.max(0, data.availableBytes),
  };
  const resource: GpuResource = { kind: "vram", requiredBytes: vram.requiredBytes, availableBytes: vram.effectiveAvailableBytes };
  return { data, supported: envelope.ok, vram, resource };
}

const receiptSchema = preflight.extend({
  policyExport: z.literal("physical-pipeline/1").optional(),
  manifestSha256: digest,
  buildSha256: digest,
  algorithm: z.enum([cfr, dcfr, historicalDcfr]),
  schedule: schedule.optional(),
  contextVerified: z.literal(true),
  quality: z.literal("not-evaluated"),
  stopReason: z.enum(["iteration-limit", "gpu-checkpoint-target"]),
  policyValidated: z.literal(true),
  archiveVerified: z.boolean().optional(),
  gpu: z.object({
    nodes: positive,
    rounds: positive,
    owned: positive,
    state_bytes: positive,
    bb_ev: z.number(),
    sb_ev: z.number(),
    half_pct: z.number(),
  }),
  memory: z.object({
    resident_samples: positive,
    local_peak: positive,
    local_floor: positive,
    nonlocal_peak: z.number().int().nonnegative(),
    nonlocal_base: z.number().int().nonnegative(),
  }),
});

export const installSchema = z
  .object({
    python: z.string(),
    worker: z.string(),
    buildSha256: digest,
    riverBinary16: z.literal(true).optional(),
    sourceCommit: z.literal(mainlineWorkerSource).optional(),
    evaluationRoot: z.string().refine(isAbsolute).optional(),
    storageTargets:storageTargetCapability.optional(),
  })
  .strict()
  .refine((v) => !(v.sourceCommit && v.riverBinary16));
type Installation = z.infer<typeof installSchema>;
const run = promisify(execFile);

// Match worker.py::build_hash prior to executing any code from this bundle.
// The interpreter and read-only install root are trusted launcher inputs, not browser parameters.
async function verifyInstall(install: Installation,native=false) {
  const root = dirname(install.worker);
  if (
    process.platform !== "win32" ||
    !isAbsolute(install.python) ||
    !isAbsolute(install.worker) ||
    basename(install.worker) !== "worker.py"
  )
    throw Error("CUDA_INSTALL_REQUIRED");
  const files = (install.sourceCommit ? mainlineModules : legacyModules)
    .map((stem) => join(root, stem + ".py"));
  if(native){
    if(!install.sourceCommit||!install.storageTargets)throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
    assertStorageCapability(resolve(root,"../../.."),install.storageTargets,install.sourceCommit,["gpu/cuda/worker/packed_native.py","study-runtime/study/gpu_frozen.py","study-runtime/study/frozen_source.py","study-runtime/study/storage_target.py",...(install.storageTargets.gpuPolicy?["study-runtime/study/gpu_policy_frozen.py","study-runtime/study/policy_archive.py","study-runtime/study/policy_view.py","study-runtime/study/policy_views.py","study-runtime/study/policy_equity.py","study-runtime/study/policy_hybrid.py"]:[])]);
    files.push(join(root,"packed_native.py"));
  }
  for (const file of await readdir(join(root, "kernels")))
    if (file.endsWith(".ptx")) files.push(join(root, "kernels", file));
  files.push(join(root, "../../target/resident/resident.dll"));
  const digest = createHash("sha256");
  for (const path of files.sort())
    digest.update(basename(path) + "\0").update(
      createHash("sha256")
        .update(await readFile(path))
        .digest(),
    );
  if (digest.digest("hex") !== (native?install.storageTargets!.buildSha256:install.buildSha256))
    throw Error("CUDA_BUILD_MISMATCH");
}

async function runWorker(
  install: Installation,
  timeout: number,
  request: WorkerRequest,
  progress?: { send: ProgressSink; limit: number; nodes: number },
  trace?: PreflightTrace,
  signal?: AbortSignal,
) {
  const launch = workerLaunch(install, request, timeout, !!progress);
  const { operation, direct, native, studyRoot } = launch;
  trace?.begin(operation, direct, timeout);
  if (studyRoot) {
    // Verify exactly the path placed on sys.path, including Win32 extended paths.
    try {
      await verifySources(studyRoot);
      trace?.studyVerified();
    } catch (cause) {
      throw Error("CUDA_EVAL_UNAVAILABLE", { cause });
    }
  }
  const child = run(
    install.python,
    launch.args,
    {
      windowsHide: true,
      timeout: launch.watchdogSeconds * 1000,
      maxBuffer: 512 * 1024,
      encoding: "utf8",
      signal,
    },
  );
  if (progress && child.child.stderr)
    watchTraining(
      child.child.stderr,
      progress.limit,
      progress.nodes,
      progress.send,
    );
  if(trace) return preflightReply(child,trace);
  const { stdout } = await child.catch((e: unknown) => {
    const raw = e && typeof e === "object" && "stdout" in e ? e.stdout : undefined;
    const stderr = e && typeof e === "object" && "stderr" in e ? e.stderr : undefined;
    let reason = "";
    let missing = missingWorkerModule(stderr);
    let invalidLease = false;
    if (typeof raw === "string") {
      try {
        const err = JSON.parse(raw);
        if (err?.protocol === protocol && err.ok === false) {
          reason = err.code;
          if (direct && operation === "solve" && (native || directFailure.safeParse(err).success))
            return { stdout: raw };
          missing = missingWorkerModule(err.message) ?? missing;
          invalidLease = request.op === "resume" && reason === "rejected" &&
            typeof err.message === "string" &&
            /^(invalid|unexpected|incompatible) native (policy )?recovery lease$/.test(err.message);
          if (direct && typeof err.message === "string") {
            if (err.message.includes("quality target missed"))
              reason = "quality";
            if (err.message.includes("host commit")) reason = "commit";
            if (/disk|byte limit/.test(err.message)) reason = "disk";
          }
          if (operation === "preflight" && reason === "gpu-out-of-memory")
            return { stdout: raw };
        }
      } catch {
        /* untrusted output */
      }
    }
    if (invalidLease) throw Error("CUDA_NATIVE_RECOVERY_INVALID", { cause: e });
    if (missing && reason !== "cancelled" && reason !== "timeout")
      throw Error("CUDA_EVAL_UNAVAILABLE", { cause: e });
    throw Error(
      reason === "quality"
        ? "CUDA_FULL_QUALITY"
        : reason === "commit"
          ? "CUDA_FULL_MEMORY"
          : reason === "disk"
            ? "CUDA_FULL_DISK"
            : reason === "gpu-out-of-memory"
              ? "CUDA_OVER_BUDGET"
              : reason === "cancelled" && operation === "solve"
                ? "CUDA_CANCELLED"
              : reason === "timeout"
                ? "CUDA_TIMEOUT"
                : "CUDA_WORKER_FAILED",
    );
  });
  const reply = JSON.parse(stdout);
  if (
    operation === "preflight" &&
    reply?.protocol === protocol &&
    reply.ok === false &&
    reply.code === "gpu-out-of-memory"
  )
    return reply;
  if (direct && operation === "solve" && reply?.protocol === protocol &&
      ((native && reply.ok === false) || directFailure.safeParse(reply).success)) return reply;
  if (reply?.protocol !== protocol || reply.ok !== true)
    throw Error("CUDA_INVALID_REPLY");
  return reply;
}

const action = z
  .object({ kind: z.literal("action"), index: z.number().int().min(0).max(16) })
  .strict();
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const step = z.union([
  action,
  z.object({ kind: z.literal("deal"), card }).strict(),
]);
const pathSchema = z.array(step).max(24);
const pageSchema = z.object({
  board: z.array(card).min(3).max(5),
  path: pathSchema,
  counts: z.array(positive).length(2),
  absoluteReach: z.number().nonnegative(),
});
const pageResult = z.discriminatedUnion("kind", [
  pageSchema.extend({
    kind: z.literal("decision"),
    actor: z.union([z.literal(0), z.literal(1)]),
    actions: z
      .array(
        z.object({
          kind: z.enum(["check", "bet-to", "raise-to", "fold", "call"]),
          toCbb: positive.optional(),
          jam: z.boolean().optional(),
        }),
      )
      .min(1),
    rows: z
      .array(
        z.object({
          combo: z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/),
          reach: z.number().nonnegative(),
          compatibleMass: z.number().nonnegative(),
          strategy: z.array(z.number().min(0).max(1)).nullable(),
        }),
      )
      .max(100),
  }),
  pageSchema.extend({ kind: z.literal("chance"), deals: z.array(card) }),
  pageSchema.extend({
    kind: z.literal("terminal"),
    reason: z.enum(["fold", "showdown"]),
  }),
]);
type Receipt = z.infer<typeof receiptSchema>;
export type ResidentPage = z.infer<typeof pageResult>;
type Step = z.infer<typeof step>;

async function query(
  install: Installation,
  archive: string,
  r: Receipt,
  path: Step[],
  start = 0,
) {
  const q = await runWorker(install, 60, {
    op: "query", archive, path, manifest: r.manifestSha256, start,
  });
  const page = pageResult.parse(q.page);
  if (
    q.manifestSha256 !== r.manifestSha256 ||
    JSON.stringify(page.path) !== JSON.stringify(path)
  )
    throw Error("CUDA_QUERY_BINDING_FAILED");
  if (
    page.kind === "decision" &&
    page.rows.some(
      (row) =>
        row.strategy &&
        (row.strategy.length !== page.actions.length ||
          Math.abs(row.strategy.reduce((a, b) => a + b, 0) - 1) > 1e-6),
    )
  )
    throw Error("CUDA_INVALID_STRATEGY");
  return page;
}

export async function solveResidentFlop(
  install: Installation,
  raw: unknown,
  directory: string,
  send?: ProgressSink,
  openSession?: (archive: string, manifest: string) => Promise<unknown>,
  original?: z.infer<typeof originalRanges>,
  reduced?: Mode,
) {
  const result = await solveJob(install, raw, directory, send, openSession, undefined, original, undefined, reduced);
  if ("study" in result) throw Error("CUDA_INVALID_REPLY");
  return result;
}

async function solveJob(
  install: Installation,
  raw: unknown,
  directory: string,
  send?: ProgressSink,
  openSession?: (archive: string, manifest: string) => Promise<unknown>,
  full?: FullLibrary,
  original?: z.infer<typeof originalRanges>,
  recoveryDir?: string,
  reduced?: Mode,
  independentByteReadback=false,
) {
  const plan = freezeResidentFlop(raw);
  const trace=new PreflightTrace(dirname(recoveryDir??directory),{
    operation:"solve-admission",inputSha256:plan.inputSha256,buildSha256:install.buildSha256,
    sourceCommit:install.sourceCommit,full:!!full,timeoutSeconds:plan.preflightTimeout,solveTimeoutSeconds:plan.timeout,capBytes:plan.vramCapBytes,rounds:plan.rounds,
  });
  send?.({ stage: "preflight", rounds: 0, limit: plan.rounds });
  if (
    (plan.multiRaise || plan.algorithm === dcfr || plan.targetHalfPct !== undefined) &&
    !install.sourceCommit
  )
    throw Error("CUDA_SCHEDULE_UNAVAILABLE");
  if (plan.averageStorage && !install.riverBinary16)
    throw Error("CUDA_AVERAGE_STORAGE_UNAVAILABLE");
  if (!isAbsolute(directory)) throw Error("CUDA_INSTALL_REQUIRED");
  try {await verifyInstall(install);
    await mkdir(directory, { recursive: false });
  } catch(error) {trace.fail(error);throw error;}
  const input = join(directory, "frozen.json"),
    archive = full
      ? join(full.catalog.library, basename(directory) + ".rls")
      : join(directory, "policy.rlp");
  const target = legacyTarget(plan, !!full);
  let libraryBytes: number | undefined;
  const cancel = join(directory, "cancel");
  await writeFile(input, plan.wire, { flag: "wx" });
  let check;
  try {
    const admission = await runWorker(install, plan.preflightTimeout,
      { op: "preflight", input, target, cancel }, undefined, trace);
    if (!admission.ok) throw Error("CUDA_OVER_BUDGET");
    check = residentAdmission(admission, plan, !!full);
    if (full) {
      const estimate = z.object(fullPlan).parse(admission);
      libraryBytes=checkCapacity(full.catalog.library, estimate.fullPlan.archiveBytes, install);
      check = { ...check, ...estimate };
    }
    trace.finish(true,{nodes:check.publicNodes});
  } catch (error) {
    trace.fail(error);
    await unlink(input);
    await rmdir(directory);
    throw error instanceof z.ZodError ? Error("CUDA_PREFLIGHT_REJECTED") : error;
  }
  if (reduced) await recordReducedIntent(directory, plan.inputSha256, reduced);
  const stats = { nodes: check.publicNodes, limit: plan.rounds };
  send?.({ ...stats, stage: "prepare", rounds: 0 });
  const solved = await runWorker(
    install,
    plan.timeout,
    { op: "solve", input, archive, cancel, plan, target, libraryBytes },
    send && install.sourceCommit ? { send, ...stats } : undefined,
  );
  let binding:RecoveryContext|undefined;
  if(full && recoveryDir){
    const game=JSON.parse(plan.wire);
    binding={id:basename(directory),inputSha256:plan.inputSha256,buildSha256:install.buildSha256,
      nodes:check.publicNodes,limit:plan.rounds,cap:plan.vramCapBytes,target:plan.targetHalfPct??null,
      pot:plan.pot,stack:game.stack,board:game.board,counts:game.ranges.map((r:Record<string,number>)=>Object.values(r).filter(w=>w>0).length),
      encoderSha256:z.object(fullPlan).parse(check).encoderSha256,trainingLayout:check.trainingLayout!};
    if(solved.ok===false){
      const fail=directFailure.parse(solved);
      console.warn("GPU worker failed",fail.phase,fail.code,fail.message);
      if(fail.recovery){
        const recorded=await recordFullRecovery(recoveryDir,full.catalog.library,binding,await readFile(input),solved);
        if(original)await writeFile(join(recoveryDir,"ranges.json"),JSON.stringify(original),{flag:"wx"});
        throw Error(recorded.kind==="quarantined-full"?"CUDA_FULL_QUARANTINED":
          recorded.kind==="frozen-policy"?"CUDA_FULL_POLICY_RETAINED":"CUDA_FULL_RECOVERY_READY");
      }
      throw Error(classifyFullFailure(fail));
    }
  }
  const r = full
      ? receiptSchema.extend(fullFields).parse(solved)
      : receiptSchema.parse(solved),
    m = r.memory;
  checkStorage(r, plan.averageStorage, r.gpu.state_bytes);
  checkLayout(plan.algorithm, r, r.gpu.state_bytes);
  verifyTraining(r, plan);
  const available = Math.min(
    plan.vramCapBytes,
    Math.min(r.device.cudaFreeBytes, r.device.nvmlFreeBytes) - r.reserveBytes,
  );
  if (
    r.buildSha256 !== install.buildSha256 ||
    r.inputSha256 !== plan.inputSha256 ||
    !isDeepStrictEqual(r.trainingLayout, check.trainingLayout) ||
    !isDeepStrictEqual(r.layoutSelection, check.layoutSelection) ||
    r.policyExport !== check.policyExport ||
    (!plan.averageStorage &&
      !r.trainingLayout &&
      r.fp32TableBytes !== r.gpu.state_bytes) ||
    r.limitBytes !== plan.vramCapBytes ||
    r.device.uuid !== check.device.uuid ||
    r.publicNodes !== check.publicNodes ||
    r.publicNodes !== r.gpu.nodes ||
    r.estimatedGpuBufferBytes !== check.estimatedGpuBufferBytes ||
    r.residentTableBytes !== check.residentTableBytes ||
    r.residentAverageBytes !== check.residentAverageBytes ||
    r.fp32TableBytes !== check.fp32TableBytes ||
    r.estimatedGpuBufferBytes + r.runtimeMarginBytes > available ||
    r.gpu.owned > r.estimatedGpuBufferBytes ||
    m.nonlocal_peak > m.nonlocal_base ||
    m.local_peak > plan.vramCapBytes ||
    (!full && m.local_floor < r.gpu.owned) ||
    m.local_floor > m.local_peak
  )
    throw Error("CUDA_RESIDENCY_OR_IDENTITY_FAILED");
  const final = {
    ...stats,
    rounds: r.gpu.rounds,
    reachedTarget: r.stopReason === "gpu-checkpoint-target",
  };
  send?.({ ...final, stage: "verify" });
  if (full) {
    const result = verifyDirect(solved, plan.targetHalfPct);
    const expected = z.object(fullPlan).parse(check);
    if (
      expected.encoderSha256 !== result.encoderSha256 ||
      !isDeepStrictEqual(expected.fullPlan, result.fullPlan) ||
      hash(await readFile(input)) !== plan.inputSha256
    )
      throw Error("CUDA_FULL_INVALID");
    if(!binding||!recoveryDir)throw Error("CUDA_RECOVERY_INVALID");
    await recordCompletedFull(recoveryDir,full.catalog.library,binding,await readFile(input),{
      kind:"completed-full",manifestSha256:result.manifestSha256,archiveBytes:result.study.archiveBytes,
      contextVerified:true,archiveByteVerified:result.archiveVerified,archiveSemanticVerified:false,
      quality:result.quality,qualityTargetMet:result.qualityTargetMet??null,
    });
    try{
      const publication=await publishFull(full,archive,result,r.trainingLayout,plan.pot,plan.targetHalfPct,
        () => send?.({ ...final, stage: "open" }),independentByteReadback);
      await clearFullRecovery(recoveryDir).then(async()=>{await unlink(join(recoveryDir,"frozen.json"));await rmdir(recoveryDir);})
        .catch(error=>console.warn("GPU published; receipt cleanup deferred",error));
      return publication;
    }catch(error){
      if(error instanceof Error&&error.message==="CUDA_FULL_SAVED"){
        await clearFullRecovery(recoveryDir).catch(e=>console.warn("GPU published; receipt cleanup deferred",e));
        throw error;
      }
      console.warn("GPU Full publication pending",error);
      throw Error(pendingFullPublicationCode(error));
    }
  }
  const policy = receiptSchema.parse(r);
  await retainResidentCandidate(directory, policy);
  try {
    if (original)
      await writeFile(join(directory, "ranges.json"), JSON.stringify(original), { flag: "wx" });
    await finishResidentPublication(directory, policy.manifestSha256,
      (archive, manifest) => openSession
        ? openSession(archive, manifest)
        : runWorker(install, plan.timeout, { op: "open", archive, manifest }));
  } catch(error) {
    console.warn("GPU policy publication pending", error);
    throw Error("CUDA_RLP_PENDING");
  }
  send?.({ ...final, stage: "open" });
  return {
    receipt: policy,
    query: (path: Step[], start = 0) =>
      query(install, archive, policy, path, start),
  };
}
const replay = z
  .object({
    id: z.string().uuid(),
    manifest: digest,
    vramCapBytes: positive.max(10240 * MiB),
    rounds: positive.max(dcfrMaxRounds),
    profile: request.shape.profile,
    targetHalfPct: target.optional(),
    maxSeconds: positive.max(600).default(180),
    preflightSeconds: request.shape.preflightSeconds,
  })
  .strict();
const command = z.discriminatedUnion("op", [
  z.object({op:z.literal("native-recoveries")}).strict(),
  z.object({op:z.literal("native-recover"),id:z.string().uuid()}).strict(),
  z.object({op:z.literal("cancel-training"),jobId:z.string().uuid()}).strict(),
  z.object({op:z.literal("recover"),id:z.string().uuid(),manifest:digest}).strict(),
  z.object({op:z.literal("manage"), id:z.string().uuid(),manifest:digest,action:z.enum(["rename","trash","restore"]),name:z.string().trim().min(1).max(96).optional()}).strict(),
  z
    .object({
      op: z.literal("save"),
      id: z.string().uuid(),
      manifest: digest,
      view: savedView,
    })
    .strict(),
  z
    .object({
      op: z.literal("export"),
      id: z.string().uuid(),
      manifest: digest,
    })
    .strict(),
  z
    .object({ op: z.literal("flops"), id: z.string().uuid(), manifest: digest })
    .strict(),
  z
    .object({
      op: z.literal("attribute"),
      id: z.string().uuid(),
      manifest: digest,
      path: pathSchema,
      player: z.union([z.literal(0), z.literal(1)]),
      limit: positive.max(65536),
      actionIndex: z.number().int().min(0).max(255).optional(),
      riverCards: z.array(card).min(1).max(48).optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal("archive"),
      storageMode: reducedMode.optional(),
      id: z.string().uuid(),
      manifest: digest,
    })
    .strict(),
  z.object({ op: z.literal("evaluate"), id: z.string().uuid(), manifest: digest }).strict(),
  z.object({ op: z.literal("catalog") }).strict(),
  z
    .object({
      op: z.literal("study"),
      id: z.string().uuid(),
      manifest: digest,
      path: pathSchema,
      includeEv: z.boolean().optional(),
    })
    .strict(),
  z
    .object({ op: z.literal("plan"), targetIntent:storageTargetIntent.optional(), directFull:z.boolean().optional(), independentByteReadback:z.boolean().optional(), reducedArchive:reducedMode.optional(), request: z.union([request, replay]) })
    .strict(),
  z
    .object({
      op: z.literal("solve"), targetIntent:storageTargetIntent.optional(), directFull:z.boolean().optional(), independentByteReadback:z.boolean().optional(), reducedArchive:reducedMode.optional(),
      request: z.union([request, replay]),
      originalRanges: originalRanges.optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal("query"),
      id: z.string().uuid(),
      manifest: digest,
      path: pathSchema,
      start: z.number().int().min(0).max(1325),
    })
    .strict(),
]);
function view(id: string, r: Receipt, page: z.infer<typeof pageResult>) {
  return { ...summary(id, r), page };
}
function summary(id: string, r: Receipt) {
  return {
    id,
    manifest: r.manifestSha256,
    rounds: r.gpu.rounds,
    algorithm: algorithmName(r.algorithm),
    roundLimit: r.schedule?.limit ?? r.gpu.rounds,
    halfPct: r.gpu.half_pct,
    targetHalfPct: r.schedule?.targetHalfPct ?? null,
    stopReason: r.stopReason,
    nodes: r.publicNodes,
    peak: r.memory.local_peak,
    averageStorage: r.averageStorage ?? "fp32",
    precision: precisionFromReceipt(r.algorithm, r),
    rawStrategyOnly:requiresPortableStudy(r.buildSha256),
  };
}
export type ResidentView = ReturnType<typeof view>;

async function estimate(
  install: Installation,
  raw: unknown,
  folder: string,
  full?: FullLibrary,
  signal?: AbortSignal,
): Promise<GpuPlan> {
  const plan = freezeResidentFlop(raw);
  const trace=new PreflightTrace(folder,{
    operation:"estimate",inputSha256:plan.inputSha256,buildSha256:install.buildSha256,
    sourceCommit:install.sourceCommit,full:!!full,timeoutSeconds:plan.preflightTimeout,solveTimeoutSeconds:plan.timeout,capBytes:plan.vramCapBytes,rounds:plan.rounds,
  });
  if (!install.sourceCommit || plan.averageStorage) {
    const error=Error("CUDA_SCHEDULE_UNAVAILABLE");trace.fail(error);throw error;
  }
  const file = join(folder, randomUUID() + ".json");
  try{
    await verifyInstall(install);
    await mkdir(folder, { recursive: true });
    await writeFile(file, plan.wire, { flag: "wx" });
  }catch(error){trace.fail(error);throw error;}
  try {
    // The host-commit fallback is part of this same finite preflight budget;
    // starting another probe is not permission to reset the deadline.
    const deadline=performance.now()+plan.preflightTimeout*1000;
    const probe = (operation: "preflight" | "plan", direct: boolean) => {
      const seconds=remainingPreflightSeconds(deadline);
      return runWorker(install, seconds,
        { op: operation, input: file, target: legacyTarget(plan, direct) }, undefined, trace, signal);
    };
    let rawReply;
    let rejectedCommit: { budget: z.infer<typeof fullBudget>; available: number } | undefined;
    try {
      rawReply = await probe("preflight", !!full);
    } catch (error) {
      if (!full || !(error instanceof Error) || error.message !== "CUDA_FULL_MEMORY") throw error;
      // The pinned worker checks host commit before opening CUDA and returns
      // no measurements on this branch. Measure the same training layout
      // using RLP admission and recover the Full estimate without training.
      const diagnostic = z.object({
        fullPlan: fullBudget,
        inputSha256: digest,
        publicNodes: positive,
        estimatedGpuBufferBytes: positive,
      }).parse(await probe("plan", true));
      rawReply = await probe("preflight", false);
      if (
        diagnostic.inputSha256 !== plan.inputSha256 ||
        diagnostic.publicNodes !== rawReply.publicNodes ||
        diagnostic.estimatedGpuBufferBytes !== rawReply.estimatedGpuBufferBytes
      ) throw Error("CUDA_PREFLIGHT_REJECTED");
      const { stdout } = await run(install.python, [
        "-I", "-B", "-c",
        "import sys; sys.path.insert(0, sys.argv[1]); from monitor import memory; print(memory()['commit'])",
        dirname(install.worker),
      ], { windowsHide: true, timeout: Math.min(5000,remainingPreflightSeconds(deadline)*1000), encoding: "utf8", signal });
      rejectedCommit = {
        budget: diagnostic.fullPlan,
        available: z.number().int().nonnegative().parse(Number(stdout.trim())),
      };
    }
    const measurement = measuredResidentPreflight(rawReply, plan, !!full && !rejectedCommit);
    const result = measurement.data;
    const measured = full && !rejectedCommit ? z.object(fullPlan).parse(rawReply) : undefined;
    const budget = rejectedCommit?.budget ?? measured?.fullPlan;
    const resources: GpuResource[] = [measurement.resource];
    if (full && budget) resources.push(...fullResources(
      budget,
      rejectedCommit?.available ?? measured!.hostAvailable.commit,
      full.catalog.library, install,
    ));
    const supported=measurement.supported && !rejectedCommit && gpuResourcesFit(resources);
    trace.finish(supported,{nodes:result.publicNodes,resources,vram:measurement.vram,archiveBytes:budget?.archiveBytes??result.fp32TableBytes!/2});
    return {
      supported,
      precision: precisionFromReceipt(plan.algorithm, result),
      layoutSavedMiB: (result.layoutSelection?.netBytesSaved ?? 0) / MiB,
      handSharing: !!result.trainingLayout?.riverHandMapping,
      nodes: result.publicNodes,
      resources,
      vram: measurement.vram,
      archiveBytes: budget?.archiveBytes ?? result.fp32TableBytes! / 2,
      ...(rejectedCommit ? { workerCommitRejected: true } : {}),
    };
  } catch(error) {
    trace.fail(error);
    throw error instanceof z.ZodError ? Error("CUDA_PREFLIGHT_REJECTED") : error;
  } finally {
    await unlink(file);
  }
}

async function metadata(dir: string, file = "receipt.json") {
  const r = receiptSchema.parse(
    JSON.parse(await readFile(join(dir, file), "utf8")),
  );
  const wire = await readFile(join(dir, "frozen.json"));
  if (r.inputSha256 !== hash(wire)) throw Error("CUDA_REOPEN_FAILED");
  const input = z
    .object({
      board: z.array(card).length(3),
      pot: positive,
      stack: positive,
      minBet: positive,
      format: z.enum([legacyGame, cappedGame]),
      raiseCaps: residentCaps.optional(),
      streetMenus: z.record(
        z.string(),
        z.array(z.object({ bet: z.string(), raise: z.string() })).length(2),
      ),
      ranges: z.array(z.record(z.string(), z.number().min(0).max(1))).length(2),
    })
    .parse(JSON.parse(wire.toString()));
  if ((input.format === cappedGame) !== !!input.raiseCaps)
    throw Error("CUDA_REOPEN_FAILED");
  return { r, input, wire };
}
// The worker's receipt and frozen input are durable before the first independent
// reader opens the policy. Pending does not mean that the RLP has been published.
export async function retainResidentCandidate(directory:string,raw:unknown) {
  const policy = receiptSchema.parse(raw);
  if (hash(await readFile(join(directory,"frozen.json"))) !== policy.inputSha256)
    throw Error("CUDA_REOPEN_FAILED");
  const archive = await lstat(join(directory,"policy.rlp"));
  if (!archive.isFile() || archive.size === 0) throw Error("CUDA_REOPEN_FAILED");
  const published = join(directory,"receipt.json"), pending = join(directory,"pending-receipt.json");
  for (const file of [published,pending]) {
    const existing = await lstat(file).catch(e=>{if(e.code==="ENOENT")return undefined;throw e});
    if(existing) throw Error("CUDA_REOPEN_FAILED");
  }
  const temp = join(directory, "."+randomUUID()+".receipt.tmp");
  try {
    await writeFile(temp,JSON.stringify(policy),{flag:"wx",flush:true});
    await rename(temp,pending);
  } finally { await rm(temp,{force:true}); }
}
export async function finishResidentPublication(directory:string,manifest:string,reopen:(archive:string,digest:string)=>Promise<unknown>) {
  const pending = join(directory,"pending-receipt.json"), published = join(directory,"receipt.json");
  const {r} = await metadata(directory,"pending-receipt.json");
  if(r.manifestSha256!==manifest)throw Error("CUDA_REOPEN_FAILED");
  const archive=join(directory,"policy.rlp"), first=await lstat(archive);
  if(!first.isFile() || !first.size)throw Error("CUDA_REOPEN_FAILED");
  const opened=receiptSchema.parse(await reopen(archive,manifest));
  const after=await lstat(archive);
  if(!isDeepStrictEqual(r,opened)||!after.isFile()||
     first.size!==after.size||first.mtimeMs!==after.mtimeMs||
     hash(await readFile(join(directory,"frozen.json")))!==r.inputSha256||
     !isDeepStrictEqual((await metadata(directory,"pending-receipt.json")).r,r))
    throw Error("CUDA_REOPEN_FAILED");
  // The API holds the resident operation lock; a pre-existing published receipt
  // is a conflict, not permission to replace a different published identity.
  if(await lstat(published).catch(e=>{if(e.code==="ENOENT")return undefined;throw e}))
    throw Error("CUDA_REOPEN_FAILED");
  await rename(pending,published);
  return r;
}
// Only the frozen input can be reused across builds. Round trip it through
// the current validator and reject any change to the original game.
async function replayInput(folder: string, params: z.infer<typeof replay>) {
  const directory = join(folder, params.id);
  const { r, input, wire } = await metadata(directory);
  if (r.manifestSha256 !== params.manifest || await inRecycleBin(join(folder,params.id),params.manifest)) throw Error("CUDA_REOPEN_FAILED");
  const archived = receiptSchema.parse(await replaySourceSummary(join(directory, "policy.rlp"), params.manifest, wire));
  if (!isDeepStrictEqual(archived, r)) throw Error("CUDA_REOPEN_FAILED");
  const { minBet, board, pot, stack, ranges } = input;
  const restored = request.parse({
    profile: params.profile,
    targetHalfPct: params.targetHalfPct,
    minBetCbb: minBet,
    vramCapBytes: params.vramCapBytes,
    preflightSeconds: params.preflightSeconds,
    input: {
      caseId: "resident-flop",
      schemaVersion: 8,
      board, pot, stack, ranges,
      streetMenus: restoreMenus(input),
      locks: [],
      limits: {
        maxSeconds: params.maxSeconds,
        maxMemoryBytes: 2147483648,
        maxIterations: params.rounds,
        targetExploitability: 0,
      },
    },
  });
  // Source bytes and manifest stay immutable; a new solve freezes canonical
  // bytes under its own digest and receives a new independent receipt.
  assertSameReplayInput(wire, freezeResidentFlop(restored).wire);
  return restored;
}
// Previously shipped v0.3.3 can authenticate these exact producers. This is
// a release compatibility classification, not permission to trust arbitrary
// producer strings or replace the actual worker identity in a receipt.
const v033ReadablePolicyBuilds = [
  "02cbc243ff98b1346e142af1f9a30498a7d3742e7ec8cdeacfc87aa05b4fd704",
  "6a7b227fa30a09efe918f61d1e2779ced320ded27ec9a8e4b1ba4450c172d9af",
  "80ac460b47822cf00ba2d0d97e1baa1144abef57dd0f21440b84b772efaacf0a",
  "2a506c0a116013704933e76128f342e8c5b43d6488c0ebeaa7d64e2a2af8c949",
];
export function requiresPortableStudy(producer:string) {
  return !v033ReadablePolicyBuilds.includes(producer);
}
// Keep v0.3.4 frozen/recovery receipts readable after the stage-progress worker update.
// Exact producer from the signed v0.3.4 GPU manifest; reader wire/layout is unchanged.
const released034Build = "6fec2f35a5dfef6342f5c44f45c8b8a1a3dc61e0c4245c1a525e81de88003068";
// The exact signed v0.3.7 installed manifest recorded by full lifecycle QA
// (manifest SHA256 98bb9b408dc3d72dfa4de858faea4d1965d7e16c4bd9e2b052d7c3bed6543264).
const released037Build = "b5d5a459ca0b4deaf1f50a967b0ab5ef3f8e05fc0a3ce85152b45fb21dd16ae4";
export function canReadPolicy(install: Pick<Installation, "sourceCommit" | "buildSha256">, producer: string) {
  return producer === install.buildSha256 ||
    (install.sourceCommit === mainlineWorkerSource &&
      (v033ReadablePolicyBuilds.includes(producer) || producer === released034Build || producer===released037Build ||
       producer === "62dc6f47c56c423a24356700e0a183078fed2b3ebf077fb69eca986a9e05ed9d"));
}

async function catalog(folder: string, install: Installation) {
  const ids = await readdir(folder, { withFileTypes: true }).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  const entries = [];
  for (const entry of ids) {
    if (
      !entry.isDirectory() ||
      !z.string().uuid().safeParse(entry.name).success
    )
      continue;
    try {
      const dir = join(folder, entry.name);
      const recovery=await loadFullRecovery(dir).catch(e=>{if(e.code==="ENOENT")return undefined;throw e});
      if(recovery){
        const c=recovery.context;
        entries.push({id:entry.name,pending:true,trash:false,saved:undefined,requestedArchive:undefined,
          rawStrategyOnly:recovery.kind==="frozen-policy",recoveryKind:recovery.kind,recoveryCode:recovery.code,archiveBytes:recovery.archiveBytes,manifest:recovery.manifestSha256,
          board:c.board,pot:c.pot,stack:c.stack,counts:c.counts,cap:Math.ceil(c.cap/MiB),
          limit:c.limit,target:c.target,rounds:0,algorithm:"DCFR",
          compatible:recovery.kind!=="quarantined-full"&&!!install.sourceCommit&&canReadPolicy(install,c.buildSha256),
          mtimeMs:(await stat(join(dir,"full-recovery.json"))).mtimeMs});
        continue;
      }
      let pending = false;
      const {r,input} = await metadata(dir).catch(async error=>{
        if(error.code !== "ENOENT") throw error;
        pending=true;
        return metadata(dir,"pending-receipt.json");
      });
      const { mtimeMs } = await stat(join(dir, pending ? "pending-receipt.json":"receipt.json"));
      const policy = await lstat(join(dir,"policy.rlp"));
      if(!policy.isFile() || !policy.size) throw Error("CUDA_REOPEN_FAILED");
      entries.push({
        id: entry.name,
        pending,
        rawStrategyOnly:requiresPortableStudy(r.buildSha256),
        requestedArchive:await requestedReducedMode(dir,r.inputSha256),
        recoveryKind: undefined as FullRecoveryRecord["kind"]|undefined,
        recoveryCode:undefined as string|undefined,archiveBytes:policy.size,
        trash: await inRecycleBin(join(folder,entry.name),r.manifestSha256),
        saved: await readSaved(
          join(folder, entry.name),
          r.manifestSha256,
        ).catch(() => undefined),
        manifest: r.manifestSha256,
        board: input.board,
        pot: input.pot,
        stack: input.stack,
        counts: input.ranges.map(
          (side) => Object.values(side).filter((w) => w > 0).length,
        ),
        cap: Math.ceil(r.limitBytes / MiB),
        limit: r.schedule?.limit ?? r.gpu.rounds,
        target: r.schedule?.targetHalfPct ?? null,
        rounds: r.gpu.rounds,
        algorithm: algorithmName(r.algorithm),
        compatible:
          !!install.sourceCommit && canReadPolicy(install, r.buildSha256),
        mtimeMs,
      });
    } catch {
      /* skipped incomplete solve */
    }
  }
  return entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
export type ResidentCatalog = Awaited<ReturnType<typeof catalog>>;
export type ResidentStudyView = Omit<ResidentView, "page"> & {
  configuration: Awaited<ReturnType<typeof metadata>>["input"];
  hasOriginalRanges: boolean;
  saved?: z.infer<typeof savedView>;
  cap: number;
  position: Awaited<ReturnType<typeof readResidentPosition>>;
  equityPending?: boolean;
  evaluation?: Awaited<ReturnType<typeof readEvaluation>>;
  evaluationState: "unsupported" | "available" | "ready" | "invalid";
  evaluationPending?: true;
};


async function nativeQuote(install:Installation,lib:FullLibrary,plan:Frozen,input:string,intent:StorageTargetIntent,trace:PreflightTrace,signal?:AbortSignal){
  const t=nativeTarget(install,plan,intent);
  if(t.policy&&!lib.host.policyHost)throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
  const raw = await runWorker(install, plan.preflightTimeout,
    { op: "preflight", input, target: t }, undefined, trace, signal);
  const measurement=measuredResidentPreflight(raw,plan,false,true);
  const admitted=measurement.data,q=nativePlan.parse(raw),b=q.studyPlan;
  if(q.requestedMode!==t.mode||b.mode!==t.mode||b.estimatedTemporaryPeakBytes<b.archiveEstimateBytes+b.nativeStagingUpperBytes||
     (t.policy?(q.requestedProfile!=="policy-lossless-1"||b.profile!=="policy-lossless-1"||admitted.policyExport!=="gpu-native-frozen-policy/1"||q.encoderSha256!==install.storageTargets?.gpuPolicy?.encoderSha256):
       (q.requestedProfile!==undefined||b.profile!==undefined||admitted.policyExport!=="gpu-native-frozen-s3/1")))
    throw Error("CUDA_PREFLIGHT_REJECTED");
  const staging=b.nativeStagingUpperBytes+64*1024;
  const peak=Math.max(b.estimatedTemporaryPeakBytes,staging+b.archiveEstimateBytes);
  const volume=residentVolume(lib.catalog.library,install,peak,staging,true);
  const resources:GpuResource[]=[
    measurement.resource,
    {kind:"commit",requiredBytes:b.reopenHostEstimateBytes+768*MiB,availableBytes:Math.min(q.hostAvailable.ram,q.hostAvailable.commit)},
    ...volume.resources,
  ];
  const archiveLimit=volume.limitMiB;
  return {t,q,admitted,archiveLimit,libraryBytes:volume.libraryBytes,vramSupported:measurement.supported,view:{supported:measurement.supported&&gpuResourcesFit(resources)&&archiveLimit>0,nodes:admitted.publicNodes,archiveBytes:b.archiveEstimateBytes, vram:measurement.vram,
    precision:precisionFromReceipt(plan.algorithm,admitted),handSharing:!!admitted.trainingLayout?.riverHandMapping,
    layoutSavedMiB:(admitted.layoutSelection?.netBytesSaved??0)/MiB,resources,targetIntent:intent,
    nativeHostAdmission:{phase:"preflight" as const,plannedEncoderWorkers:b.encoderWorkers,plannedHostRequirementBytes:b.reopenHostEstimateBytes,physicalAvailableBytes:q.hostAvailable.ram,commitAvailableBytes:q.hostAvailable.commit,effectiveAvailableBytes:Math.min(q.hostAvailable.ram,q.hostAvailable.commit)}}};
}
type PolicyNativeReceipt=Extract<NativeReceipt,{pipeline:"gpu-native-frozen-policy/1"}>;
const policyLeaseJournal=z.strictObject({sourceIdentity:z.strictObject({dev:z.string(),ino:z.string(),size:z.string(),mtimeNs:z.string()}),leaseSha256:digest});
type PolicyLeaseJournal=z.infer<typeof policyLeaseJournal>;
// Never retire a worker-owned path before catalog acknowledgement and exact lease binding.
export async function bindPolicyLease(s:PolicyNativeReceipt,install:Installation,lib:FullLibrary,id:string,intent:StorageTargetIntent){
  const source=s.retainedNativeSourcePath,lease=s.retainedLeasePath,base=basename(source),leaseBase=basename(lease);
  if(!new RegExp("^\\."+z.string().uuid().parse(id)+"\\.[a-f0-9]{32}\\.candidate\\.native$","i").test(base)||
     leaseBase!==base+".receipt.json"||resolve(source)!==resolve(lib.catalog.library,base)||resolve(lease)!==resolve(lib.catalog.library,leaseBase)||regular(source)!==s.frozenSource.artifactBytes)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  const identity=archivePublicationIdentity(source);
  const bytes=await recoveryBytes(lease,64*1024);
  if(hash(bytes)!==s.leaseSha256)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  const proof=z.strictObject({format:z.literal("asksolver-gpu-native-policy-recovery/1"),nativeFile:z.string(),nativeReceipt:z.object({manifestSha256:digest,archiveBytes:positive}).passthrough(),sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),
    requestedProfile:z.literal("policy-lossless-1"),targetIntent:storageTargetIntent,contextVerified:z.literal(true),writerIndexVerified:z.literal(true),archiveByteVerified:z.literal(false),studyPlan:z.unknown(),encoderSha256:digest}).parse(JSON.parse(bytes.toString("utf8")));
  if(proof.nativeFile!==base||proof.sourceCommit!==install.sourceCommit||proof.sourceCommit!==s.frozenSource.sourceCommit||proof.nativeReceipt.manifestSha256!==s.frozenSource.artifactSha256||proof.nativeReceipt.archiveBytes!==s.frozenSource.artifactBytes||proof.encoderSha256!==install.storageTargets?.gpuPolicy?.encoderSha256||!isDeepStrictEqual(proof.targetIntent,intent)||!isDeepStrictEqual(identity,archivePublicationIdentity(source)))throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  return {sourceIdentity:identity,leaseSha256:s.leaseSha256};
}
// An interrupted publisher can leave an intact catalog and a damaged non-root
// bank. A root read cannot authenticate that bank or transfer ownership.
function registeredGpuPolicy(s:PolicyNativeReceipt,install:Installation,lib:FullLibrary,id:string,intent:StorageTargetIntent){
  lib.catalog.ensureWritable();
  const key=s.manifestSha256,entry=lib.catalog.find(key),record=lib.catalog.registeredReceipt(key);
  if(!entry||!record||record.jobId!==id||record.source!=="GPU"||record.pipeline!==s.pipeline||
     record.analysisProfile!=="fixed-policy-lazy/1"||record.manifestSha256!==key||record.gameId!==s.gameId||
     record.nodes!==s.nodes||record.archiveBytes!==s.archiveBytes||record.mode!==s.mode||
     record.frozenSourceSha256!==s.frozenSourceSha256||record.physicalPolicySha256!==s.physicalPolicySha256||
     s.frozenSource.sourceCommit!==install.sourceCommit||s.frozenSource.buildSha256!==install.storageTargets?.buildSha256||
     !isDeepStrictEqual(record.frozenSource,s.frozenSource)||!isDeepStrictEqual(record.targetIntent,intent)||
     !isDeepStrictEqual(s.targetIntent,intent))throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  return {archive:entry.archive,record};
}
async function authenticateRegisteredGpuPolicy(s:PolicyNativeReceipt,install:Installation,lib:FullLibrary,id:string,intent:StorageTargetIntent){
  const {archive,record}=registeredGpuPolicy(s,install,lib,id,intent);
  if(!lib.host.policyHost)throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
  return authenticateFrozenPolicyPublication(lib.host.policyHost,archive,record,true);
}
function assertRegisteredTarget(s:PolicyNativeReceipt,install:Installation,lib:FullLibrary,id:string,intent:StorageTargetIntent,identity:PublicationIdentity){
  const {archive}=registeredGpuPolicy(s,install,lib,id,intent);
  if(!isDeepStrictEqual(identity,archivePublicationIdentity(archive)))throw Error("CUDA_NATIVE_RECOVERY_INVALID");
}
async function retireAuthenticatedSource(s:PolicyNativeReceipt,install:Installation,lib:FullLibrary,id:string,intent:StorageTargetIntent,proof:PolicyLeaseJournal,identity:PublicationIdentity){
  try{
    if(!isDeepStrictEqual(proof,await bindPolicyLease(s,install,lib,id,intent)))return false;
    // No asynchronous reads between the last catalog/file checks and unlink.
    assertRegisteredTarget(s,install,lib,id,intent,identity);
    if(!isDeepStrictEqual(proof.sourceIdentity,archivePublicationIdentity(s.retainedNativeSourcePath)))return false;
    await unlink(s.retainedNativeSourcePath);
    await unlink(s.retainedLeasePath);
    return true;
  }catch{return false;}
}
export async function retirePolicyLease(s:PolicyNativeReceipt,install:Installation,lib:FullLibrary,id:string,intent:StorageTargetIntent,proof?:PolicyLeaseJournal){
  if(!lib.catalog.find(s.manifestSha256))return false;
  try{
    const identity=await authenticateRegisteredGpuPolicy(s,install,lib,id,intent);
    await lib.open(s.manifestSha256);
    assertRegisteredTarget(s,install,lib,id,intent,identity);
    return !!proof&&await retireAuthenticatedSource(s,install,lib,id,intent,proof,identity);
  }catch(cause){throw Error("CUDA_NATIVE_RECOVERY_TARGET_UNVERIFIED",{cause});}
}
function publicNativeReceipt(s:NativeReceipt){
  if(s.pipeline!=="gpu-native-frozen-policy/1")return s;
  const {retainedNativeSourcePath:_,retainedLeasePath:__,leaseSha256:___,sourceRetained:____,nativeSourceRetention:_____,...summary}=s;return {...summary,sourceRetainedAtWrite:true};
}
export async function publishNative(install:Installation,lib:FullLibrary,plan:Pick<Frozen,"inputSha256"|"pot">,archive:string,raw:unknown,intent:StorageTargetIntent,nodes:number,uncertain=false){
  const s=assertNativeProducer(nativeReceipt.parse(raw),intent),source=s.frozenSource;
  const policy=s.pipeline==="gpu-native-frozen-policy/1";
  const actual=verifyStorageTargetBinding(intent,source,s.targetWitness,"flop",s.logicalPolicyBytesConsumed,policy&&uncertain&&s.archiveByteVerified);
  if(source.backend!=="gpu"||source.sourceCommit!==install.sourceCommit||source.buildSha256!==install.storageTargets?.buildSha256||
     source.inputSha256!==plan.inputSha256||source.publicNodes!==nodes||source.gameId!==s.gameId||s.nodes!==nodes||
     s.requestedMode!==actual.mode||s.actualMode!==actual.mode||s.mode!==actual.mode||
     s.frozenSourceSha256!==actual.frozenSourceSha256||s.physicalPolicySha256!==actual.physicalPolicySha256||
     !isDeepStrictEqual(s.targetIntent,intent)||s.archiveByteVerified!==((policy&&uncertain&&s.archiveByteVerified)||intent.audit==="independent-full")||regular(archive)!==s.archiveBytes)
    throw Error("CUDA_STORAGE_TARGET_BINDING");
  const publicationIdentity=archivePublicationIdentity(archive);
  let board:string[];
  if(policy){
    if(!lib.host.policyHost||!install.storageTargets?.gpuPolicy)throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
    const reader=await PolicyArchiveReader.open(lib.host.policyHost,{archive,manifestSha256:s.manifestSha256,label:"GPU"},600_000);
    try{
      const meta=reader.meta,root=await reader.node([]);
      if(meta.sourceKind!=="resident-policy/1")throw Error("CUDA_STORAGE_TARGET_BINDING");
      const p=meta.provenance;
      if(meta.gameId!==s.gameId||meta.storageMode!==s.mode||p.frozenSourceSha256!==s.frozenSourceSha256||p.physicalPolicySha256!==s.physicalPolicySha256||p.policySha256!==s.physicalPolicySha256||!isDeepStrictEqual(p.frozenSource,source)||
         p.producer!==s.pipeline||p.encoderSha256!==install.storageTargets.gpuPolicy.encoderSha256||p.nativeSourceManifestSha256!==source.artifactSha256||p.sourceManifestSha256!==source.artifactSha256||root.gameId!==s.gameId||root.path.length||root.kind!=="decision"||!root.actions.length||root.valueStatus!=="deferred"||!isDeepStrictEqual(root.board,meta.game.board))throw Error("CUDA_STORAGE_TARGET_BINDING");
      board=root.board;if(uncertain)await reader.verify();
    }finally{await reader.close();}
  }else{
  const reader=new StudyStream(lib.host,{archive,manifestSha256:s.manifestSha256,label:"GPU"},600_000);
  try{
    const meta=await reader.request(studyMeta.extend({storageMode:nativeMode,provenance:studyMeta.shape.provenance.extend({
      frozenSource:frozenPolicySource,frozenSourceSha256:digest,physicalPolicySha256:digest})}),{op:"meta"});
    const root=await reader.request(studyNode,{op:"node",path:[]});
    if(meta.gameId!==s.gameId||meta.storageMode!==s.mode||meta.provenance.frozenSourceSha256!==s.frozenSourceSha256||
       meta.provenance.physicalPolicySha256!==s.physicalPolicySha256||!isDeepStrictEqual(meta.provenance.frozenSource,source)||
       root.gameId!==s.gameId||root.path.length||root.kind!=="decision"||!root.actions.length||
       !isDeepStrictEqual(root.board,meta.game.board))throw Error("CUDA_STORAGE_TARGET_BINDING");
    board=root.board;
    if(uncertain&&intent.audit!=="independent-full")await reader.request(z.object({verified:z.literal(true)}),{op:"verify"});
  }finally{await reader.close();}
  }
  if(!isDeepStrictEqual(publicationIdentity,archivePublicationIdentity(archive)))throw Error("CUDA_STORAGE_TARGET_BINDING");
  lib.catalog.publishGpu(basename(archive,".rls"),{...publicNativeReceipt(s),jobId:basename(archive,".rls"),board,source:"GPU",pot:plan.pot,
    rounds:source.rounds,storageVerification:{...actual.verification,byteScope:uncertain?"full-readback":actual.verification.byteScope},valueCoverage:actual.valueCoverage,...(policy?{analysisProfile:"fixed-policy-lazy/1"}:{})},"GPU 翻牌研究",publicationIdentity);
  let status:"registered-open-failed"|undefined;
  try{await lib.open(s.manifestSha256);}catch{status="registered-open-failed";}
  return {study:s.manifestSha256,rounds:source.rounds,nodes,archiveBytes:s.archiveBytes,...(status?{status}:{}),jobId:basename(archive,".rls"),storageTarget:publicNativeReceipt(s)};
}
async function nativeAction(install:Installation,lib:FullLibrary,plan:Frozen,id:string,intent:StorageTargetIntent,operation:"plan"|"solve",traceFolder:string,send?:ProgressSink,signal?:AbortSignal){
  const trace=new PreflightTrace(traceFolder,{
    operation:operation==="plan"?"estimate":"solve-admission",inputSha256:plan.inputSha256,
    buildSha256:install.storageTargets?.buildSha256??install.buildSha256,sourceCommit:install.sourceCommit,
    full:intent.profile==="s3-valued-full/1",timeoutSeconds:plan.preflightTimeout,
    solveTimeoutSeconds:plan.timeout,capBytes:plan.vramCapBytes,rounds:plan.rounds,
  });
  try { await verifyInstall(install,true); } catch(error) { trace.fail(error); throw error; }
  lib.catalog.ensureWritable();
  const job=join(lib.catalog.home,"jobs",id),input=join(job,"frozen.json"),archive=join(lib.catalog.library,id+".rls");
  await mkdir(job,{recursive:false});
  let release:(()=>void)|undefined,finished=false;
  try{
    await writeFile(input,plan.wire,{flag:"wx"});
    if(operation==="solve")release=lib.acquire(job);
    let quoted: Awaited<ReturnType<typeof nativeQuote>>;
    try {
      quoted=await nativeQuote(install,lib,plan,input,intent,trace,signal);
      trace.finish(quoted.view.supported,quoted.view);
    } catch(error) {
      const cause=error instanceof z.ZodError?Error("CUDA_PREFLIGHT_REJECTED"):error;
      trace.fail(cause);throw cause;
    }
    if(operation==="plan"){finished=true;return quoted.view;}
    if(!quoted.vramSupported)throw Error("CUDA_OVER_BUDGET");
    if(!quoted.view.supported)throw Error("CUDA_PREFLIGHT_REJECTED");
    await writeFile(join(job,"target-intent.json"),JSON.stringify({intent,inputSha256:plan.inputSha256,sourceCommit:install.sourceCommit,pot:plan.pot,nodes:quoted.admitted.publicNodes,archiveEstimateBytes:quoted.q.studyPlan.archiveEstimateBytes}),{flag:"wx",flush:true});
    const stats={nodes:quoted.admitted.publicNodes,limit:plan.rounds};
    send?.({...stats,stage:"prepare",rounds:0});
    const raw = await runWorker(install, plan.timeout, {
      op: "solve", input, archive, plan, cancel: join(job, "cancel"),
      target: { ...quoted.t, limitMiB: quoted.archiveLimit }, libraryBytes:quoted.libraryBytes,
    }, send ? { send, ...stats } : undefined);
    if(raw.ok!==true){
      // Keep the exact worker-produced native recovery lease; do not invent an RLP.
      await writeFile(join(job,"native-failure.json"),JSON.stringify(raw),{flag:"wx",flush:true});
      if (raw.code === "cancelled") throw Error("CUDA_CANCELLED");
      if (nativeLease.safeParse(raw.recovery).success) throw Error("CUDA_NATIVE_SOURCE_RETAINED");
      if (missingWorkerModule(raw.message)) throw Error("CUDA_EVAL_UNAVAILABLE");
      if (raw.code === "gpu-out-of-memory") {
        // Free memory can change between the two device probes. Authenticate
        // the second negative measurement before reporting a capacity failure.
        const measured = measuredResidentPreflight(raw, plan, false, true);
        if (measured.data.publicNodes !== stats.nodes ||
            measured.data.policyExport !== quoted.admitted.policyExport ||
            !isDeepStrictEqual(measured.data.trainingLayout, quoted.admitted.trainingLayout))
          throw Error("CUDA_PREFLIGHT_REJECTED");
        throw Error("CUDA_OVER_BUDGET");
      }
      throw Error("CUDA_WORKER_FAILED");
    }
    const report=z.object({inputSha256:digest,buildSha256:digest,contextVerified:z.literal(true),policyValidated:z.literal(true),
      publicNodes:positive,encoderSha256:digest,study:nativeReceipt,gpu:z.object({rounds:positive}),trainingLayout:z.unknown(),nativeStagingRetired:z.boolean().optional()}).parse(raw);
    if(report.inputSha256!==plan.inputSha256||report.buildSha256!==install.storageTargets?.buildSha256||
       report.publicNodes!==stats.nodes||report.encoderSha256!==quoted.q.encoderSha256||
       !isDeepStrictEqual(report.trainingLayout,quoted.admitted.trainingLayout)||report.gpu.rounds!==report.study.frozenSource.rounds||
       (quoted.t.policy&&(report.study.pipeline!=="gpu-native-frozen-policy/1"||report.nativeStagingRetired!==false)))
      throw Error("CUDA_STORAGE_TARGET_BINDING");
    await writeFile(join(job,"native-result.json"),JSON.stringify(raw),{flag:"wx",flush:true});
    const retained=report.study.pipeline==="gpu-native-frozen-policy/1"?await bindPolicyLease(report.study,install,lib,id,intent):undefined;
    if(retained)await writeFile(join(job,"policy-cleanup.json"),JSON.stringify(retained),{flag:"wx",flush:true});
    send?.({...stats,stage:"verify",rounds:report.gpu.rounds});
    const identity=archivePublicationIdentity(archive);
    const result=await publishNative(install,lib,plan,archive,report.study,intent,stats.nodes);
    if(retained&&report.study.pipeline==="gpu-native-frozen-policy/1"&&(result.status||!await retireAuthenticatedSource(report.study,install,lib,id,intent,retained,identity)))return {...result,cleanupPending:true};
    finished=true;return result;
  }finally{
    try{if(finished||operation==="plan")await rm(job,{recursive:true,force:true});}finally{release?.();}
  }
}


const nativeRecoveryContext=z.strictObject({intent:storageTargetIntent,inputSha256:digest,sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),pot:positive,nodes:positive,archiveEstimateBytes:positive.optional()});
const nativeLease=z.object({kind:z.enum(["native-frozen-writer-index","verified-native-frozen-policy"]),
  archivePath:z.string(),archiveBytes:positive,leasePath:z.string(),leaseSha256:digest,
  manifestSha256:digest,sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),
  contextVerified:z.literal(true),writerIndexVerified:z.literal(true),requiresFullSourceAuthentication:z.literal(true)}).passthrough();
// A recovery directory can survive a crash or be replaced externally. Never
// follow a link or allocate an unbounded input before checking its identity.
async function recoveryBytes(file:string,max:number){
  const identity=archivePublicationIdentity(file),size=Number(identity.size);
  if(!size||size>max)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  const fd=await open(file,"r");
  try{
    const st=await fd.stat({bigint:true});
    if(!st.isFile()||String(st.dev)!==identity.dev||String(st.ino)!==identity.ino||
       String(st.size)!==identity.size||String(st.mtimeNs)!==identity.mtimeNs)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
    const bytes=Buffer.allocUnsafe(size);
    for(let offset=0;offset<size;){
      const {bytesRead}=await fd.read(bytes,offset,size-offset,offset);
      if(!bytesRead)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
      offset+=bytesRead;
    }
    if(!isDeepStrictEqual(identity,archivePublicationIdentity(file)))throw Error("CUDA_NATIVE_RECOVERY_INVALID");
    return bytes;
  }finally{await fd.close();}
}
async function boundedJson(file:string,max=512*1024){
  return JSON.parse((await recoveryBytes(file,max)).toString("utf8"));
}
async function nativeRecoveryInfo(install:Installation,lib:FullLibrary,id:string){
  const job=join(lib.catalog.home,"jobs",z.string().uuid().parse(id));
  const st=await lstat(job);
  if(!st.isDirectory()||st.isSymbolicLink())throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  const optional=(name:string)=>boundedJson(join(job,name)).catch(e=>e?.code==="ENOENT"?undefined:Promise.reject(e));
  const result=await optional("native-result.json");
  const failure=await optional("native-failure.json");
  // CPU jobs, transient preflights and ordinary worker failures have no
  // recovery evidence. A torn candidate or a malformed lease must stay visible.
  if(result===undefined&&(failure===undefined||(failure?.ok===false&&failure.recovery==null)))return;
  const context=nativeRecoveryContext.parse(await boundedJson(join(job,"target-intent.json")));
  if(context.sourceCommit!==install.sourceCommit)throw Error("CUDA_NATIVE_RECOVERY_VERSION");
  if(hash(await recoveryBytes(join(job,"frozen.json"),MiB))!==context.inputSha256)
    throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  if(result!==undefined){
    if(result?.ok!==true)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
    const s=assertNativeProducer(nativeReceipt.parse(result.study),context.intent);
    if(s.frozenSource.sourceCommit!==install.sourceCommit||s.frozenSource.buildSha256!==install.storageTargets?.buildSha256)
      throw Error("CUDA_NATIVE_RECOVERY_VERSION");
    if(s.frozenSource.inputSha256!==context.inputSha256||s.nodes!==context.nodes||
       s.frozenSource.publicNodes!==context.nodes||!isDeepStrictEqual(s.targetIntent,context.intent))
      throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  }else if(nativeLease.parse(failure?.recovery).sourceCommit!==install.sourceCommit){
    throw Error("CUDA_NATIVE_RECOVERY_VERSION");
  }
  return {job,context,result,failure};
}
async function nativeRecoveries(install:Installation,lib:FullLibrary){
  const jobs=join(lib.catalog.home,"jobs");
  const entries=await readdir(jobs,{withFileTypes:true}).catch(e=>e?.code==="ENOENT"?[]:Promise.reject(e));
  const items=[];
  for(const entry of entries){
    const id=entry.name;
    if(!entry.isDirectory()||entry.isSymbolicLink()||!z.string().uuid().safeParse(id).success)continue;
    try{
      const r=await nativeRecoveryInfo(install,lib,id);
      if(r)items.push({id,profile:r.context.intent.profile,nodes:r.context.nodes,
        kind:r.result?"written-candidate":"native-source"});
    }catch(error){
      items.push({id,kind:"unavailable",reason:error instanceof Error&&error.message==="CUDA_NATIVE_RECOVERY_VERSION"
        ?"source-version":"invalid-record"});
    }
  }
  return items;
}
async function recoverNative(install:Installation,lib:FullLibrary,id:string,send?:ProgressSink,policyOnly=false){
  await verifyInstall(install,true);
  lib.catalog.ensureWritable();
  const info=await nativeRecoveryInfo(install,lib,id);
  if(!info)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
  const {context,job}=info;
  if (policyOnly && context.intent.profile !== "policy-lossless-1") throw Error("CUDA_LEGACY_WRITER_RETIRED");
  const { policy } = nativeStorage(install, context.intent);
  if (policy && !lib.host.policyHost) throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
  let result=info.result,lease:z.infer<typeof nativeLease>|undefined;
  let sourceIdentity:PublicationIdentity|undefined;
  const archive=join(lib.catalog.library,id+".rls");
  const release=lib.acquire(job);
  try{
    if(!result){
      lease=nativeLease.parse(info.failure?.recovery);
      const base=basename(lease.archivePath),leaseBase=basename(lease.leasePath);
      if(!new RegExp("^\\."+id+"\\.[a-f0-9]{32}\\.candidate\\.native$","i").test(base)||
         leaseBase!==base+".receipt.json"||resolve(lease.archivePath)!==resolve(lib.catalog.library,base)||
         resolve(lease.leasePath)!==resolve(lib.catalog.library,leaseBase)||lease.sourceCommit!==install.sourceCommit||
         regular(lease.archivePath)!==lease.archiveBytes||hash(await recoveryBytes(lease.leasePath,64*1024))!==lease.leaseSha256)
        throw Error("CUDA_NATIVE_RECOVERY_INVALID");
      sourceIdentity=archivePublicationIdentity(lease.archivePath);
      // The retained native file and lease are already counted on this volume.
      // Old recovery records carry no quote. Only the authenticated writer
      // can establish their actual requirement before encoding.
      const volume=residentVolume(lib.catalog.library,install,context.archiveEstimateBytes ?? 0,0,true);
      if (!gpuResourcesFit(volume.resources) || !volume.limitMiB) throw Error("CUDA_FULL_DISK");
      await writeFile(join(job,"resume-start.json"),JSON.stringify({leaseSha256:lease.leaseSha256}),{flag:"w",flush:true});
      const raw = await runWorker(install, fullRecoverySeconds, {
        op: "resume", intent: context.intent, lease, archive, limitMiB: volume.limitMiB, libraryBytes:volume.libraryBytes,
      });
      if(raw.ok!==true||(policy?nativeReceipt.safeParse(raw.study).data?.pipeline!=="gpu-native-frozen-policy/1":raw.sourceRetained!==true))throw Error("CUDA_NATIVE_RECOVERY_INVALID");
      if(!isDeepStrictEqual(sourceIdentity,archivePublicationIdentity(lease.archivePath))||
         hash(await recoveryBytes(lease.leasePath,64*1024))!==lease.leaseSha256)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
      result=raw;
      await writeFile(join(job,"native-result.json"),JSON.stringify(result),{flag:"wx",flush:true});
      await writeFile(join(job,"native-cleanup.json"),JSON.stringify({identity:sourceIdentity,leaseSha256:lease.leaseSha256}),{flag:"wx",flush:true});
    }
    const receipt=assertNativeProducer(nativeReceipt.parse(result.study),context.intent);
    if(policy&&receipt.pipeline!=="gpu-native-frozen-policy/1")throw Error("CUDA_NATIVE_RECOVERY_INVALID");
    if(receipt.pipeline==="gpu-native-frozen-policy/1"){
      const registered=lib.catalog.find(receipt.manifestSha256);
      if(receipt.frozenSource.inputSha256!==context.inputSha256||receipt.nodes!==context.nodes||
         receipt.frozenSource.publicNodes!==context.nodes)throw Error("CUDA_NATIVE_RECOVERY_INVALID");
      let proof=await boundedJson(join(job,"policy-cleanup.json")).then(x=>policyLeaseJournal.parse(x)).catch(e=>{
        if(e?.code!=="ENOENT")throw Error("CUDA_NATIVE_RECOVERY_INVALID");
        return undefined;
      });
      send?.({stage:"verify",rounds:receipt.frozenSource.rounds,limit:receipt.frozenSource.rounds,nodes:context.nodes});
      if(registered){
        const retired=await retirePolicyLease(receipt,install,lib,id,context.intent,proof);
        if(retired)await rm(job,{recursive:true,force:true});
        return {study:receipt.manifestSha256,jobId:id,storageTarget:publicNativeReceipt(receipt),cleanupPending:!retired};
      }
      const verified=await bindPolicyLease(receipt,install,lib,id,context.intent);
      if(proof&&!isDeepStrictEqual(proof,verified))throw Error("CUDA_NATIVE_RECOVERY_INVALID");
      if(!proof){
        proof=verified;
        await writeFile(join(job,"policy-cleanup.json"),JSON.stringify(proof),{flag:"wx",flush:true});
      }
      const identity=archivePublicationIdentity(archive);
      const published=await publishNative(install,lib,context,archive,receipt,context.intent,context.nodes,true);
      const retired=!published.status&&await retireAuthenticatedSource(receipt,install,lib,id,context.intent,proof,identity);
      if(retired)await rm(job,{recursive:true,force:true});
      return {...published,cleanupPending:!retired};
    }
    if(lib.catalog.find(receipt.manifestSha256)){
      await lib.open(receipt.manifestSha256);
      // A previous interrupted cleanup needs explicit identity recovery, never
      // deletion based solely on size. Keep the durable record for a later
      // source retirement which can reauthenticate exact retained bytes.
      const retained=nativeLease.safeParse(info.failure?.recovery);
      if(!retained.success)await rm(job,{recursive:true,force:true});
      return {study:receipt.manifestSha256,jobId:id,storageTarget:receipt,cleanupPending:retained.success};
    }
    send?.({stage:"verify",rounds:receipt.frozenSource.rounds,limit:receipt.frozenSource.rounds,nodes:context.nodes});
    // This candidate survived a failed/interrupted Product transaction. A full
    // byte readback of the retained output is mandatory before publication.
    const published=await publishNative(install,lib,context,archive,receipt,context.intent,context.nodes,true);
    if(lease){
      // Source owner has now authenticated both retained source and published
      // output. Delete only the exact lease-bound files, never a broad scan.
      try{if(sourceIdentity&&isDeepStrictEqual(sourceIdentity,archivePublicationIdentity(lease.archivePath))&&hash(await recoveryBytes(lease.leasePath,64*1024))===lease.leaseSha256){
        await unlink(lease.archivePath);await unlink(lease.leasePath);
      }else return {...published,cleanupPending:true};}
      catch(error){console.warn("Native study registered; retained source cleanup pending",error);return {...published,cleanupPending:true};}
    }
    await rm(job,{recursive:true,force:true});
    return published;
  }finally{release();}
}

// RLP remains immutable. The optional fixed-policy study has its own receipt.
export function residentApi(install: Installation, workspace: string, registerStudy?:(dir:string)=>Promise<unknown>, library?:FullLibrary, desktopJobs?:DesktopComputeJobs, productPolicyOnly=false) {
  const training = new ResidentTrainingControl();
  let busy = false;
  let reader: ReturnType<typeof residentReader> | undefined;
  const pages = new Map<string, ResidentPage>();
  const equities = new Map<string, NonNullable<Awaited<ReturnType<typeof readResidentEquity>>>>();
  const liveEv = new ResidentEvCache();
  let equityJob: Promise<unknown> | undefined;
  function sessionFor(archive: string, manifest: string) {
    if (
      !reader ||
      reader.closed ||
      reader.archive !== archive ||
      reader.manifest !== manifest
    ) {
      reader?.close();
      pages.clear();
      equities.clear();
      reader = residentReader(install, archive, manifest, protocol);
    }
    return reader;
  }
  const folder = join(workspace, "resident-flop-v1");
  const api = async (
    raw: unknown,
    send?: ProgressSink,
    study?: { ready: (view: ResidentStudyView) => void; signal: AbortSignal },
    planSignal?: AbortSignal,
  ) => {
    const cmd = command.parse(raw);
    // The compatibility decoder and old experiments remain available, but
    // production must not generate a new valued archive from an old RLP.
    if(productPolicyOnly&&(cmd.op==="archive"||cmd.op==="evaluate"))throw Error("CUDA_LEGACY_WRITER_RETIRED");
    if (cmd.op === "cancel-training") {
      const reply=training.cancel(cmd.jobId);
      if(reply.status==="requested")desktopJobs?.progress(cmd.jobId,{cancelRequested:true,canCancel:false});
      return reply;
    }
    if (cmd.op === "catalog") return catalog(folder, install);
    if(cmd.op==="native-recoveries")return library&&install.storageTargets?nativeRecoveries(install,library):[];
    if (!install.sourceCommit) throw Error("CUDA_ARCHIVE_OUTDATED");
    if (busy) throw Error("CUDA_BUSY");
    busy = true;
    let locked = true;
    let trainingId: string | undefined;
    let desktopJobId: string | undefined;
    const hadSink=!!send;
    function finish<T>(value:T):T {
      if(desktopJobId && desktopJobs) {
        const result=value as {study?:string;id?:string;manifest?:string;status?:string;source?:{id:string;manifest:string};reason?:string};
        if(result.status==="source-retained" && result.source) desktopJobs.finish(desktopJobId,{
          status:"recovery",reason:result.reason??"conversion",output:{kind:"gpu",...result.source},
        });
        else if(result.study) desktopJobs.finish(desktopJobId,{status:"saved",
          reason:result.status==="registered-open-failed"?"registered-open-failed":undefined,
          output:{kind:"study",key:result.study}});
        else if(result.id && result.manifest) desktopJobs.finish(desktopJobId,{status:"saved",output:{kind:"gpu",id:result.id,manifest:result.manifest}});
        else desktopJobs.finish(desktopJobId,{status:"failed",reason:"CUDA_INVALID_REQUEST"});
      }
      return value;
    }
    try {
      if(cmd.op==="native-recover") {
        if(!library)throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
        const result=await recoverNative(install,library,cmd.id,send,productPolicyOnly);
        // Do not attach a failed retry to the original training job. Only a
        // registered policy, bound to the same frozen input, resolves it.
        if(result.storageTarget.pipeline==="gpu-native-frozen-policy/1") {
          const outcome={
            status:"saved" as const,
            output:{kind:"study" as const,key:result.study},
            reason:"status" in result ? result.status : undefined,
            recoveredInputSha256:result.storageTarget.frozenSource.inputSha256,
          };
          desktopJobs?.finish(result.jobId,outcome);
        }
        return result;
      }
      if (cmd.op === "plan" || cmd.op === "solve") {
        if(productPolicyOnly&&(cmd.targetIntent?.profile!=="policy-lossless-1"||cmd.targetIntent.qualityAudit))throw Error("CUDA_POLICY_STORAGE_REQUIRED");
        const current =
          "input" in cmd.request
            ? cmd.request
            : await replayInput(folder, cmd.request);
        if(cmd.targetIntent && (cmd.directFull||cmd.reducedArchive||cmd.independentByteReadback||(!("input" in cmd.request)&&cmd.targetIntent.profile!=="policy-lossless-1")||!library))
          throw Error("CUDA_INVALID_REQUEST");
        const reduced=cmd.reducedArchive;
        if(cmd.independentByteReadback&&!cmd.directFull)throw Error("CUDA_INVALID_REQUEST");
        if (reduced && (cmd.directFull || !("input" in cmd.request) || current.profile!=="resident-flop-dcfr/1"))
          throw Error("CUDA_INVALID_REQUEST");
        const id = randomUUID();
        if(desktopJobs && cmd.op==="solve") {
          const frozen=freezeResidentFlop(current);
          desktopJobs.start({id,engine:"gpu",board:current.input.board,pot:current.input.pot,stack:current.input.stack,
            inputSha256:frozen.inputSha256,storage:cmd.targetIntent?.profile==="policy-lossless-1"?"policy":cmd.targetIntent?nativeMode.parse(storageTargetExpectation(cmd.targetIntent.profile,"gpu","flop").mode):reduced??(cmd.directFull?"full":"rlp"),
            ...("input" in cmd.request?{}:{source:{kind:"gpu" as const,id:cmd.request.id,manifest:cmd.request.manifest}})},
            "preflight",frozen.rounds);
          desktopJobId=id;
          const sink=send;
          send=p=>{
            desktopJobs.progress(id,{phase:p.stage,rounds:p.stage==="evaluate"?undefined:p.rounds,limit:p.stage==="evaluate"?undefined:p.limit,
              nodes:p.nodes,done:p.stage==="evaluate"?p.rounds:undefined,total:p.stage==="evaluate"?p.limit:undefined,canCancel:p.canCancelTraining===true});
            sink?.(p);
          };
        }
        if(cmd.targetIntent&&library){
          if(cmd.op==="solve"&&cmd.originalRanges)checkRanges(cmd.originalRanges,current.input);
          const frozen=freezeResidentFlop(current);
          if(cmd.op==="solve"&&send){
            const sink=send;trainingId=id;
            training.begin(id,join(library.catalog.home,"jobs",id));send=p=>sink(training.progress(id,p));
          }
          return cmd.op==="plan"?await nativeAction(install,library,frozen,id,cmd.targetIntent,"plan",folder,undefined,planSignal):
            finish(await nativeAction(install,library,frozen,id,cmd.targetIntent,"solve",folder,send));
        }
        const target = reduced ? library : undefined;
        const encoder = target && install.evaluationRoot ? {python:install.python, evaluationRoot:install.evaluationRoot} : undefined;
        if (reduced && (!target || !encoder)) throw Error("CUDA_EVAL_UNAVAILABLE");
        if (target && encoder) {
          try { target.catalog.ensureWritable(); } catch { throw Error("CUDA_LIBRARY_RECOVERY"); }
          // Verify the encoder is available before spending any GPU time.
          await verifySources(encoder.evaluationRoot);
        }
        const full=cmd.directFull ? library : undefined;
        if(cmd.directFull && (!full || !("input" in cmd.request) || current.profile!=="resident-flop-dcfr/1"))
          throw Error("CUDA_EVAL_UNAVAILABLE");
        if (full) {
          try { full.catalog.ensureWritable(); }
          catch { throw Error("CUDA_LIBRARY_RECOVERY"); }
        }
        if (cmd.op === "plan") return await estimate(install, current, folder,full,planSignal);
        if (cmd.originalRanges) checkRanges(cmd.originalRanges, current.input);
        reader?.close();
        await mkdir(folder, { recursive: true });
        if (send) {
          const stream = send;
          trainingId = id;
          training.begin(id, full ? join(full.catalog.home, "jobs", id) : join(folder, id));
          send = progress => stream(training.progress(id, progress));
        }
        if(full){
          const job=join(full.catalog.home,"jobs",id);
          const release=full.acquire(job);
          let finished=false;
          try {
            const result=await solveJob(install,current,job,send,undefined,full,cmd.originalRanges,join(folder,id),undefined,cmd.independentByteReadback===true);
            finished=true;
            return finish(result);
          } catch(error){
            if(error instanceof Error&&error.message==="CUDA_FULL_SAVED")finished=true;
            throw error;
          } finally {
            try {
              // Failed saves keep their already written candidate, frozen game,
              // and worker receipt, even if registration failed or reply was lost.
              if(finished){
                if(!full.catalog.ownsPublication(id))await rm(join(full.catalog.library,id+".rls"),{force:true});
                await rm(job,{recursive:true,force:true});
              }
            } finally {release();}
          }
        }
        const report = send;
        const result = await solveResidentFlop(
          install,
          current,
          join(folder, id),
          reduced && report ? p => { if (p.stage !== "open") report(p); } : report,
          send
            ? (archive, manifest) => sessionFor(archive, manifest).ready
            : undefined,
          cmd.originalRanges,
          reduced,
        );
        if (reduced && target && encoder) {
          // No nested API call or second training pass. Drop the persistent RLP
          // reader before the CPU encoding phase so it need not hold the tree.
          reader?.close();
          const dir=join(folder,id), manifest=result.receipt.manifestSha256;
          return finish(await finishReducedSave({id, manifest}, reduced, async () => {
            const {r,input}=await metadata(dir);
            if (!isDeepStrictEqual(r,result.receipt)) throw Error("CUDA_EVAL_BINDING_FAILED");
            return await archiveReducedPolicy(target, {...r,board:input.board,pot:input.pot}, reduced,
              (out,cancel) => encodeReducedPolicy(encoder,dir,manifest,out,reduced,cancel,send));
          }));
        }
        // The workbench fetches the complete root through this same locked
        // handle. Avoid rehashing a multi-GB archive for a discarded page.
        if (hadSink) return finish(summary(id, result.receipt));
        return finish(view(id, result.receipt, await result.query([])));
      }
      await verifyInstall(install);
      const dir = join(folder, cmd.id),
        archive = join(dir, "policy.rlp");
      if(cmd.op==="recover") {
        const candidate=await loadFullRecovery(dir).catch(e=>{if(e.code==="ENOENT")return undefined;throw e});
        if(candidate){
          if(!library||candidate.manifestSha256!==cmd.manifest||
             !canReadPolicy(install,candidate.context.buildSha256))throw Error("CUDA_RECOVERY_INVALID");
          const c=candidate.context;
          const release=library.acquire(join(library.catalog.home,"jobs",cmd.id));
          try{
            if(candidate.kind==="quarantined-full")throw Error("CUDA_FULL_QUARANTINED");
            library.catalog.ensureWritable();
            const path=await recoveryArchive(dir,library.catalog.library,candidate).catch(async error=>{
              // Publication may have committed immediately before a process stop.
              // Only adopt the registered file after rechecking its authenticated
              // root and provenance; a catalog row or size match is insufficient.
              if(error.code!=="ENOENT"||candidate.kind==="frozen-policy"||
                !library.catalog.list().entries.some(x=>x.available&&x.receipt.manifestSha256===cmd.manifest))throw error;
              const registered=join(library.catalog.library,cmd.manifest+".rls");
              await publishRecoveredFull(library,registered,candidate,true);
              return registered;
            });
            if(candidate.kind!=="frozen-policy"&&basename(path)===cmd.manifest+".rls"){
              await clearFullRecovery(dir);return {study:cmd.manifest};
            }
            if(candidate.kind==="frozen-policy"){
              const policy=receiptSchema.parse(await runWorker(install, fullRecoverySeconds, { op: "open", archive: path, manifest: cmd.manifest }));
              if(policy.manifestSha256!==cmd.manifest||policy.inputSha256!==c.inputSha256||
                 policy.buildSha256!==c.buildSha256||policy.publicNodes!==c.nodes||
                 policy.policyExport!=="physical-pipeline/1"||policy.archiveVerified!==true||
                 !isDeepStrictEqual(policy.trainingLayout,c.trainingLayout))
                throw Error("CUDA_RECOVERY_INVALID");
              checkStorage(policy,policy.averageStorage,policy.gpu.state_bytes);
              checkLayout(policy.algorithm,policy,policy.gpu.state_bytes);
              verifyTraining(policy,{algorithm:dcfr,rounds:c.limit,targetHalfPct:c.target??undefined});
              const published=await metadata(dir).then(m=>m.r,e=>{if(e.code==="ENOENT")return undefined;throw e});
              if(published){
                if(!isDeepStrictEqual(published,policy))throw Error("CUDA_RECOVERY_INVALID");
              }else{
                const pending=await metadata(dir,"pending-receipt.json").then(m=>m.r,e=>{if(e.code==="ENOENT")return undefined;throw e});
                if(!pending)await retainResidentCandidate(dir,policy);
                await finishResidentPublication(dir,cmd.manifest,async()=>policy);
              }
              await clearFullRecovery(dir);
              return summary(cmd.id,policy);
            }
            const result=await publishRecoveredFull(library,path,candidate);
            await clearFullRecovery(dir);
            return result;
          }finally{release();}
        }
        const {r}=await metadata(dir,"pending-receipt.json");
        if(r.manifestSha256!==cmd.manifest || await inRecycleBin(dir,cmd.manifest))
          throw Error("CUDA_REOPEN_FAILED");
        if(!canReadPolicy(install,r.buildSha256))throw Error("CUDA_ARCHIVE_OUTDATED");
        checkStorage(r,r.averageStorage,r.gpu.state_bytes);
        checkLayout(r.algorithm,r,r.gpu.state_bytes);
        verifyTraining(r,{algorithm:r.algorithm,rounds:r.schedule?.limit??r.gpu.rounds,targetHalfPct:r.schedule?.targetHalfPct??undefined});
        const recovered=await finishResidentPublication(dir,cmd.manifest,
          (path,digest)=>runWorker(install, 600, { op: "open", archive: path, manifest: digest }));
        return summary(cmd.id,recovered);
      }
      const { r, input, wire } = await metadata(dir);
      if(r.manifestSha256!==cmd.manifest)throw Error("CUDA_REOPEN_FAILED");
      if(cmd.op==="manage")return await manageResident(dir,cmd,cmd.action,cmd.name);
      if(await inRecycleBin(dir,cmd.manifest))throw Error("CUDA_REOPEN_FAILED");
      checkStorage(r, r.averageStorage, r.gpu.state_bytes);
      checkLayout(r.algorithm, r, r.gpu.state_bytes);
      verifyTraining(r, {
        algorithm: r.algorithm,
        rounds: r.schedule?.limit ?? r.gpu.rounds,
        targetHalfPct: r.schedule?.targetHalfPct ?? undefined,
      });
      if (!canReadPolicy(install, r.buildSha256))
        throw Error("CUDA_ARCHIVE_OUTDATED");
      if (
        (r.averageStorage && !install.riverBinary16) ||
        r.manifestSha256 !== cmd.manifest
      )
        throw Error("CUDA_REOPEN_FAILED");
      if (cmd.op === "query")
        return view(
          cmd.id,
          r,
          await query(install, archive, r, cmd.path, cmd.start),
        );
      if ((cmd.op === "archive" || cmd.op === "evaluate") && desktopJobs) {
        const id = randomUUID(), sink = send;
        desktopJobs.start({id, engine:"gpu", board:input.board, pot:input.pot, stack:input.stack, inputSha256:r.inputSha256,
          storage:cmd.op==="archive"&&cmd.storageMode?cmd.storageMode:"full",
          source:{kind:"gpu",id:cmd.id,manifest:cmd.manifest}},"evaluate");
        desktopJobId=id;
        send=p=>{desktopJobs.progress(id,{phase:p.stage,done:p.rounds,total:p.limit,nodes:p.nodes,canCancel:false});sink?.(p);};
      }
      // Portable conversion independently authenticates every RLP bank. On
      // retry, check the same complete source receipt through its bounded
      // manifest first, without launching a second persistent reader that
      // rescans the entire RLP and retains the tree during encoding.
      if (cmd.op === "archive" && cmd.storageMode) {
        if (!library || !install.evaluationRoot) throw Error("CUDA_EVAL_UNAVAILABLE");
        const archived = receiptSchema.parse(await replaySourceSummary(archive, cmd.manifest, wire));
        if (!isDeepStrictEqual(archived, r)) throw Error("CUDA_REOPEN_FAILED");
        reader?.close();
        const host = { python: install.python, evaluationRoot: install.evaluationRoot };
        const mode = cmd.storageMode;
        return finish(await archiveReducedPolicy(library, {...r, board:input.board, pot:input.pot}, mode, (out, cancel) =>
          encodeReducedPolicy(host, dir, cmd.manifest, out, mode, cancel, send)));
      }
      const session = sessionFor(archive, cmd.manifest);
      if (
        JSON.stringify(receiptSchema.parse(await session.ready)) !==
        JSON.stringify(r)
      ) {
        session.close();
        throw Error("CUDA_REOPEN_FAILED");
      }
      const host = install.evaluationRoot
        ? { python: install.python, evaluationRoot: install.evaluationRoot }
        : undefined;
      if (cmd.op === "save") return await saveView(dir, cmd, cmd.view);
      if (cmd.op === "export") return await exportStudy(workspace, dir, cmd);
      if (cmd.op === "flops") {
        const weight = comparison(input, await basis(dir, input));
        const entries = await catalog(folder, install),
          seen = new Set<string>();
        const sources = [];
        for (const entry of entries.sort(
          (a, b) => Number(b.id === cmd.id) - Number(a.id === cmd.id),
        )) {
          if (!entry.compatible || entry.pending) continue;
          const next = join(folder, entry.id);
          const m = await metadata(next);
          if (m.r.algorithm !== r.algorithm) continue;
          const w = weight(m.input, await basis(next, m.input));
          if (!w || seen.has(w.key) || w.mass === 0) continue;
          seen.add(w.key);
          sources.push({
            solution: { id: entry.id, contentHash: entry.manifest },
            board: entry.board,
            coverage: w.coverage,
            rounds: entry.rounds,
          });
        }
        return {
          sources,
          anchor: { id: cmd.id, contentHash: cmd.manifest },
          scanLimit: entries.length,
        };
      }
      if (cmd.op === "attribute") {
        if (!host) throw Error("CUDA_EVAL_UNAVAILABLE");
        return await readResidentAttribution(host, dir, r, cmd, liveEv);
      }
      if (cmd.op === "archive" || cmd.op === "evaluate") {
        if (!host) throw Error("CUDA_EVAL_UNAVAILABLE");
        await prepareEvaluation(host, dir, r, send);
        const key = await registerStudy?.(dir);
        // An RLP's digest is not the identity of its independently registered Full study.
        return finish({ id: cmd.id, manifest: cmd.manifest,
          ...(typeof key === "string" && /^study-[0-9a-f]{64}$/.test(key) ? {study: key.slice(6)} : {}) });
      }
      const key = JSON.stringify(cmd.path);
      const position = await readResidentPosition(input, cmd.path, async (path) => {
        const prefix = JSON.stringify(path);
        const cached = pages.get(prefix);
        if (cached) {
          pages.delete(prefix);
          pages.set(prefix, cached);
          return cached;
        }
        const read = async (start: number) => {
          const page = pageResult.parse(await session.read(path, start));
          if (JSON.stringify(page.path) !== JSON.stringify(path))
            throw Error("CUDA_QUERY_BINDING_FAILED");
          return page;
        };
        const first = await read(0);
        if (first.kind === "decision") {
          while (first.rows.length < first.counts[first.actor]) {
            const next = await read(first.rows.length);
            if (
              next.kind !== "decision" ||
              next.actor !== first.actor ||
              !next.rows.length ||
              JSON.stringify(first.actions) !== JSON.stringify(next.actions)
            )
              throw Error("CUDA_QUERY_BINDING_FAILED");
            first.rows.push(...next.rows);
          }
        }
        if (pages.size >= 32) pages.delete(pages.keys().next().value!);
        pages.set(prefix, first);
        return first;
      });
      const original = await basis(dir, input);
      const base = {
        ...summary(cmd.id, r),
        position,
        configuration: { ...input, ranges: original ?? input.ranges },
        hasOriginalRanges: !!original,
        cap: Math.ceil(r.limitBytes / MiB),
        saved: await readSaved(dir, cmd.manifest).catch(() => undefined),
      };
      let result: ResidentStudyView = { ...base, evaluationState: "unsupported" };
      if (host) {
        try {
          let evaluation = await readEvaluation(host, dir, r, cmd.path, position);
          if (!evaluation && cmd.includeEv) {
            if (study) {
              study.signal.throwIfAborted();
              study.ready({ ...base, evaluationState: "available", evaluationPending: true,
                ...(position.hasShowdownEquity ? { equityPending: true } : {}) });
              busy = false;
              locked = false;
            }
            evaluation = await readEvaluation(host, dir, r, cmd.path, position,
              { cache: liveEv, signal: study?.signal });
          }
          result = { ...base, evaluation, evaluationState: evaluation ? "ready" : "available" };
        } catch {
          study?.signal.throwIfAborted();
          result = { ...base, evaluationState: "invalid" };
        }
      }
      if (!position.hasShowdownEquity) return result;
      const cached = equities.get(key);
      if (cached) return { ...result, position: withResidentEquity(position, cached) };
      if (study && locked && position.board.length < 5) {
        study.signal.throwIfAborted();
        study.ready({ ...result, equityPending: true });
        // The native reader is done. Equity runs independently and must not
        // prevent the next node from using this same fixed policy.
        busy = false;
        locked = false;
      }
      const prior = equityJob;
      const job = (async () => {
        if (position.board.length < 5) await prior;
        study?.signal.throwIfAborted();
        return readResidentEquity(position, study?.signal);
      })();
      if (position.board.length < 5) equityJob = job.catch(() => undefined);
      const equity = await job;
      if (equity && reader === session && !session.closed) {
        if (equities.size >= 16) equities.delete(equities.keys().next().value!);
        equities.set(key, equity);
      }
      return { ...result, position: withResidentEquity(position, equity) };
    } catch(error) {
      if(desktopJobId && desktopJobs) {
        const reason=error instanceof Error && /^CUDA_[A-Z_]+$/.test(error.message)?error.message:"CUDA_INVALID_REQUEST";
        const key=error && typeof error==="object" && "study" in error && typeof error.study==="string" && digest.safeParse(error.study).success ? error.study : undefined;
        if(reason==="CUDA_FULL_SAVED"&&key)desktopJobs.finish(desktopJobId,{status:"saved",reason:"registered-open-failed",output:{kind:"study",key}});
        else if(cmd.op==="archive"||cmd.op==="evaluate")desktopJobs.finish(desktopJobId,{status:"recovery",reason,output:{kind:"gpu",id:cmd.id,manifest:cmd.manifest}});
        else desktopJobs.finish(desktopJobId,{status:reason==="CUDA_CANCELLED"?"cancelled":
          ["CUDA_FULL_SAVED","CUDA_FULL_RECOVERY_READY","CUDA_FULL_POLICY_RETAINED","CUDA_RLP_PENDING","CUDA_NATIVE_SOURCE_RETAINED"].includes(reason)?"recovery":"failed",reason});
      }
      throw error;
    } finally {
      if (trainingId) training.finish(trainingId);
      if (locked) busy = false;
    }
  };
  return Object.assign(api, { close: () => {
    liveEv.close();
    return reader?.close();
  } });
}
