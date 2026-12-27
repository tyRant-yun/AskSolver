import { randomBytes } from "node:crypto";
import {
  recentFrame,
  recentCommand,
  type RecentCommand,
  type RecentFrame,
} from "../contracts/desktop-workspace.ts";
import type { Duplex } from "node:stream";
import { z } from "zod";
import {
  lockLimitDetail,
  type LockLimitDetail,
} from "../contracts/solver/lock-budget.ts";
import { taskKind, taskPriority } from "../contracts/desktop-platform.ts";

export const schedulingProtocol = "asksolver-scheduler/1";
type Result = {
  status: "failed" | "cancelled" | "succeeded";
  reason?: string;
  limitDetail?: LockLimitDetail;
};
const bytes = z.number().int().nonnegative().safe();
const threadCount = z.number().int().min(1).max(65535);
const demand = z.strictObject({
  minBytes: bytes,
  maxBytes: bytes.optional(),
  cpuThreads: threadCount.optional(),
  diskBytes: bytes.optional(),
  claimDisk: z.boolean().optional(),
  vramBytes: bytes.optional(),
  deviceIndex: z.number().int().min(0).max(255).optional(),
});
const allocation = z.strictObject({
  memoryBytes: bytes,
  cpuThreads: threadCount,
  diskBytes: bytes.optional(),
  vramBytes: bytes.optional(),
});
const resourceType = z.enum([
  "ram",
  "commit",
  "process-commit",
  "job-commit",
  "sample",
  "reservation",
  "ceiling",
  "disk",
  "vram",
  "cpu",
]);
const cpuPeak = z.strictObject({
  memoryBytes: bytes.positive(),
  cpuThreads: threadCount,
  diskBytes: bytes.positive(),
});
export type CpuPeak = z.infer<typeof cpuPeak>;
export type DesktopBudget = z.infer<typeof demand>;
export type DesktopGrant = Readonly<z.infer<typeof allocation>> & {
  /** Bind one newly spawned, dedicated worker. The PID never enters durable history. */
  track: (pid: number | undefined) => void;
  confirmCPU?: (peak: CpuPeak) => void;
  /** Only a dedicated full verification may renew its idle deadline. */
  watchRead?: (wake?: () => void) => void;
  /** Only a granted import may bind the native selection to its new, empty file. */
  upload?: (
    token: string,
    file: string,
    identity: { dev: string; ino: string },
  ) => Promise<void>;
};

export class DesktopResourceError extends Error {
  readonly code = "RESOURCE_LIMIT";
  constructor(
    readonly resource: z.infer<typeof resourceType>,
    readonly required: number,
    readonly available: number,
  ) {
    super("RESOURCE_LIMIT");
    this.name = "DesktopResourceError";
  }
}
export type Plan<T> = {
  kind: z.infer<typeof taskKind>;
  priority: z.infer<typeof taskPriority>;
  reserveBytes?: number;
  /** Total incremental demand, including the reader. Exclusive with reserveBytes. */
  budget?: DesktopBudget;
  signal?: AbortSignal;
  interruptible?: boolean;
  // Only domain-authorized reads can join. This key never leaves Node.
  share?: string;
  after?: string;
  outcome?: (value: T) => Result;
};
type Pending = {
  started: boolean;
  copying?: (ok: boolean) => void;
  reading?: () => void;
  abort: AbortController;
  start: (grant?: z.infer<typeof allocation>) => void;
  reject: (error: Error) => void;
};
type Shared = {
  controller: AbortController;
  watchers: number;
  result: Promise<unknown>;
};
const event = z.union([
  recentFrame,
  z.strictObject({ id: z.literal(""), action: z.literal("trim") }),
  z.strictObject({
    id: z.string().regex(/^[0-9a-f]{32}$/),
    action: z.enum([
      "start",
      "abort",
      "refuse",
      "trim",
      "verify-read",
      "uploaded",
      "upload-failed",
    ]),
    reason: z.string().max(60).optional(),
    grant: allocation.optional(),
    required: bytes.optional(),
    available: bytes.optional(),
  }),
]);
function message(code: string) {
  return Object.assign(Error(code), { code });
}
function cancelled() {
  return new DOMException("Operation cancelled", "AbortError");
}
function refused(reason?: string) {
  switch (reason) {
    case "cancelled":
      return cancelled();
    case "commit":
    case "process-commit":
      return message("DESKTOP_COMMIT_LIMIT");
    case "ram":
      return message("DESKTOP_RAM_LIMIT");
    case "sample":
      return message("DESKTOP_MEMORY_UNKNOWN");
    case "STORAGE_SAMPLE_FAILED":
      return message("STORAGE_SAMPLE_FAILED");
    case "capacity":
      return message("BUSY");
    default:
      return message("PLATFORM_UNAVAILABLE");
  }
}
function safeCode(value: unknown) {
  return typeof value === "string" && /^[A-Z][A-Z0-9_]{1,63}$/.test(value)
    ? value
    : "worker";
}
function classify(e: unknown, kind: Plan<unknown>["kind"]): Result {
  const err = e as {
    name?: string;
    reason?: unknown;
    limitDetail?: unknown;
    code?: unknown;
    message?: unknown;
  } | null;
  if (
    err?.name === "AbortError" ||
    err?.code === "POLICY_VALUE_CANCELLED" ||
    err?.message === "cancelled" ||
    err?.message === "CUDA_CANCELLED"
  )
    return { status: "cancelled" };
  if (kind === "node-lock" && err?.code === "RESOURCE_LIMIT") {
    const detail = lockLimitDetail.safeParse(err.limitDetail);
    if (detail.success)
      return {
        status: "failed",
        reason: "LOCK_LIMIT",
        limitDetail: detail.data,
      };
  }
  const native =
    typeof err?.message === "string" && /^CUDA_[A-Z_]+$/.test(err.message)
      ? err.message
      : undefined;
  return {
    status: "failed",
    reason: safeCode(err?.reason ?? err?.code ?? native),
  };
}

// A single authenticated duplex owned by the Go host. Never redispatch work
// after stream loss. Queue admission and worker completion are separate events.
export class DesktopPlatform {
  private wire?: Duplex;
  private ended = false;
  private readonly startup = new Set<() => void>();
  private readonly shortcuts = new Map<string, (frame?: RecentFrame) => void>();
  private readonly pending = new Map<string, Pending>();
  private readonly shared = new Map<string, Shared>();

  constructor(private readonly trim?: () => void) {}

  attach(wire: Duplex) {
    if (this.ended || this.wire) return false;
    this.wire = wire;
    for (const wake of this.startup) wake();
    let tail = "";
    wire.on("error", () => this.close());
    wire.once("close", () => this.close());
    wire.once("end", () => this.close());
    // Node's HTTP socket forbids setEncoding even after an upgrade. Host
    // events are ASCII-only JSON. Preserve byte boundaries across reads.
    wire.on("data", (part: Buffer) => {
      tail += part.toString("latin1");
      let split;
      while ((split = tail.indexOf("\n")) !== -1) {
        if (split > 2048) return this.close();
        let parsed;
        try {
          parsed = event.parse(JSON.parse(tail.slice(0, split)));
        } catch {
          return this.close();
        }
        tail = tail.slice(split + 1);
        if (parsed.action === "recent") {
          this.shortcuts.get(parsed.id)?.(parsed);
          continue;
        }
        if (split > 512) return this.close();
        // Reclamation belongs to the locked workspace. Readers can outlive
        // the request that populated them, including across a sleep/resume.
        if (parsed.action === "trim") {
          this.trim?.();
          continue;
        }
        const task = this.pending.get(parsed.id);
        if (!task) continue; // A late cancellation may cross completion on the pipe.
        if (parsed.action === "verify-read") {
          task.reading?.();
          continue;
        }
        if (parsed.action === "uploaded" || parsed.action === "upload-failed") {
          if (!task.started || !task.copying) return this.close();
          const settle = task.copying;
          task.copying = undefined;
          settle(parsed.action === "uploaded");
          continue;
        }
        if (parsed.action === "abort") {
          task.abort.abort();
          continue;
        }
        if (task.started) return this.close();
        if (parsed.action === "start") {
          task.started = true;
          task.start(parsed.grant);
        } else {
          this.pending.delete(parsed.id);
          const kind = resourceType.safeParse(parsed.reason);
          task.reject(
            kind.success &&
              parsed.required !== undefined &&
              parsed.available !== undefined
              ? new DesktopResourceError(
                  kind.data,
                  parsed.required,
                  parsed.available,
                )
              : refused(parsed.reason),
          );
        }
      }
      if (tail.length > 2048) this.close();
    });
    return true;
  }

  close() {
    if (this.ended) return;
    this.ended = true;
    for (const wake of this.startup) wake();
    this.wire?.destroy();
    for (const done of this.shortcuts.values()) done();
    for (const item of this.pending.values()) {
      item.copying?.(false);
      if (item.started) item.abort.abort();
      else item.reject(message("PLATFORM_UNAVAILABLE"));
    }
    this.pending.clear();
    this.shared.clear();
  }

  private send(input: object) {
    if (this.wire && !this.ended && !this.wire.destroyed)
      this.wire.write(JSON.stringify(input) + "\n");
  }

  /** Only use after a successful, current study response. A visit never blocks navigation. */
  visit(digest: string) {
    if (!/^[a-f0-9]{64}$/.test(digest)) return;
    this.send({ op: "visit", id: randomBytes(16).toString("hex"), digest });
  }

  async recent(
    input: RecentCommand,
    signal?: AbortSignal,
  ): Promise<RecentFrame> {
    signal?.throwIfAborted();
    const command = recentCommand.parse(input);
    if (!this.wire || this.wire.destroyed || this.ended)
      throw message("PLATFORM_UNAVAILABLE");
    if (this.shortcuts.size >= 4) throw message("BUSY");
    const id = randomBytes(16).toString("hex");
    return new Promise<RecentFrame>((resolve, reject) => {
      const done = (frame?: RecentFrame) => {
        clearTimeout(timer);
        this.shortcuts.delete(id);
        signal?.removeEventListener("abort", stop);
        if (frame) resolve(frame);
        else
          reject(
            signal?.aborted ? cancelled() : message("PLATFORM_UNAVAILABLE"),
          );
      };
      const stop = () => done();
      const timer = setTimeout(stop, 4000);
      timer.unref();
      signal?.addEventListener("abort", stop, { once: true });
      this.shortcuts.set(id, done);
      this.send({
        id,
        ...(command.op === "list" ? { op: "recent" } : command),
      });
    });
  }

  async run<T>(
    plan: Plan<T>,
    execute: (signal: AbortSignal, grant: DesktopGrant) => Promise<T>,
  ): Promise<T> {
    plan.signal?.throwIfAborted();
    if (
      plan.kind === "node-lock" &&
      plan.budget === undefined &&
      plan.reserveBytes !== undefined
    ) {
      const { reserveBytes, ...rest } = plan;
      plan = {
        ...rest,
        budget: { minBytes: reserveBytes, maxBytes: reserveBytes },
      };
    }
    if (plan.budget !== undefined) {
      const b = demand.safeParse(plan.budget);
      if (
        !b.success ||
        plan.reserveBytes !== undefined ||
        (b.data.claimDisk &&
          (plan.kind !== "cpu" || !b.data.diskBytes || !!b.data.vramBytes)) ||
        !!b.data.vramBytes !== (b.data.deviceIndex !== undefined)
      )
        throw message("INVALID_INPUT");
      plan = { ...plan, budget: b.data };
    }
    if (!plan.share) return this.dispatch(plan, execute);
    if (!["policy", "equity", "values"].includes(plan.kind))
      throw message("INVALID_INPUT");
    const key = JSON.stringify([
      plan.kind,
      plan.share,
      plan.priority,
      plan.reserveBytes,
      plan.budget,
      plan.after,
    ]);
    let owner = this.shared.get(key);
    if (!owner || owner.controller.signal.aborted) {
      const controller = new AbortController();
      const result = this.dispatch(
        { ...plan, signal: controller.signal },
        execute,
      );
      owner = { controller, result, watchers: 0 };
      this.shared.set(key, owner);
      const clear = () => {
        if (this.shared.get(key) === owner) this.shared.delete(key);
      };
      void result.then(clear, clear);
    }
    const group = owner;
    group.watchers++;
    const { signal } = plan;
    return new Promise<T>((resolve, reject) => {
      const abort = () => reject(cancelled());
      signal?.addEventListener("abort", abort, { once: true });
      void (group.result as Promise<T>)
        .then(resolve, reject)
        .finally(() => signal?.removeEventListener("abort", abort));
    }).finally(() => {
      if (--group.watchers === 0 && this.shared.get(key) === group)
        group.controller.abort();
    });
  }

  private async dispatch<T>(
    plan: Plan<T>,
    execute: (signal: AbortSignal, grant: DesktopGrant) => Promise<T>,
  ): Promise<T> {
    // Domain journals may resume a previously queued request while Node
    // is starting, before the Go host can authenticate the upgrade.
    if (!this.wire && !this.ended) {
      if (this.startup.size >= 32) throw message("BUSY");
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          this.startup.delete(wake);
          plan.signal?.removeEventListener("abort", wake);
          resolve();
        };
        const timer = setTimeout(wake, 5000);
        timer.unref();
        this.startup.add(wake);
        plan.signal?.addEventListener("abort", wake, { once: true });
      });
      plan.signal?.throwIfAborted();
    }
    if (!this.wire || this.ended || this.wire.destroyed)
      throw message("PLATFORM_UNAVAILABLE");
    if (this.pending.size >= 32) throw message("BUSY");
    const id = randomBytes(16).toString("hex"),
      abort = new AbortController();
    const {
      signal,
      kind,
      priority,
      reserveBytes = 0,
      interruptible = false,
      after,
    } = plan;
    const granted = new Promise<z.infer<typeof allocation> | undefined>(
      (start, reject) => {
        this.pending.set(id, { started: false, abort, start, reject });
      },
    );
    const stop = () => {
      const task = this.pending.get(id);
      if (!task) return;
      if (task.started && interruptible) abort.abort();
      this.send({ op: "cancel", id });
    };
    signal?.addEventListener("abort", stop, { once: true });
    this.send({
      op: "submit",
      id,
      budget: plan.budget,
      kind,
      priority,
      reserveBytes,
      interruptible,
      after,
    });
    let result: Result | undefined;
    try {
      const assigned = await granted;
      try {
        // Cancellation can race the start frame. Do not begin a withdrawn request.
        signal?.throwIfAborted();
        abort.signal.throwIfAborted();
        const request = plan.budget;
        if (
          request &&
          (!assigned ||
            assigned.memoryBytes < request.minBytes ||
            assigned.memoryBytes >
              (request.maxBytes ?? Number.MAX_SAFE_INTEGER) ||
            assigned.cpuThreads < (request.cpuThreads ?? 1) ||
            (assigned.diskBytes ?? 0) < (request.diskBytes ?? 0) ||
            (assigned.vramBytes ?? 0) < (request.vramBytes ?? 0))
        )
          throw message("PLATFORM_UNAVAILABLE");
        let tracked = false;
        let confirmed = false;
        const value = await execute(abort.signal, {
          ...(assigned ?? { memoryBytes: reserveBytes, cpuThreads: 1 }),
          ...(kind === "verify" && assigned?.diskBytes
            ? {
                watchRead: (wake?: () => void) => {
                  const task = this.pending.get(id);
                  if (task?.started) task.reading = wake;
                },
                upload: async (
                  token: string,
                  file: string,
                  { dev, ino }: { dev: string; ino: string },
                ) => {
                  abort.signal.throwIfAborted();
                  const task = this.pending.get(id);
                  if (!task?.started || confirmed || task.copying || this.ended)
                    throw message("PLATFORM_UNAVAILABLE");
                  confirmed = true;
                  // Keep the exclusive handle until Go acknowledges its final close,
                  // even when the user cancels during a blocked file read.
                  const copied = await new Promise<boolean>((resolve) => {
                    task.copying = resolve;
                    this.send({
                      op: "upload",
                      id,
                      upload: { token, file, dev, ino },
                    });
                  });
                  abort.signal.throwIfAborted();
                  if (!copied) throw message("UPLOAD_FAILED");
                },
              }
            : {}),
          ...(request?.claimDisk && assigned
            ? {
                confirmCPU: (peak: CpuPeak) => {
                  if (confirmed || !this.pending.has(id)) return;
                  const x = cpuPeak.safeParse(peak);
                  if (
                    !x.success ||
                    x.data.memoryBytes > assigned.memoryBytes ||
                    x.data.cpuThreads > assigned.cpuThreads ||
                    x.data.diskBytes > (assigned.diskBytes ?? 0)
                  )
                    return;
                  confirmed = true;
                  this.send({ op: "confirm-cpu", id, quote: x.data });
                },
              }
            : {}),
          track: (pid) => {
            if (
              !request ||
              tracked ||
              !this.pending.has(id) ||
              pid === undefined ||
              !Number.isSafeInteger(pid) ||
              pid <= 0 ||
              pid > 0xffffffff
            )
              return;
            tracked = true;
            this.send({ op: "track", id, pid });
          },
        });
        result = plan.outcome?.(value) ?? { status: "succeeded" };
        return value;
      } catch (error) {
        result = classify(error, kind);
        throw error;
      }
    } finally {
      signal?.removeEventListener("abort", stop);
      if (result)
        this.send({
          op: "finish",
          id,
          status: result.status,
          ...(result.reason ? { reason: safeCode(result.reason) } : {}),
          ...(result.limitDetail ? { limitDetail: result.limitDetail } : {}),
        });
      this.pending.delete(id);
    }
  }
}
