import { freemem, totalmem } from "node:os";

const MiB = 1024 ** 2;
export type HostMemory = Readonly<{
  availableBytes: number;
  totalBytes: number;
}>;

export function sampleHostMemory(): HostMemory {
  return {
    availableBytes: Math.min(freemem(), process.availableMemory()),
    totalBytes: totalmem(),
  };
}

/** The native estimate describes engine storage, not total process RSS. */
export function assessCpuMemory(
  estimatedBytes: number,
  memoryLimitBytes: number,
  host: HostMemory = sampleHostMemory(),
) {
  const { availableBytes, totalBytes } = host;
  if (
    ![estimatedBytes, memoryLimitBytes, availableBytes, totalBytes].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    totalBytes === 0 ||
    memoryLimitBytes === 0 ||
    availableBytes > totalBytes
  )
    return {
      fits: false as const,
      reason: "无法读取可信的 CPU 内存预算，未启动解算。",
    };

  const systemReserveBytes = Math.max(512 * MiB, Math.ceil(totalBytes / 10));
  const engineOverheadBytes = Math.max(
    128 * MiB,
    Math.ceil(estimatedBytes / 4),
  );
  const hostWorkingBudgetBytes = Math.max(
    0,
    availableBytes - systemReserveBytes,
  );
  const details = {
    availableBytes,
    systemReserveBytes,
    engineOverheadBytes,
    hostWorkingBudgetBytes,
  };
  if (estimatedBytes > memoryLimitBytes)
    return {
      ...details,
      fits: false as const,
      reason: "引擎存储估算超过该模型的内存上限，未修改树。",
    };

  if (estimatedBytes + engineOverheadBytes > hostWorkingBudgetBytes) {
    const mib = (x: number) => (x / MiB).toFixed(0);
    return {
      ...details,
      fits: false as const,
      reason: `CPU 内存不足：含引擎余量需约 ${mib(estimatedBytes + engineOverheadBytes)} MiB，扣除系统预留后可用 ${mib(hostWorkingBudgetBytes)} MiB。可关闭其他程序，或自行调整树规模后重试。`,
    };
  }
  return { ...details, fits: true as const };
}
