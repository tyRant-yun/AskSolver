import { isAbsolute } from "node:path";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";
import {
  storageTargetExpectation,
  type StorageTargetCapability,
  type StorageTargetIntent,
} from "../../contracts/solver/storage-target.ts";
import { dcfr, layoutArgs, workerCli } from "./resident-adapter.ts";
import { adaptiveLibrary } from "./resident-volume.ts";
import { nativeMode } from "./resident-native-contract.ts";
import { fullRecoverySeconds, fullSaveSeconds, fullWatchdog } from "./resident-recovery.ts";
import { trainingArgs } from "./resident-schedule.ts";

type Producer = {
  sourceCommit?: string;
  storageTargets?: StorageTargetCapability;
};
type WorkerHost = Producer & { worker: string; evaluationRoot?: string };
type Plan = { algorithm: string; vramCapBytes: number; averageStorage?: string };

// The wire mode "compact" is shared by two producers. Keep their direct and
// recovery commands together, selected by authenticated profile, never by argv.
export function nativeStorage(install: Producer, intent: StorageTargetIntent) {
  const { sourceCommit, storageTargets } = install;
  const policy = intent.profile === "policy-lossless-1";
  if (
    sourceCommit !== mainlineWorkerSource ||
    storageTargets?.sourceCommit !== sourceCommit ||
    !storageTargets.profiles.includes(intent.profile) ||
    intent.profile === "resident-policy/1" ||
    (policy && (!storageTargets.gpuPolicy || intent.qualityAudit))
  )
    throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
  const mode = nativeMode.parse(storageTargetExpectation(intent.profile, "gpu", "flop").mode);
  return {
    kind: "native" as const,
    sourceCommit,
    intent,
    mode,
    policy,
    direct: policy ? ["--direct-policy-study"] : ["--direct-study", mode],
    resume: policy ? "resume-policy-study" : "resume-study",
    storage: policy ? [] : ["--storage", mode],
  };
}

export function nativeTarget(install: Producer, plan: Plan, intent: StorageTargetIntent) {
  if (plan.algorithm !== dcfr) throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
  const target = nativeStorage(install, intent);
  return {
    ...target,
    flags: [
      ...layoutArgs(plan.algorithm),
      ...target.direct,
      "--source-commit",
      target.sourceCommit,
      "--cap",
      String(plan.vramCapBytes),
    ],
  };
}

export function legacyTarget(plan: Plan, full: boolean) {
  return {
    kind: full ? ("full" as const) : ("rlp" as const),
    flags: [
      ...layoutArgs(plan.algorithm),
      ...(full ? ["--direct-full"] : []),
      "--cap",
      String(plan.vramCapBytes),
      ...(plan.averageStorage ? ["--river-average", "binary16"] : []),
    ],
  };
}

type Legacy = ReturnType<typeof legacyTarget>;
type Native = ReturnType<typeof nativeTarget>;
type Read = { archive: string; manifest: string };
export type WorkerRequest =
  | { op: "plan" | "preflight"; target: Legacy | Native; input: string; cancel?: string }
  | {
      op: "solve";
      target: Legacy | (Native & { limitMiB: number });
      input: string;
      libraryBytes?: number;
      archive: string;
      cancel: string;
      plan: Parameters<typeof trainingArgs>[0];
    }
  | {
      op: "resume";
      intent: StorageTargetIntent;
      lease: { leasePath: string; leaseSha256: string };
      libraryBytes?: number;
      archive: string;
      limitMiB: number;
    }
  | { op: "storage-capabilities" }
  | (Read & { op: "open" | "serve" })
  | (Read & { op: "query"; path: readonly unknown[]; start: number });

// Both the save budget and the launcher use this table. Indexing it with a
// new kind fails type checking until its requirements have been defined.
const runtimes = {
  reader: { direct: false, native: false },
  rlp: { direct: false, native: false },
  full: { direct: true, native: false },
  native: { direct: true, native: true },
} as const;

function libraryFlags(host: WorkerHost, bytes?: number) {
  if (adaptiveLibrary(host)) {
    if (bytes === undefined || !Number.isSafeInteger(bytes) || bytes < 1) throw Error("CUDA_FULL_DISK");
    return ["--library-bytes", String(bytes)];
  }
  if (bytes !== undefined) throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
  return [];
}

function command(host: WorkerHost, req: WorkerRequest, seconds: number, progress: boolean) {
  const timeout = ["--timeout", String(seconds)];
  switch (req.op) {
    case "open":
    case "serve":
    case "query":
      return {
        kind: "reader" as const,
        op: req.op,
        args: [
          req.archive,
          ...(req.op === "query" ? [JSON.stringify(req.path)] : []),
          "--manifest",
          req.manifest,
          ...(req.op === "query" ? ["--start", String(req.start)] : []),
        ],
      };
    case "storage-capabilities":
      if (host.sourceCommit !== mainlineWorkerSource) throw Error("CUDA_STORAGE_TARGET_UNAVAILABLE");
      return { kind: "native" as const, op: req.op, args: ["--source-commit", host.sourceCommit] };
    case "resume": {
      const target = nativeStorage(host, req.intent);
      return {
        kind: target.kind,
        op: target.resume,
        args: [
          req.lease.leasePath,
          req.archive,
          "--lease-sha256",
          req.lease.leaseSha256,
          ...target.storage,
          "--study-limit-mib",
          String(req.limitMiB),
          ...libraryFlags(host, req.libraryBytes),
          ...timeout,
        ],
      };
    }
    case "plan":
    case "preflight":
      return {
        kind: req.target.kind,
        op: req.op,
        args: [req.input, ...req.target.flags, ...(req.cancel ? ["--cancel", req.cancel] : []), ...timeout],
      };
    case "solve": {
      const { target } = req;
      const { direct } = runtimes[target.kind];
      return {
        kind: target.kind,
        op: req.op,
        args: [
          req.input,
          req.archive,
          ...trainingArgs(req.plan),
          ...target.flags,
          "--cancel",
          req.cancel,
          ...timeout,
          ...(direct
            ? ["--save-timeout", String(fullSaveSeconds), "--recovery-timeout", String(fullRecoverySeconds)]
            : []),
          ...(target.kind === "native"
            ? [
                "--study-limit-mib",
                String(target.limitMiB),
                ...(target.intent.audit === "independent-full" ? ["--audit"] : []),
                ...(target.intent.qualityAudit ? ["--study-verify-quality"] : []),
              ]
            : []),
          ...(direct ? libraryFlags(host, req.libraryBytes) : []),
          ...(direct && progress ? ["--phase-progress"] : []),
        ],
      };
    }
  }
}

export function workerLaunch(host: WorkerHost, req: WorkerRequest, seconds: number, progress = false) {
  const { kind, op, args } = command(host, req, seconds, progress);
  const { direct, native } = runtimes[kind];
  const studyRoot = direct ? host.evaluationRoot : undefined;
  if (direct && (!studyRoot || !isAbsolute(studyRoot))) throw Error("CUDA_EVAL_UNAVAILABLE");
  const numeric = direct || (!!host.sourceCommit && req.op === "solve");
  return {
    operation: op,
    native,
    direct,
    studyRoot,
    watchdogSeconds: direct && req.op === "solve" ? fullWatchdog(seconds) : seconds + 15,
    args: [...workerCli(host.worker, progress && req.op === "solve", numeric, studyRoot), op, ...args],
  };
}
