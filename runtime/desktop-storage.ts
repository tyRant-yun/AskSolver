import { statfsSync } from "node:fs";
import { managedLibraryBytes } from "./analysis/managed-studies.ts";

const MiB = 2 ** 20;
const safe = Number.MAX_SAFE_INTEGER;

function unavailable(): never {
  throw Object.assign(Error("STORAGE_SAMPLE_FAILED"), {
    code: "STORAGE_SAMPLE_FAILED",
  });
}

/** All fields are integral bytes on one workspace volume. Free space has
 * already paid for retained archives, pending uploads and frozen sources. */
export function workspaceCapacity(
  usedBytes: number,
  freeBytes: number,
  maxLibraryBytes = safe,
) {
  for (const n of [usedBytes, freeBytes, maxLibraryBytes]) {
    if (!Number.isSafeInteger(n) || n < 0) unavailable();
  }
  // Match the host's disk margin. Both compare the same request with the
  // available space. Neither subtracts the other layer's allowance.
  const margin = Math.min(
    256 * MiB,
    Math.max(32 * MiB, Math.floor(freeBytes / 128)),
  );
  const availableBytes = Math.max(
    0,
    Math.min(freeBytes - margin, maxLibraryBytes - usedBytes),
  );
  return {
    freeBytes,
    availableBytes,
    usedBytes,
    libraryBytes: usedBytes + availableBytes,
  };
}

export function workspaceSpace(library: string, maxLibraryBytes?: number) {
  try {
    const usedBytes = managedLibraryBytes(library);
    const { bavail, bsize } = statfsSync(library, { bigint: true });
    if (bavail < 0n || bsize <= 0n) unavailable();
    const free = bavail * bsize;
    return workspaceCapacity(
      usedBytes,
      free > BigInt(safe) ? safe : Number(free),
      maxLibraryBytes,
    );
  } catch {
    // Never expose workspace paths, or infer zero usage from a failed walk.
    return unavailable();
  }
}
