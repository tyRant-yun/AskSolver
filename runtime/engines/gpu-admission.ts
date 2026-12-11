/** Experimental CUDA admission policy; not wired to the default CPU worker. */
export type MemorySnapshot = Readonly<{
  freeBytes: number;
  reserveBytes: number;
  jobLimitBytes: number;
}>;

export type EngineFootprint = Readonly<{
  /** Extra peak on top of memory already used at the time of the snapshot. */
  incrementalPeakBytes: number;
  /** Full peak charged to this job, including buffers it may reuse. */
  jobPeakBytes: number;
}>;

type FootprintCheck = "fits" | "insufficient" | "unknown";

export function checkMemory(
  footprint: EngineFootprint | null,
  memory: MemorySnapshot | null,
): FootprintCheck {
  if (!footprint || !memory) return "unknown";
  const { incrementalPeakBytes, jobPeakBytes } = footprint;
  const { freeBytes, reserveBytes, jobLimitBytes } = memory;
  if (
    ![incrementalPeakBytes, jobPeakBytes, freeBytes, reserveBytes, jobLimitBytes]
      .every((x) => Number.isSafeInteger(x) && x >= 0) ||
    jobPeakBytes === 0 || incrementalPeakBytes > jobPeakBytes
  ) return "unknown";
  return freeBytes >= reserveBytes &&
    incrementalPeakBytes <= freeBytes - reserveBytes &&
    jobPeakBytes <= jobLimitBytes ? "fits" : "insufficient";
}

type CpuReason =
  | "cuda-unavailable"
  | "cuda-unsupported-tree"
  | "cuda-vram-insufficient"
  | "cuda-vram-unknown"
  | "cuda-host-memory-insufficient"
  | "cuda-host-memory-unknown"
  | "cpu-faster-or-unproven";

export function chooseSolveBackend(input: {
  cudaAvailable: boolean;
  exactCudaTree: boolean;
  cudaAdvantageMeasured: boolean;
  vram: FootprintCheck;
  cudaHostRam: FootprintCheck;
  cpuRam: FootprintCheck;
}):
  | { backend: "cuda" }
  | { backend: "cpu"; reason: CpuReason }
  | { backend: "blocked"; reason: CpuReason; cpuRam: Exclude<FootprintCheck, "fits"> } {
  let reason: CpuReason;
  if (!input.cudaAvailable) reason = "cuda-unavailable";
  else if (!input.exactCudaTree) reason = "cuda-unsupported-tree";
  else if (input.vram === "insufficient") reason = "cuda-vram-insufficient";
  else if (input.vram === "unknown") reason = "cuda-vram-unknown";
  else if (input.cudaHostRam === "insufficient")
    reason = "cuda-host-memory-insufficient";
  else if (input.cudaHostRam === "unknown") reason = "cuda-host-memory-unknown";
  else if (!input.cudaAdvantageMeasured) reason = "cpu-faster-or-unproven";
  else return { backend: "cuda" };
  if (input.cpuRam === "fits") return { backend: "cpu", reason };
  return { backend: "blocked", reason, cpuRam: input.cpuRam };
}

/** Caller owns the immutable spec, attempt IDs, cleanup and absolute deadline. */
export function decideCpuFallback(input: {
  failure: "cuda-out-of-memory" | "cancelled" | "other";
  cpuAlreadyAttempted: boolean;
  cancelRequested: boolean;
  validResultPublished: boolean;
  gpuReleased: boolean;
  cpuRamAfterRelease: FootprintCheck;
  remainingMs: number;
}):
  | { action: "retry-cpu"; budgetMs: number }
  | { action: "wait-for-gpu-release" }
  | { action: "stop"; reason: "not-retryable" | "budget-exhausted" | "cpu-ram-insufficient" | "cpu-ram-unknown" } {
  if (
    input.failure !== "cuda-out-of-memory" ||
    input.cpuAlreadyAttempted || input.cancelRequested || input.validResultPublished
  ) return { action: "stop", reason: "not-retryable" };
  if (!Number.isSafeInteger(input.remainingMs) || input.remainingMs <= 0)
    return { action: "stop", reason: "budget-exhausted" };
  if (!input.gpuReleased) return { action: "wait-for-gpu-release" };
  if (input.cpuRamAfterRelease !== "fits")
    return {
      action: "stop",
      reason: input.cpuRamAfterRelease === "unknown"
        ? "cpu-ram-unknown"
        : "cpu-ram-insufficient",
    };
  return { action: "retry-cpu", budgetMs: input.remainingMs };
}
