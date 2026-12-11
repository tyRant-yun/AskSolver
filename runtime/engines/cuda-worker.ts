import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { spawnSync } from "node:child_process";
import { z } from "zod";
import { checkMemory } from "./gpu-admission.ts";
import { sampleHostMemory } from "./host-memory.ts";

const MiB = 1024 ** 2;

export type CudaWorker = Readonly<{
  python: string;
  script: string;
  verifier: string;
  implementation: string;
}>;

export function cudaWorkerFromEnvironment(): CudaWorker | undefined {
  // No detection or dependency loading on the standard CPU path.
  if (process.env.RIVERLINE_EXPERIMENTAL_CUDA !== "1") return undefined;
  const python = process.env.RIVERLINE_CUDA_PYTHON;
  const script = process.env.RIVERLINE_CUDA_WORKER;
  const verifier = process.env.RIVERLINE_CUDA_VERIFIER;
  if (
    !python ||
    !script ||
    !verifier ||
    ![python, script, verifier].every(
      (path) => isAbsolute(path) && existsSync(path),
    )
  )
    return undefined;
  const implementation = join(dirname(script), "solver-gpu-dcfr.py");
  if (!existsSync(implementation)) return undefined;
  return { python, script, verifier, implementation };
}

const size = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const probeSchema = z.object({
  ok: z.literal(true),
  inputSha256: z.string().length(64),
  estimatedGpuBufferBytes: size,
  estimatedHostGameBytes: size,
  gpuAvailable: z.literal(true),
  device: z.object({
    availableBytes: size,
    totalBytes: size,
    reserveBytes: size,
  }),
});

export function checkCudaWorker(
  worker: CudaWorker,
  cpu: string,
  fixedInput: string,
  hash: string,
  modelLimitBytes: number,
  timeout: number,
) {
  const rejected = {
    useCuda: false as const,
    reason: "CUDA 未通过该树的预检，使用 CPU",
  };
  const probe = spawnSync(
    worker.python,
    [worker.script, "preflight", fixedInput, "--cpu", cpu],
    {
      encoding: "utf8",
      timeout,
      maxBuffer: 65_536,
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: "1" },
    },
  );
  if (probe.status !== 0) {
    try {
      const failed = JSON.parse(probe.stdout);
      if (failed.ok === false && failed.code === "gpu-out-of-memory")
        return {
          useCuda: false as const,
          reason: "显存不足，已按原树转用 CPU",
        };
    } catch {}
    return rejected;
  }
  try {
    const p = probeSchema.parse(JSON.parse(probe.stdout));
    if (p.inputSha256 !== hash || p.device.availableBytes > p.device.totalBytes)
      return rejected;
    const ram = sampleHostMemory();
    const hostPeak = Math.ceil(1.5 * p.estimatedHostGameBytes) + 512 * MiB;
    const devicePeak = Math.ceil(1.25 * p.estimatedGpuBufferBytes);
    const vram = checkMemory(
      { incrementalPeakBytes: devicePeak, jobPeakBytes: devicePeak },
      {
        freeBytes: p.device.availableBytes,
        reserveBytes: Math.max(256 * MiB, p.device.reserveBytes),
        jobLimitBytes: p.device.totalBytes,
      },
    );
    const host = checkMemory(
      { incrementalPeakBytes: hostPeak, jobPeakBytes: hostPeak },
      {
        freeBytes: ram.availableBytes,
        reserveBytes: Math.max(512 * MiB, Math.ceil(ram.totalBytes / 10)),
        jobLimitBytes: modelLimitBytes,
      },
    );
    if (vram !== "fits")
      return {
        useCuda: false as const,
        reason: "显存不足或无法确认可用显存，使用 CPU",
      };
    if (host !== "fits")
      return {
        useCuda: false as const,
        reason: "CUDA 所需系统内存不足或未知，使用 CPU",
      };
    return { useCuda: true as const };
  } catch {
    return rejected;
  }
}
