import { freemem, totalmem } from "node:os";

const mib = 1_048_576;
// Match schema-8's independent CPU request ceiling; this is not host memory.
const schemaLimitMiB = 2_048;
const minimumReserveMiB = 512;
const minimumAdvisoryMiB = 128;

/** Volatile, conservative host estimate; not a Windows commit/Job Object guarantee. */
export type IndependentCpuBudget = {
  kind: "host-physical-advisory/1";
  availableMiB: number | null;
  reservedMiB: number;
  recommendedMiB: number | null;
  maximumMiB: number;
};

function validBytes(value: number | undefined): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0;
}

export function estimateIndependentCpuBudget(
  freeBytes: number,
  processAvailableBytes?: number,
): IndependentCpuBudget {
  const unavailable = (
    availableMiB: number | null,
    reservedMiB: number,
  ): IndependentCpuBudget => ({
    kind: "host-physical-advisory/1",
    availableMiB,
    reservedMiB,
    recommendedMiB: null,
    maximumMiB: 0,
  });
  if (!validBytes(freeBytes)) return unavailable(null, minimumReserveMiB);
  // libuv can report zero when the process-specific estimate cannot be obtained.
  // A stale/unavailable process estimate must never increase the physical reading.
  const conservativeBytes =
    validBytes(processAvailableBytes) && processAvailableBytes > 0
      ? Math.min(freeBytes, processAvailableBytes)
      : freeBytes;
  const availableMiB = Math.floor(conservativeBytes / mib);
  const reservedMiB = Math.max(minimumReserveMiB, Math.ceil(availableMiB / 4));
  const maximumMiB = Math.min(
    schemaLimitMiB,
    Math.max(0, availableMiB - reservedMiB),
  );
  if (maximumMiB < minimumAdvisoryMiB)
    return unavailable(availableMiB, reservedMiB);
  const recommendedMiB =
    maximumMiB >= 1_024 ? 512 : maximumMiB >= 512 ? 256 : 128;
  return {
    kind: "host-physical-advisory/1",
    availableMiB,
    reservedMiB,
    recommendedMiB,
    maximumMiB,
  };
}

export function readIndependentCpuBudget(): IndependentCpuBudget {
  let free = NaN;
  let available: number | undefined;
  try {
    const measured = freemem(),
      total = totalmem();
    if (
      validBytes(measured) &&
      validBytes(total) &&
      total > 0 &&
      measured <= total
    )
      free = measured;
  } catch {
    /* No reliable host reading. */
  }
  try {
    available = process.availableMemory?.();
  } catch {
    /* Optional process estimate. */
  }
  return estimateIndependentCpuBudget(free, available);
}
