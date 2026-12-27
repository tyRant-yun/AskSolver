import { z } from "zod";
import { lockLimitDetail } from "./solver/lock-budget.ts";
export const desktopPath = "/_host/desktop";
export const taskKind = z.enum([
  "cpu",
  "gpu",
  "policy",
  "equity",
  "values",
  "node-lock",
  "research",
  "practice",
  "verify",
  "update",
]);
export const taskPriority = z.enum(["interactive", "normal", "background"]);
const count = z.number().int().nonnegative().safe();
const id = z.string().regex(/^[0-9a-f]{32}$/);
export const desktopTask = z
  .strictObject({
    id,
    kind: taskKind,
    priority: taskPriority,
    reserveBytes: count,
    limit: z.strictObject({ required: count, available: count }).optional(),
    limitDetail: lockLimitDetail.optional(),
    interruptible: z.boolean(),
    after: id.optional(),
    status: z.enum([
      "queued",
      "paused",
      "running",
      "cancelling",
      "succeeded",
      "failed",
      "cancelled",
      "interrupted",
    ]),
    reason: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional(),
    queuedAt: count,
    startedAt: count.optional(),
    updatedAt: count,
    read: z.boolean(),
  })
  .refine((r) =>
    r.limitDetail
      ? r.kind === "node-lock" &&
        r.status === "failed" &&
        r.reason === "LOCK_LIMIT" &&
        !r.limit
      : r.reason !== "LOCK_LIMIT",
  );
export type DesktopTask = z.infer<typeof desktopTask>;
const memory = z.strictObject({
  known: z.boolean(),
  physical: count,
  available: count,
  commitLimit: count,
  commitFree: count,
  processFree: count,
});
const usage = z.strictObject({
  known: z.boolean(),
  processes: count,
  workingSet: count,
  private: count,
  peakCommit: count,
  cpuMs: count,
});
export const desktopSnapshot = z.strictObject({
  protocol: z.literal("asksolver.desktop/1"),
  nativeImport: z.literal(true).optional(),
  adapters: z
    .array(z.enum(["amd", "intel", "nvidia"]))
    .max(3)
    .optional(),
  connected: z.boolean(),
  history: z.enum(["ready", "backup", "offline"]),
  tasks: z.array(desktopTask).max(80),
  memory,
  usage,
  headroom: z
    .strictObject({
      bytes: count,
      limiting: z.enum(["ram", "commit", "process-commit", "job-commit"]),
      heldRAM: count,
      heldCommit: count,
      threads: count.positive(),
      freeThreads: count,
      jobFree: count.optional(),
      workerLimit: count.optional(),
    })
    .refine((h) => h.freeThreads <= h.threads)
    .optional(),
});
export type DesktopSnapshot = z.infer<typeof desktopSnapshot>;

const component = z.union([z.literal(""), z.string().regex(/^[a-f0-9]{40}$/)]);
export const desktopDiagnostic = z.strictObject({
  version: z
    .string()
    .regex(/^(?:\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[a-zA-Z0-9.]{1,24})?)?$/),
  product: component,
  core: component,
  compact: z.string().regex(/^(?:[a-f0-9]{64})?$/),
  cpuFiles: z.boolean(),
  gpuFiles: z.boolean(),
  logicalCpu: count,
  avx2: z.boolean(),
  writable: z.boolean(),
  diskFree: count.nullable(),
  cuda: count,
  gpu: z
    .array(
      z
        .strictObject({
          model: z.string().max(80),
          driver: z.string().regex(/^\d{1,6}(?:\.\d{1,6}){1,3}$/),
          totalMiB: count,
          freeMiB: count,
        })
        .refine((v) => v.freeMiB <= v.totalMiB),
    )
    .max(8),
});
export type DesktopDiagnostic = z.infer<typeof desktopDiagnostic>;

const reportable = new Set([
  "ram",
  "commit",
  "process-commit",
  "job-commit",
  "ceiling",
  "reservation",
  "vram",
  "disk",
  "cpu",
  "POLICY_VALUE_EVICTED",
  "sample",
  "capacity",
  "dependency",
  "restart",
  "worker",
  "protected",
  "offline",
  "LOCK_LIMIT",
  "LOCK_INVALID",
  "LOCK_UNAVAILABLE",
  "REFERENCE_REQUIRED",
  "STALE_PREVIEW",
  "VALUE_RESOURCE_LIMIT",
  "VALUE_LIMIT_WORKSPACE",
  "VALUE_LIMIT_GROUP_CELLS",
  "VALUE_LIMIT_TOTAL_CELLS",
  "VALUE_LIMIT_FRONTIER",
  "VALUE_LIMIT_HOST",
  "VALUE_LIMIT_RESULT",
  "VALUE_ALLOCATION_FAILED",
  "VALUE_HOST_SAMPLE_FAILED",
  "VALUE_READ_FAILED",
  "POLICY_VALUE_TIMEOUT",
  "POLICY_VALUE_RESOURCE_LIMIT",
  "POLICY_VALUE_UNAVAILABLE",
  "POLICY_VALUE_CANCELLED",
  "BUSY",
  "INFORMATION_RESTRICTED",
  "OFFLINE_ARCHIVE_INVALID",
  "ARCHIVE_CHANGED",
  "STORAGE_FULL",
  "STORAGE_SAMPLE_FAILED",
  "INVALID_INPUT",
  "CUDA_PREFLIGHT_WORKER_REJECTED",
  "CUDA_DRIVER_UNAVAILABLE",
  "UPDATE_INVALID",
  "UPDATE_STORAGE",
  "UPDATE_DOWNLOAD",
]);

// Export by construction. No paths, study identifiers, task IDs, prompts,
// environment, timestamps, hardware identifiers or unfiltered error text.
export function redactedDiagnostic(
  input: DesktopSnapshot,
  report: DesktopDiagnostic,
) {
  const {
    memory: m,
    headroom: h,
    usage,
    history,
    tasks,
    connected,
  } = desktopSnapshot.parse(input);
  const d = desktopDiagnostic.parse(report);
  const mib = (n: number) => Math.round(n / 1048576);
  return {
    protocol: "asksolver.diagnostic/1",
    version: d.version,
    product: d.product,
    core: d.core,
    compact: d.compact,
    connected,
    history,
    cpuFiles: d.cpuFiles,
    gpuFiles: d.gpuFiles,
    logicalCpu: d.logicalCpu,
    avx2: d.avx2,
    writable: d.writable,
    diskFreeGiB: d.diskFree === null ? null : Math.floor(d.diskFree / 2 ** 30),
    cudaDriverAPI: d.cuda || null,
    devices: d.gpu.map(({ driver, totalMiB, freeMiB }) => ({
      driver,
      totalMiB,
      freeMiB,
    })),
    memoryMiB: m.known
      ? {
          physical: mib(m.physical),
          available: mib(m.available),
          commitLimit: mib(m.commitLimit),
          commitFree: mib(m.commitFree),
          processFree: mib(m.processFree),
        }
      : null,
    scheduler:
      m.known && h
        ? {
            allocatableMiB: mib(h.bytes),
            limiting: h.limiting,
            pendingRamMiB: mib(h.heldRAM),
            pendingCommitMiB: mib(h.heldCommit),
            threads: h.threads,
            freeThreads: h.freeThreads,
            jobFreeMiB: h.jobFree === undefined ? undefined : mib(h.jobFree),
            processCapMiB:
              h.workerLimit === undefined ? undefined : mib(h.workerLimit),
          }
        : undefined,
    application: usage.known
      ? {
          workingSetMiB: mib(usage.workingSet),
          privateMiB: mib(usage.private),
          peakCommitMiB: mib(usage.peakCommit),
          processes: usage.processes,
          cpuMs: usage.cpuMs,
        }
      : null,
    recent: tasks
      .filter((t) => t.status !== "succeeded")
      .slice(0, 15)
      .map((t) => ({
        kind: t.kind,
        status: t.status,
        reason: t.reason && reportable.has(t.reason) ? t.reason : undefined,
        limit: t.reason && reportable.has(t.reason) ? t.limit : undefined,
        limitDetail: t.limitDetail,
        elapsedMs: t.updatedAt - t.queuedAt,
      })),
  };
}
