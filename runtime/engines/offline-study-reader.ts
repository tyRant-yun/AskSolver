import { spawn } from "node:child_process";
import type { Duplex, Writable } from "node:stream";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { standaloneMetricError } from "./policy-hybrid-reader.ts";
import { studyDigest, studyChance, studyChanceMenu, legacyChanceMenu, type StudyChanceMenu, studyNode, studyRange, storedStrategyNode, storedStrategyRange } from "../../contracts/solver/offline-study.ts";

const absolute = z.string().refine(isAbsolute);
const settings = z
  .object({
    python: absolute,
    viewer: absolute,
    viewerSha256: studyDigest,
    archives: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(100),
            archive: absolute,
            manifestSha256: studyDigest,
          })
          .strict(),
      )
      .min(1)
      .max(16),
  })
  .strict();
type Settings = z.infer<typeof settings>;
type Entry = Settings["archives"][number];

/** Empty capacity permits direct launch. A bound stream is never replayed.
 * A successful handoff transfers ownership of an idle hybrid transport
 * within this pool. The next study must authenticate a fresh greeting. */
export interface ManagedReaders {
  prepare(): void;
  canReuseStrategy?(): boolean;
  onPressure?(discardIdle: () => void): () => void;
  take(archive: string, digest: string, mode: "strategy" | "hybrid"): Duplex | undefined;
  releaseHybrid?(stream: Duplex): boolean;
}

const limits = { node: 24, chance: 4, "chance-menu": 12, range: 2, "strategy-node":24, "strategy-range":4 };
type Cached<T = unknown> = { line: string; schema: z.ZodType<T>; value: T };

function stamp(file: string) {
  const s = lstatSync(file, { bigint: true });
  if (!s.isFile() || !s.size) throw Error("Invalid offline study file");
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");
}

// Only the host may select the interpreter and executable. A solutions folder,
// HTTP request or archive cannot supply code or change the trusted digest.
export function readStudyConfig(file: string) {
  if (!isAbsolute(file) || lstatSync(file).size > 65536)
    throw Error("Invalid study config");
  const config = settings.parse(JSON.parse(readFileSync(file, "utf8")));
  if (
    new Set(config.archives.map((a) => a.manifestSha256)).size !==
    config.archives.length
  )
    throw Error("Duplicate study digest");
  return config;
}

export class OfflineReaderDeadline extends Error {
  constructor() {
    super("Offline reader deadline exceeded");
  }
}

export class StudyReader {
  private readonly input: Writable;
  private readonly stop: () => void;
  private readonly lines;
  private readonly exited;
  private readonly original;
  private readonly watchRead?: (wake?: () => void) => void;
  private handoff?: (pool: ManagedReaders) => boolean;
  private hybridReady = false;
  private outstanding = 0;
  private pending: Promise<void> = Promise.resolve();
  private closed = false;
  private stderrTail = "";
  private readerProtocol?: boolean;
  private storedProtocol?:boolean;
  private readonly recent: Record<keyof typeof limits, Cached[]> = {
    node: [],
    chance: [],
    "chance-menu": [],
    range: [],
    "strategy-node":[], "strategy-range":[],
  };

  constructor(
    config:
      | Settings
      | { python: string; evaluationRoot: string; compact?: true; readers?: ManagedReaders;
          transfer?: {signal?:AbortSignal;track?:(pid:number|undefined)=>void;watchRead?:(wake?:()=>void)=>void} },
    readonly entry: Entry,
    private readonly deadlineMs = 30_000,
    private readonly protocol:
      | "study"
      | "lazy-strategy"
      | "lazy-metrics" | "window-strategy" | "window-metrics" | "lazy-hybrid" = "study",
    metricBudgetBytes?:number,
  ) {
    if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 600_000)
      throw Error("Invalid offline reader deadline");
    if(metricBudgetBytes!==undefined&&(!["lazy-metrics","window-metrics","lazy-hybrid"].includes(protocol)||!Number.isSafeInteger(metricBudgetBytes)||metricBudgetBytes<1))throw Error("Invalid lazy evaluator budget");
    this.original = stamp(entry.archive);
    if (protocol !== "study" && "viewer" in config)
      throw Error("Lazy policy requires a pinned native host");
    if (
      "viewer" in config &&
      (!config.viewer.endsWith(".pyz") ||
        lstatSync(config.viewer).size > 16 * 1024 ** 2 ||
        createHash("sha256")
          .update(readFileSync(config.viewer))
          .digest("hex") !== config.viewerSha256)
    )
      throw Error("Unexpected offline reader");
    const managed = "readers" in config && config.compact && metricBudgetBytes === undefined &&
      (protocol === "lazy-strategy" || protocol === "lazy-hybrid") ? config.readers : undefined;
    const stream = managed?.take(entry.archive, entry.manifestSha256, protocol === "lazy-strategy" ? "strategy" : "hybrid");
    if (stream) {
      this.input = stream;
      this.stop = () => stream.destroy();
      const lines = createInterface({ input: stream, crlfDelay: Infinity });
      this.lines = lines[Symbol.asyncIterator]();
      this.exited = new Promise<void>((resolve) => {
        const closed = () => {
          lines.close();
          this.invalidate();
          resolve();
        };
        stream.once("close", closed);
        if (protocol === "lazy-hybrid" && managed?.releaseHybrid) {
          this.handoff = (pool) => {
            if (pool !== managed || !pool.releaseHybrid?.(stream)) return false;
            stream.off("close", closed);
            closed();
            return true;
          };
        }
      });
      return;
    }
    const child = spawn(
      config.python,
      [
        "-I",
        ...("viewer" in config ? ["-S"] : []),
        "-B",
        ...("viewer" in config
          ? [config.viewer]
          : [
              "-c",
              protocol === "study"
                ? "import sys;sys.path.insert(0,sys.argv.pop(1));from study.view import main;raise SystemExit(main())"
                : protocol.startsWith("window-")
                  ? "import sys;sys.path.insert(0,sys.argv.pop(1));from study.policy_window_view import main;raise SystemExit(main())"
                  : "import sys;sys.path.insert(0,sys.argv.pop(1));from study.policy_view import main;raise SystemExit(main())",
              config.evaluationRoot,
            ]),
        entry.archive,
        entry.manifestSha256,
        protocol === "study"
          ? "serve"
          : protocol.endsWith("-strategy")
            ? "strategy"
            : protocol === "lazy-hybrid" ? "hybrid" : "metrics",
        ...(metricBudgetBytes===undefined?[]:["--budget-bytes",String(metricBudgetBytes)]),
      ],
      {
        windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
        // Compact also opens legacy stored studies outside the managed pool.
        // Both the navigation and cancellable value processes import NumPy.
        ...(("compact" in config && config.compact) || protocol.endsWith("-strategy")
          ? { env: { ...process.env, OPENBLAS_NUM_THREADS: "1" } }
          : {}),
      },
    );
    this.input = child.stdin;
    this.stop = () => child.kill();
    child.stderr.on("data", (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString()).slice(-2048);
    });
    this.exited = new Promise<void>((resolve) =>
      child.once("close", () => {
        this.invalidate();
        resolve();
      }),
    );
    this.lines = createInterface({
      input: child.stdout,
      crlfDelay: Infinity,
    })[Symbol.asyncIterator]();
    child.once("error", () => this.close());
    child.stdin.on("error", () => this.close());
    if ("transfer" in config && config.transfer) {
      const {signal,track}=config.transfer;
      this.watchRead = config.transfer.watchRead;
      track?.(child.pid);
      const stop=()=>{void this.close();};
      if(signal?.aborted)stop();
      else if(signal){
        signal.addEventListener("abort",stop,{once:true});
        child.once("close",()=>signal.removeEventListener("abort",stop));
      }
    }
  }

  async start() {
    const raw = await this.receive();
    if (this.protocol === "study")
      z.object({ ready: z.literal(true) })
        .strict()
        .parse(raw);
    else if (this.protocol === "lazy-hybrid") {
      z.object({ready:z.literal(true),profile:z.literal("fixed-policy-lazy/1"),mode:z.literal("hybrid"),protocol:z.literal("fixed-policy-hybrid/1")}).strict().parse(raw);
      this.hybridReady = true;
    } else
      z.object({
        ready: z.literal(true),
        profile: z.literal("fixed-policy-lazy/1"),
        mode: z.literal(
          this.protocol.endsWith("-strategy") ? "strategy" : "metrics",
        ),
      })
        .strict()
        .parse(raw);
  }

  available() {
    return !this.closed && this.unchanged();
  }

  private unchanged() {
    try {
      return stamp(this.entry.archive) === this.original;
    } catch {
      return false;
    }
  }

  // A lost evaluator can interrupt a reply or the interval between two
  // state polls. Neither proves that a previously opened study is corrupt.
  // Do not mask a changed file, rejected greeting or malformed response.
  private disconnected(message: string) {
    if (this.hybridReady && this.unchanged())
      return Object.assign(Error("Fixed-policy evaluator closed"), {
        code: "POLICY_VALUE_UNAVAILABLE",
      });
    return Error(message);
  }

  // The JSONL protocol has no request IDs. Never reuse a timed-out stream.
  private async receive(verifying = false): Promise<unknown> {
    // A single JSONL verify reply can represent tens of GB. The dedicated
    // verifier can refresh its idle deadline, never a pooled reader, a
    // startup handshake, an ordinary query or an unmeasured child.
    const watch = verifying ? this.watchRead : undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      const line = await Promise.race([
        this.lines.next(),
        new Promise<never>((_, reject) => {
          const reset = () => {
            clearTimeout(timer);
            timer = setTimeout(() => reject(new OfflineReaderDeadline()), this.deadlineMs);
          };
          reset();
          watch?.(reset);
        }),
      ]);
      if (line.done || !this.available()) {
        const message = "Offline study unavailable or changed" +
          (this.stderrTail ? ": " + this.stderrTail.trim() : "");
        throw line.done ? this.disconnected(message) : Error(message);
      }
      const result: unknown = JSON.parse(line.value);
      if (!result || typeof result !== "object")
        throw Error("Offline reader refused request");
      if ("error" in result && "reason" in result &&
          (this.protocol==="window-metrics" || this.protocol==="lazy-metrics" ||
           this.protocol==="lazy-hybrid" && !("jobId" in result)))
        throw standaloneMetricError(result, this.protocol==="window-metrics");
      if ("error" in result && !(this.protocol==="lazy-hybrid" && "jobId" in result))
        throw Error(
          "Offline reader refused request" +
            (typeof result.error === "string"
              ? ": " + result.error.slice(0, 512)
              : ""),
        );
      return result;
    } catch (error) {
      await this.close();
      throw error;
    } finally {
      watch?.();
      clearTimeout(timer);
    }
  }

  async chanceMenu(path: (string | number)[], legacy?:()=>Promise<StudyChanceMenu>) {
    const snapshot = [...path];
    if (this.readerProtocol === undefined)
      await this.request(z.object({ readerProtocol: z.string().optional() }), {op:"meta"});
    return this.readerProtocol
      ? this.request(studyChanceMenu,{op:"chance-menu",path:snapshot})
      : legacy ? legacy() : legacyChanceMenu(await this.request(studyChance,{op:"chance",path:snapshot}));
  }

  private async supportsStoredStrategy() {
    if(this.storedProtocol===undefined)
      await this.request(z.object({valueReaderProtocol:z.string().optional()}),{op:"meta"});
    return this.storedProtocol===true;
  }
  async strategyNode(path:(string|number)[]) {
    const snapshot=[...path];
    return await this.supportsStoredStrategy()
      ? this.request(storedStrategyNode,{op:"strategy-node",path:snapshot})
      : this.request(studyNode,{op:"node",path:snapshot});
  }
  async strategyRange(path:(string|number)[],seat:0|1) {
    const snapshot=[...path];
    return await this.supportsStoredStrategy()
      ? this.request(storedStrategyRange,{op:"strategy-range",path:snapshot,seat})
      : this.request(studyRange,{op:"range",path:snapshot,seat});
  }

  request<T>(
    schema: z.ZodType<T>,
    request:
      | {
          op: "node" | "range" | "meta" | "chance" | "chance-menu" | "strategy-node" | "strategy-range" | "metric-range" | "verify" | "subscribe" | "state" | "result" | "cancel" | "release" | "pause-background" | "resume-background";
          path?: (string | number)[];
          seat?: 0 | 1;
          subscription?:string; metric?:"equity"|"values"|"attribution"; consumer?:string; priority?:"foreground"|"background";
        }
      | {
          op: "contributions";
          path: (string | number)[];
          seat: 0 | 1;
          combo: string;
        },
  ) {
    // Snapshot the full physical path and seat before entering the serial queue.
    const op = request.op;
    const kind =
      op === "node" || op === "chance" || op === "chance-menu" || op === "range" || op==="strategy-node" || op==="strategy-range" ? op : undefined;
    const line = JSON.stringify(request, Object.keys(request).sort());
    this.outstanding++;
    const result = this.pending.then(async () => {
      if (this.closed) throw this.disconnected("Offline study closed");
      // Look up inside the queue so concurrent requests reuse the first verified
      // result. A chance menu and a full report parse one wire format differently.
      if (kind) {
        const entries = this.recent[kind];
        const hit = entries.find(
          (item): item is Cached<T> =>
            item.schema === schema && item.line === line,
        );
        if (hit) {
          if (!this.available())
            throw Error("Offline study unavailable or changed");
          entries.splice(entries.indexOf(hit), 1);
          entries.push(hit);
          return structuredClone(hit.value);
        }
      }
      this.input.write(line + "\n");
      const raw = await this.receive(op === "verify");
      if (op === "meta") {
        this.readerProtocol = z.object({readerProtocol:z.literal("chance-menu/1")}).safeParse(raw).success;
        this.storedProtocol = z.object({valueReaderProtocol:z.literal("stored-values/1")}).safeParse(raw).success;
      }
      const value = schema.parse(raw);
      if (kind && !this.closed) {
        const entries = this.recent[kind];
        entries.push({ line, schema, value: structuredClone(value) });
        if (entries.length > limits[kind]) entries.shift();
      }
      return value;
    });
    this.pending = result.then(
      () => {
        this.outstanding--;
      },
      () => {
        this.outstanding--;
        return this.close();
      },
    );
    return result;
  }

  private invalidate() {
    this.closed = true;
    this.handoff = undefined;
    for (const entries of Object.values(this.recent)) entries.length = 0;
  }

  // Resolve when this logical reader has detached. Only Go can confirm
  // that the native scheduler has stopped before opening its successor.
  closeForSwitch(pool: ManagedReaders) {
    if (
      this.hybridReady && !this.outstanding && this.available() &&
      this.handoff?.(pool)
    )
      return this.exited;
    return this.close();
  }

  close() {
    if (!this.closed) {
      this.invalidate();
      this.stop();
    }
    return this.exited;
  }
}
