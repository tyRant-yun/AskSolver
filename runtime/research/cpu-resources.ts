// The compact worker and desktop scheduler share a free-form failure field.
// Only publish our own guidance for exact, known resource refusals.
const memory = "可用内存不足，请释放内存或等待其他任务结束后，用原方案重新预检。";
const disk = "磁盘空间不足，请检查研究库和临时目录所在磁盘，释放空间后重新预检。";
const storage = "研究库容量或磁盘空间不足，请检查研究库配额和可用空间后重新预检。";
const threads = "可用 CPU 线程不足，请核对线程上限或等待其他任务结束后重新预检。";

const worker = new Map([
  ["memory", memory],
  ["disk", disk],
  ["insufficient free disk", disk],
  ["storage-limit", storage],
  ["study, library or disk capacity exceeded during write", storage],
  ["library byte limit", "研究库容量不足，请检查研究库配额后重新预检。"],
  ["thread-limit", threads],
]);
const scheduler = new Map([
  ["ram", memory],
  ["reservation", memory],
  ["commit", "系统内存提交余量不足，请释放内存后重新预检。"],
  ["process-commit", "进程内存额度不足，请检查进程内存上限后重新预检。"],
  ["job-commit", "作业内存额度不足，请检查作业内存上限后重新预检。"],
  ["ceiling", "所需内存超过本次内存上限，请核对内存预算后重新预检。"],
  ["disk", disk],
  ["cpu", threads],
]);

export function cpuResourceMessage(event: { stage: string; message?: unknown }) {
  if (event.stage !== "failed" || typeof event.message !== "string") return;
  const reason = worker.get(event.message);
  if (reason) return reason;
  // desktop-import.resourceMessage serializes validated integer counters.
  const match = /^RESOURCE_LIMIT ([a-z-]+) ([1-9]\d{0,15}) (0|[1-9]\d{0,15})$/.exec(event.message);
  if (!match) return;
  const required = Number(match[2]), available = Number(match[3]);
  if (Number.isSafeInteger(required) && Number.isSafeInteger(available) && required > available)
    return scheduler.get(match[1]);
}

export const isCpuResourceMessage = (message: string) =>
  [...worker.values(), ...scheduler.values()].includes(message);
