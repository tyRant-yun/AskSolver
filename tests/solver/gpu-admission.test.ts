import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkMemory,
  chooseSolveBackend,
  decideCpuFallback,
} from "../../runtime/engines/gpu-admission.ts";

const memory = { freeBytes: 1000, reserveBytes: 200, jobLimitBytes: 1200 };
test("reserve headroom with live free memory, without double-counting existing buffers", () => {
  assert.equal(checkMemory({ incrementalPeakBytes: 800, jobPeakBytes: 1000 }, memory), "fits");
  assert.equal(checkMemory({ incrementalPeakBytes: 801, jobPeakBytes: 1000 }, memory), "insufficient");
  assert.equal(checkMemory({ incrementalPeakBytes: 800, jobPeakBytes: 1201 }, memory), "insufficient");
  assert.equal(checkMemory({ incrementalPeakBytes: 0, jobPeakBytes: 1000 }, memory), "fits");
  assert.equal(checkMemory({ incrementalPeakBytes: 0, jobPeakBytes: 1000 },
    { ...memory, freeBytes: 199 }), "insufficient");
  assert.equal(checkMemory({ incrementalPeakBytes: 20, jobPeakBytes: 10 }, memory), "unknown");
  assert.equal(checkMemory({ incrementalPeakBytes: NaN, jobPeakBytes: 10 }, memory), "unknown");
  assert.equal(checkMemory(null, memory), "unknown");
});

const fit = {
  cudaAvailable: true,
  exactCudaTree: true,
  cudaAdvantageMeasured: true,
  vram: "fits",
  cudaHostRam: "fits",
  cpuRam: "fits",
} as const;
test("route the requested exact tree without reducing memory demand implicitly", () => {
  assert.deepEqual(chooseSolveBackend(fit), { backend: "cuda" });
  assert.deepEqual(chooseSolveBackend({ ...fit, vram: "insufficient" }),
    { backend: "cpu", reason: "cuda-vram-insufficient" });
  assert.deepEqual(chooseSolveBackend({ ...fit, vram: "unknown", cpuRam: "unknown" }),
    { backend: "blocked", reason: "cuda-vram-unknown", cpuRam: "unknown" });
  assert.deepEqual(chooseSolveBackend({ ...fit, vram: "insufficient", cpuRam: "insufficient" }),
    { backend: "blocked", reason: "cuda-vram-insufficient", cpuRam: "insufficient" });
  assert.deepEqual(chooseSolveBackend({ ...fit, exactCudaTree: false }),
    { backend: "cpu", reason: "cuda-unsupported-tree" });
  assert.deepEqual(chooseSolveBackend({ ...fit, cudaHostRam: "insufficient" }),
    { backend: "cpu", reason: "cuda-host-memory-insufficient" });
  assert.deepEqual(chooseSolveBackend({ ...fit, cudaAdvantageMeasured: false }),
    { backend: "cpu", reason: "cpu-faster-or-unproven" });
});

const oom = {
  failure: "cuda-out-of-memory",
  cpuAlreadyAttempted: false,
  cancelRequested: false,
  validResultPublished: false,
  gpuReleased: true,
  cpuRamAfterRelease: "fits",
  remainingMs: 4_500,
} as const;
test("retry typed OOM once after cleanup, under the original deadline", () => {
  assert.deepEqual(decideCpuFallback({ ...oom, gpuReleased: false }),
    { action: "wait-for-gpu-release" });
  assert.deepEqual(decideCpuFallback(oom),
    { action: "retry-cpu", budgetMs: 4_500 });
  assert.deepEqual(decideCpuFallback({ ...oom, remainingMs: 0, gpuReleased: false }),
    { action: "stop", reason: "budget-exhausted" });
  assert.deepEqual(decideCpuFallback({ ...oom, cpuRamAfterRelease: "insufficient" }),
    { action: "stop", reason: "cpu-ram-insufficient" });
  assert.deepEqual(decideCpuFallback({ ...oom, cpuRamAfterRelease: "unknown" }),
    { action: "stop", reason: "cpu-ram-unknown" });
});

test("never replay user cancellation, generic errors, completed results or repeat attempts", () => {
  for (const input of [
    { ...oom, failure: "cancelled" } as const,
    { ...oom, failure: "other" } as const,
    { ...oom, cancelRequested: true },
    { ...oom, cpuAlreadyAttempted: true },
    { ...oom, validResultPublished: true },
  ]) assert.deepEqual(decideCpuFallback(input), { action: "stop", reason: "not-retryable" });
});
