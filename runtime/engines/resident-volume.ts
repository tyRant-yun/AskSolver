import type { GpuResource } from "../../contracts/solver/gpu-preflight.ts";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";
import type { StorageTargetCapability } from "../../contracts/solver/storage-target.ts";
import { workspaceSpace } from "../desktop-storage.ts";
import { M, cap } from "../analysis/managed-studies.ts";

type Producer = { sourceCommit?: string; storageTargets?: StorageTargetCapability };
type Volume = ReturnType<typeof workspaceSpace>;

export function adaptiveLibrary(host?: Producer) {
  return host?.sourceCommit === mainlineWorkerSource &&
    host.storageTargets?.sourceCommit === host.sourceCommit &&
    host.storageTargets.libraryBudget === "workspace-bytes/1";
}

const maxStudyMiB = 1_000_000; // Existing native CLI integer contract.
export function nativeVolume(
  space: Volume,
  host: Producer | undefined,
  requiredBytes: number,
  stagingBytes = 0,
  native = false,
) {
  const { usedBytes, availableBytes, libraryBytes } = space;
  if (![requiredBytes, stagingBytes, usedBytes, availableBytes, libraryBytes].every(n => Number.isSafeInteger(n) && n >= 0) ||
      requiredBytes < stagingBytes || usedBytes + availableBytes !== libraryBytes)
    throw Error("STORAGE_SAMPLE_FAILED");
  const adaptive = adaptiveLibrary(host);
  const quota = adaptive ? availableBytes : Math.max(0, cap - usedBytes);
  const remaining = Math.min(availableBytes, quota);
  // The byte quota is exact even for sub-MiB headroom. Ceil only the
  // redundant integer MiB argument, never the actual grant or the estimate.
  const studyRoom = Math.max(0, remaining - stagingBytes);
  const limitMiB = Math.min(maxStudyMiB, Math.ceil(studyRoom / M));
  const resources: GpuResource[] = [
    { kind: "disk", requiredBytes, availableBytes },
    { kind: "library", requiredBytes, availableBytes: quota },
  ];
  if (native && requiredBytes - stagingBytes > maxStudyMiB * M)
    resources.push({kind:"encoding",requiredBytes:requiredBytes-stagingBytes,availableBytes:maxStudyMiB*M});
  return { resources, limitMiB, libraryBytes: adaptive ? libraryBytes : undefined };
}

export function residentVolume(
  library: string, host: Producer | undefined, requiredBytes: number, stagingBytes = 0, native = false,
) {
  return nativeVolume(workspaceSpace(library), host, requiredBytes, stagingBytes, native);
}
