import { createHash } from "node:crypto";
import { z } from "zod";
import type { DesktopBudget, CpuPeak } from "./desktop-platform.ts";
import type { workspaceSpace } from "./desktop-storage.ts";

const bytes = z.number().int().positive().safe();
const count = z.number().int().min(1).max(65535);
const checked = z.object({
  ram: bytes,
  disk: bytes,
  activeThreads: count,
  encoderWorkers: count.optional(),
  blocked: z.tuple([]),
});
const floor = 64 * 2 ** 20;
type ComputeInput = { name: string; threads: number; [field: string]: unknown };
function identity({ name: _, ...input }: ComputeInput) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

// Only a hint for the initial queue position. The pinned worker always
// preflights again under a fresh grant, including after a process restart.
export class CpuQuotes {
  private latest?: { key: string; peak: CpuPeak };
  request(action: string, input: ComputeInput): DesktopBudget {
    const known =
      action === "run" && this.latest?.key === identity(input)
        ? this.latest.peak
        : undefined;
    return {
      minBytes: known?.memoryBytes ?? floor,
      cpuThreads: known?.cpuThreads ?? input.threads,
      diskBytes: known?.diskBytes ?? 1,
      claimDisk: true,
    };
  }
  remember(
    input: ComputeInput,
    plan: unknown,
    recovery = false,
  ): CpuPeak | undefined {
    this.latest = undefined;
    const parsed = checked.safeParse(plan);
    if (!parsed.success) return;
    const p = parsed.data;
    const peak = {
      memoryBytes: Math.max(floor, p.ram),
      cpuThreads: Math.max(p.activeThreads, p.encoderWorkers ?? 1),
      diskBytes: p.disk,
    };
    if (peak.cpuThreads > input.threads) return;
    if (!recovery) this.latest = { key: identity(input), peak };
    return peak;
  }
}

export function cpuSpace(
  space: ReturnType<typeof workspaceSpace>,
  grant?: number,
) {
  return (
    space.usedBytes +
    Math.min(space.availableBytes, grant ?? space.availableBytes)
  );
}
