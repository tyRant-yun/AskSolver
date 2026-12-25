import { z } from "zod";
import {
  studyDigest,
  studyMeta,
  studyNode,
  studyRange,
} from "../../contracts/solver/offline-study.ts";
import { StudyReader } from "./offline-study-reader.ts";

const profile = "fixed-policy-lazy/1";
const metaSchema = studyMeta
  .extend({
    analysisProfile: z.literal(profile),
    strategyEncoding: z.literal("raw-average-fp32"),
    storageMode: z.literal("compact"),
    metricsState: z.literal("not-materialized"),
    sourceKind: z.enum(["cpu-physical-average/2", "resident-policy/1"]),
    qualityBasis: z.enum(["training-source", "gpu-checkpoint-not-evaluated"]),
    provenance: studyMeta.shape.provenance.extend({
      policySha256: studyDigest,
      topologySha256: studyDigest,
      sourceManifestSha256: studyDigest.optional(),
    }),
    sourceQuality: z.object({
      quality: z.literal("not-evaluated").optional(),
      scoreSource: z.string().optional(),
      rounds: z.number().int().nonnegative().optional(),
      halfCbb: z.number().nonnegative().nullable().optional(),
      targetMet: z.boolean().nullable().optional(),
      stop: z.string().optional(),
      stopReason: z.string().nullable().optional(),
      checkpointHalfPct: z.number().nonnegative().nullable().optional(),
    }),
    capabilities: z.tuple([z.literal("strategy"), z.literal("reach")]),
  })
  .refine(
    (m) =>
      m.scope === "complete-tree" &&
      m.mode === "fixed-policy" &&
      (m.sourceKind === "resident-policy/1"
        ? m.qualityBasis === "gpu-checkpoint-not-evaluated" &&
          m.sourceQuality.quality === "not-evaluated" &&
          !!m.provenance.sourceManifestSha256
        : m.qualityBasis === "training-source"),
  );
const nodeSchema = studyNode.and(
  z.object({ valueStatus: z.enum(["deferred", "ready"]) }),
);
const rangeSchema = studyRange.extend({ node: nodeSchema });
const metricSchema = rangeSchema.extend({
  evaluation: z
    .object({
      method: z.literal("fixed-subtree-native/1"),
      evaluatorSha256: studyDigest,
      archiveSha256: studyDigest,
      cacheHit: z.boolean(),
    })
    .strict(),
});
const chanceSchema = z.object({
  node: nodeSchema,
  cards: nodeSchema
    .and(
      z.object({
        card: z.string().regex(/^[2-9TJQKA][cdhs]$/),
        probability: z.number().min(0).max(1.00001).nullable(),
      }),
    )
    .array()
    .max(49),
});

type Host = { python: string; evaluationRoot: string; compact: true };
type Entry = StudyReader["entry"];
type Path = (string | number)[];
type Metrics = z.infer<typeof metricSchema>;
type Node = z.infer<typeof nodeSchema>;
type Pending = { waiters: number; task: Promise<Metrics>; started: boolean };
const invalid = (): never => {
  throw Error("Invalid lazy-policy evidence");
};
let metricTail: Promise<unknown> = Promise.resolve();
let owner: PolicyArchiveReader | undefined;
let pendingGlobal = 0;

function exactPath(node: Node, meta: z.infer<typeof metaSchema>, path: Path) {
  if (
    node.gameId !== meta.gameId ||
    JSON.stringify(node.path) !== JSON.stringify(path) ||
    JSON.stringify(node.board) !==
      JSON.stringify([
        ...meta.game.board,
        ...path.filter((s) => typeof s === "string"),
      ])
  )
    invalid();
}
function deferred(n: Node) {
  if (
    n.valueStatus !== "deferred" ||
    [...n.ev, ...n.eq, ...n.eqr].some((v) => v !== null)
  )
    invalid();
}
function checkRange(
  r: z.infer<typeof rangeSchema>,
  seat: 0 | 1,
  status: Node["valueStatus"],
) {
  if (r.seat !== seat || r.node.valueStatus !== status) invalid();
  for (const row of r.rows) {
    const actor = r.node.actor === seat,
      live = row.jointMass > 0;
    if (row.blocked && live) invalid();
    if (
      actor &&
      !row.blocked &&
      (!row.strategy ||
        row.strategy.length !== r.node.actions.length ||
        Math.abs(row.strategy.reduce((s, v) => s + v, 0) - 1) > 1e-7)
    )
      invalid();
    if (!actor && (row.strategy !== null || row.actionEv !== null)) invalid();
    if (
      status === "deferred" &&
      (row.ev !== null ||
        row.eq !== null ||
        row.eqr !== null ||
        row.actionEv !== null ||
        row.bestEvBb !== null ||
        row.actionLossBb !== null ||
        row.strategyLossBb !== null)
    )
      invalid();
    if (
      status === "ready" &&
      live &&
      (row.ev === null ||
        (actor &&
          (!row.actionEv ||
            row.actionEv.length !== r.node.actions.length ||
            row.actionEv.some((v) => v === null))))
    )
      invalid();
  }
  if (status === "deferred") deferred(r.node);
}

/** Explicit opt-in adapter for authenticated prototype archives.
 *  No registration/import/default selection yet. A separately pinned host
 *  selects executable and source; no renderer can supply either. */
export class PolicyArchiveReader {
  private strategy: StudyReader;
  private worker?: StudyReader;
  private idle?: ReturnType<typeof setTimeout>;
  private closed = false;
  private evaluator?: string;
  private pending = new Map<string, Pending>();
  private running?: Pending;
  private constructor(
    private host: Host,
    readonly entry: Entry,
    readonly meta: z.infer<typeof metaSchema>,
    reader: StudyReader,
  ) {
    this.strategy = reader;
  }
  static async open(host: Host, entry: Entry) {
    const reader = new StudyReader(host, entry, 30_000, "lazy-strategy");
    try {
      await reader.start();
      const meta = await reader.request(metaSchema, { op: "meta" });
      const obj = new PolicyArchiveReader(host, entry, meta, reader);
      await obj.node([]);
      return obj;
    } catch (e) {
      await reader.close();
      throw e;
    }
  }
  private check() {
    if (this.closed || !this.strategy.available())
      throw Error("Policy archive unavailable or changed");
  }
  async node(path: Path) {
    this.check();
    const snapshot = [...path];
    const n = await this.strategy.request(nodeSchema, {
      op: "node",
      path: snapshot,
    });
    exactPath(n, this.meta, snapshot);
    deferred(n);
    this.check();
    return n;
  }
  async range(path: Path, seat: 0 | 1) {
    this.check();
    const snapshot = [...path];
    const r = await this.strategy.request(rangeSchema, {
      op: "range",
      path: snapshot,
      seat,
    });
    exactPath(r.node, this.meta, snapshot);
    checkRange(r, seat, "deferred");
    this.check();
    return r;
  }
  async chance(path: Path) {
    this.check();
    const snapshot = [...path];
    const r = await this.strategy.request(chanceSchema, {
      op: "chance",
      path: snapshot,
    });
    exactPath(r.node, this.meta, snapshot);
    deferred(r.node);
    if (
      r.node.kind !== "chance" ||
      new Set(r.cards.map((c) => c.card)).size !== 52 - r.node.board.length ||
      r.cards.length !== 52 - r.node.board.length
    )
      invalid();
    for (const card of r.cards) {
      exactPath(card, this.meta, [...snapshot, card.card]);
      deferred(card);
    }
    if (
      r.node.absoluteReach > 0 &&
      Math.abs(r.cards.reduce((a, c) => a + (c.probability ?? 0), 0) - 1) > 1e-7
    )
      invalid();
    this.check();
    return r;
  }
  async verify() {
    this.check();
    return this.strategy.request(z.object({ verified: z.literal(true) }), {
      op: "verify",
    });
  }
  private async stopMetrics() {
    clearTimeout(this.idle);
    const worker = this.worker;
    this.worker = undefined;
    if (owner === this) owner = undefined;
    await worker?.close();
  }
  async metricRange(
    path: Path,
    seat: 0 | 1,
    signal?: AbortSignal,
  ): Promise<Metrics> {
    this.check();
    signal?.throwIfAborted();
    const snapshot = [...path],
      key = JSON.stringify([snapshot, seat]);
    let item = this.pending.get(key);
    if (!item) {
      if (this.pending.size >= 4 || pendingGlobal >= 8)
        throw Error("Fixed-policy evaluator busy");
      pendingGlobal++;
      const fresh: Pending = {
        waiters: 0,
        started: false,
        task: Promise.resolve(undefined as never),
      };
      const run = metricTail.then(async () => {
        fresh.started = true;
        this.running = fresh;
        this.check();
        if (!fresh.waiters) throw Error("Fixed-policy evaluation cancelled");
        if (owner && owner !== this) await owner.stopMetrics();
        clearTimeout(this.idle);
        if (!this.worker) {
          owner = this;
          this.worker = new StudyReader(
            this.host,
            this.entry,
            120_000,
            "lazy-metrics",
          );
          await this.worker.start();
        }
        if (!fresh.waiters) throw Error("Fixed-policy evaluation cancelled");
        const r = await this.worker.request(metricSchema, {
          op: "metric-range",
          path: snapshot,
          seat,
        });
        this.check();
        exactPath(r.node, this.meta, snapshot);
        checkRange(r, seat, "ready");
        if (
          r.evaluation.archiveSha256 !== this.entry.manifestSha256 ||
          (this.evaluator !== undefined &&
            r.evaluation.evaluatorSha256 !== this.evaluator)
        )
          invalid();
        this.evaluator = r.evaluation.evaluatorSha256;
        this.idle = setTimeout(() => void this.stopMetrics(), 20_000);
        this.idle.unref();
        return r;
      });
      fresh.task = run
        .catch(async (e) => {
          await this.stopMetrics();
          throw e;
        })
        .finally(() => {
          pendingGlobal--;
          if (this.pending.get(key) === fresh) this.pending.delete(key);
          if (this.running === fresh) this.running = undefined;
        });
      metricTail = fresh.task.catch(() => {});
      this.pending.set(key, fresh);
      item = fresh;
    }
    const active = item;
    active.waiters++;
    let listener: (() => void) | undefined;
    try {
      const cancel = new Promise<never>((_, reject) => {
        if (signal) {
          listener = () => reject(signal.reason ?? Error("Cancelled"));
          signal.addEventListener("abort", listener, { once: true });
          if (signal.aborted) listener();
        }
      });
      return structuredClone(await Promise.race([active.task, cancel]));
    } finally {
      if (listener) signal?.removeEventListener("abort", listener);
      active.waiters--;
      if (!active.waiters && signal?.aborted && this.running === active)
        void this.stopMetrics();
    }
  }
  async close() {
    if (this.closed) return;
    this.closed = true;
    await Promise.all([this.strategy.close(), this.stopMetrics()]);
  }
}
