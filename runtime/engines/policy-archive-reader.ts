import { z } from "zod";
import { lstatSync, openSync, readSync, closeSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  studyDigest,
  studyMeta,
  studyNode,
  studyRange,
  studyChanceMenu,
  legacyChanceMenu,
} from "../../contracts/solver/offline-study.ts";
import { frozenPolicySource } from "../../contracts/solver/storage-target.ts";
import { StudyReader, OfflineReaderDeadline, type ManagedReaders } from "./offline-study-reader.ts";
import {HybridReader,idleRoot,standaloneMetricError} from "./policy-hybrid-reader.ts";
import {attributionProtocol,policyAttribution,projectAttribution} from "./policy-attribution.ts";
import {policyRootState,type RootAction,type RootState} from "../../contracts/solver/policy-evaluation.ts";
import type {PolicyValueCache,ValueLane} from "./policy-value-cache.ts";

const profile = "fixed-policy-lazy/1";
const physicalMetaSchema = studyMeta
  .extend({
    analysisProfile: z.literal(profile),
    strategyEncoding: z.literal("raw-average-fp32"),
    storageMode: z.literal("compact"),
    metricsState: z.literal("not-materialized"),
    policyAttributionProtocol:z.literal(attributionProtocol).optional(),
    policyGeometry:z.literal("current-street-physical/1").optional(),
    sourceKind: z.enum(["cpu-physical-average/2", "resident-policy/1"]),
    qualityBasis: z.enum(["training-source", "gpu-checkpoint-not-evaluated"]),
    provenance: studyMeta.shape.provenance.extend({
      policySha256: studyDigest,
      topologySha256: studyDigest,
      sourceManifestSha256: studyDigest.optional(),
      nativeSourceManifestSha256: studyDigest.optional(),producer:z.string().optional(),encoderSha256:studyDigest.optional(),
      frozenSource:frozenPolicySource.optional(),frozenSourceSha256:studyDigest.optional(),physicalPolicySha256:studyDigest.optional(),
    }),
    sourceQuality: z.object({
      quality: z.literal("not-evaluated").optional(),
      scoreSource: z.enum(["training","physical"]).nullable().optional(),
      evCbb:z.tuple([z.number(),z.number()]).optional(),brCbb:z.tuple([z.number(),z.number()]).optional(),
      targetCbb:z.number().nonnegative().nullable().optional(),solverTargetMet:z.boolean().nullable().optional(),
      rounds: z.number().int().nonnegative().optional(),
      halfCbb: z.number().nonnegative().nullable().optional(),
      targetMet: z.boolean().nullable().optional(),
      stop: z.string().optional(),
      stopReason: z.string().nullable().optional(),
      checkpointHalfPct: z.number().nonnegative().nullable().optional(),
    }),
    game:studyMeta.shape.game.extend({potBb:z.number().positive()}),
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
const windowMetaSchema=studyMeta.extend({
  analysisProfile:z.literal(profile),
  strategyEncoding:z.literal("normalized-policy-fp64/1"),
  storageMode:z.literal("compact"),
  metricsState:z.literal("not-materialized"),
  sourceKind:z.literal("locked-river-window/1"),
  policyGeometry:z.never().optional(),
  scope:z.literal("complete-subtree"),
  mode:z.enum(["response","equilibrium"]),
  nodeLock:studyMeta.shape.nodeLock.unwrap(),
  game:studyMeta.shape.game.extend({potBb:z.number().positive(),board:studyMeta.shape.game.shape.board.refine(v=>v.length===5)}),
  capabilities:z.tuple([z.literal("strategy"),z.literal("reach")]),
  provenance:studyMeta.shape.provenance.extend({
    policySha256:studyDigest,referenceStudyId:studyDigest,referenceGameId:studyDigest,
    referenceContextId:studyDigest,referencePolicy:z.literal("exact"),
    referenceEncoding:z.literal("raw-average-fp32"),referencePolicySha256:studyDigest,
    referenceReportSha256:studyDigest,constraintSha256:studyDigest,
    referenceRoot:studyMeta.shape.provenance.shape.referenceRoot.unwrap(),
    referencePath:studyMeta.shape.provenance.shape.referencePath.unwrap(),
    streetBaseCbb:z.number().int().nonnegative(),
  }),
}).refine(m=>m.mode===m.nodeLock.mode && m.provenance.referenceRoot.every((s,i)=>m.provenance.referencePath[i]===s));
const metaSchema=z.union([physicalMetaSchema,windowMetaSchema]);
const nodeSchema = studyNode.and(
  z.object({ valueStatus: z.enum(["deferred", "equity-ready", "ready"]) }),
);
const rangeSchema = studyRange.extend({ node: nodeSchema });
const metricSchema = rangeSchema.extend({
  evaluation: z
    .object({
      method: z.enum(["fixed-subtree-native/1","explicit-river-window-fixed-policy/1"]),
      evaluatorSha256: studyDigest,
      archiveSha256: studyDigest,
      cacheHit: z.boolean(),
      route:z.enum(["local","bulk-bank","partitioned-bank","river-frontiers","turn-frontiers"] ).optional(),
      estimatedBytes:z.number().int().positive().optional(),
    })
    .strict(),
});
const equitySchema=rangeSchema.extend({evaluation:z.object({method:z.literal("fixed-reached-equity-native/1"),evaluatorSha256:studyDigest,archiveSha256:studyDigest,cacheHit:z.boolean(),estimatedBytes:z.number().int().positive()}).strict()});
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

export type PolicyHost = { valueCache?:PolicyValueCache; readers?: ManagedReaders; python: string; evaluationRoot: string; compact: true; policyWindow?: true; metricBudgetBytes?:number;metricDeadlineMs?:number; evaluationProtocol?:"fixed-policy-hybrid/1" };
type Entry = StudyReader["entry"];
type Path = (string | number)[];
type Metrics = z.infer<typeof metricSchema>;
type Node = z.infer<typeof nodeSchema>;
type ValueReport = Metrics | z.infer<typeof equitySchema>;
type Pair = { ranges: [ValueReport, ValueReport]; root?: RootState };
// Bounded per workspace, not per open study. The generation symbol does not
// retain the reader, its native transports, or another workspace.
type HotPair = {
  generation: symbol; key: string; tag: string;
  ranges: [string, string]; root?: string;
};
const hotPairs = new WeakMap<PolicyValueCache, Partial<Record<ValueLane, HotPair>>>();
const pairSchemas = {
  values: z.object({
    ranges: z.tuple([metricSchema, metricSchema]), root: policyRootState.optional(),
  }).strict(),
  equity: z.object({
    ranges: z.tuple([equitySchema, equitySchema]), root: policyRootState.optional(),
  }).strict(),
};
type Flight = { controller: AbortController; waiters: number; task: Promise<Pair> };
type Pending = { waiters: number; task: Promise<Metrics>; started: boolean };
const invalid = (): never => {
  throw Error("Invalid lazy-policy evidence");
};
let metricTail: Promise<unknown> = Promise.resolve();
let owner: PolicyArchiveReader | undefined;
let pendingGlobal = 0;
const invalidReceipt = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "POLICY_VALUE_IDENTITY";
const invalidProjection = () =>
  Object.assign(Error("Invalid lazy-policy evidence"), { code: "POLICY_VALUE_IDENTITY" });

// Startup and control requests can fail before a subscription exists. Apply
// the same classification to root and selected-node requests in that case.
function hybridFailure(error: unknown) {
  if (error instanceof OfflineReaderDeadline)
    return Object.assign(Error("Fixed-policy value deadline"), {code: "POLICY_VALUE_TIMEOUT"});
  if (error instanceof Error) {
    switch (error.message) {
      case "Offline reader refused request: hybrid retained caches exceed workspace budget":
        return Object.assign(Error("Fixed-policy value budget"), {code: "POLICY_VALUE_RESOURCE_LIMIT"});
      case "Offline reader refused request: hybrid subscription limit":
      case "Offline reader refused request: hybrid pending target limit":
        return Object.assign(Error("Fixed-policy evaluator busy"), {code: "BUSY"});
    }
  }
  return error;
}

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
    if(status==="equity-ready"&&(row.ev!==null||row.eqr!==null||row.actionEv!==null||row.bestEvBb!==null||row.actionLossBb!==null||row.strategyLossBb!==null||(live&&r.node.eq[seat]!==null&&row.eq===null)))invalid();
    if (
      status === "ready" &&
      live &&
      (row.ev === null ||
        (r.node.eq[seat] !== null && row.eq === null) ||
        (actor &&
          (!row.actionEv ||
            row.actionEv.length !== r.node.actions.length ||
            row.actionEv.some((v) => v === null))))
    )
      invalid();
  }
  if (status === "deferred") deferred(r.node);
  if(status==="equity-ready"&&([...r.node.ev,...r.node.eqr].some(v=>v!==null)||Object.values(r.classes).some(c=>c.ev!==null||c.eqr!==null)))invalid();
}

// Bind the physical combo order, blockers, actor's ordered action menu,
// strategy weights and compatible reach independently of numeric results.
function strategyDigest(report: z.infer<typeof rangeSchema>) {
  const { node, seat, jointMass, rows } = report;
  return createHash("sha256")
    .update(
      JSON.stringify([
        node.gameId,
        node.path,
        node.board,
        node.actor,
        node.kind,
        node.potBb,
        node.absoluteReach,
        node.actions,
        node.frequencies,
        seat,
        jointMass,
        rows.map((r) => [
          r.combo,
          r.handClass,
          r.blocked,
          r.reach,
          r.opponentMass,
          r.jointMass,
          r.strategy,
        ]),
      ]),
    )
    .digest("hex");
}
/** Explicit opt-in adapter for authenticated prototype archives.
 *  Registration is explicitly opt-in (not a default save route). A separately pinned host
 *  selects executable and source; no renderer can supply either. */
export class PolicyArchiveReader {
  private strategy?: StudyReader;
  private strategyTail:Promise<unknown>=Promise.resolve();
  private strategyIdle?:ReturnType<typeof setTimeout>;
  private originalStamp:string;
  private readonly cache?:PolicyValueCache;
  private readonly generation = Symbol();
  private readonly identity:string;
  private readonly flights=new Map<string,Flight>();
  private readonly strategyDigests=new Map<string,string>();
  private strategyUsers=0;
  private rootUsers=0;
  private unregisterPressure?:()=>void;

  private worker?: StudyReader;
  private hybrid?:HybridReader;
  private rootSnapshot?:RootState;
  private retainedJob?:string;
  private hybridForeground=0;
  private idle?: ReturnType<typeof setTimeout>;
  private closed = false;
  private evaluator?: string;
  // A single open archive may replace its idle native worker. Pin each
  // metric independently for the lifetime of this reader generation.
  private metricVersions = new Map<string, string>();
  private pending = new Map<string, Pending>();
  private running?: Pending;
  private constructor(
    private host: PolicyHost,
    readonly entry: Entry,
    readonly meta: z.infer<typeof metaSchema>,
    reader: StudyReader, private readonly deadlineMs:number, private readonly window:boolean,
  ) {
    this.strategy = reader; this.originalStamp=this.stamp();
    // The authenticated manifest commits the game, both input ranges,
    // topology, ordered strategy blocks and each compressed chunk digest.
    // Also require the same file generation: no full scan on lazy open.
    this.identity=createHash("sha256").update(JSON.stringify([
      entry.manifestSha256,this.originalStamp,meta,
    ])).digest("hex");
    if(this.supportsHybrid()&&!meta.nodeLock&&!meta.quality?.solution)
      this.cache=host.valueCache;
  }
  static async open(host: PolicyHost, entry: Entry, deadlineMs=30_000) {
    const layout=policyArchiveLayout(entry.archive,entry.manifestSha256);
    if(!layout)throw Error("Unsupported policy archive layout");
    const window=layout==="policy-explicit-river-window/1";
    if(window&&!host.policyWindow)throw Error("Policy window reader not enabled");
    const reader = new StudyReader(host, entry, deadlineMs, window?"window-strategy":"lazy-strategy");
    try {
      await reader.start();
      const meta = await reader.request(metaSchema, { op: "meta" });
      if(window!==(meta.sourceKind==="locked-river-window/1"))invalid();
      const obj = new PolicyArchiveReader(host, {...entry}, meta, reader,deadlineMs,window);
      await obj.node([]);
      obj.unregisterPressure=host.readers?.onPressure?.(()=>obj.releaseIdle());
      return obj;
    } catch (e) {
      await reader.close();
      throw e;
    }
  }
  private stamp(){
    const s=lstatSync(this.entry.archive,{bigint:true});
    if(!s.isFile())throw Error("Invalid policy archive path");
    return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(":");
  }
  private check() {
    if(this.closed||this.stamp()!==this.originalStamp)throw Error("Policy archive unavailable or changed");
  }
  private releaseIdle() {
    // Unbind only a completely idle lease. Each queued call counts as a
    // user before its first await. A paused root owns its own checkpoints.
    if(this.closed)return;
    this.strategyDigests.clear();
    this.discardPairs();
    if(!this.strategyUsers && this.strategyIdle)void this.releaseStrategy();
    if(this.idle && !this.rootUsers && !this.hybridForeground && !this.pending.size &&
       !this.running && !this.hybrid?.protectsRoot())void this.stopMetrics();
  }
  private async releaseStrategy(){
    clearTimeout(this.strategyIdle);
    this.strategyIdle=undefined;
    const reader=this.strategy;this.strategy=undefined;
    await reader?.close();
  }
  private requestStrategy<T>(schema:z.ZodType<T>,req:Parameters<StudyReader["request"]>[1]){
    return this.withStrategy(reader => reader.request(schema,req));
  }
  private withStrategy<T>(read:(reader:StudyReader)=>Promise<T>){
    this.strategyUsers++;
    const result=this.strategyTail.then(async()=>{
      clearTimeout(this.strategyIdle);this.check();
      if(!this.strategy?.available()){
        await this.releaseStrategy();
        this.check();
        this.strategy=new StudyReader(this.host,this.entry,this.deadlineMs,this.window?"window-strategy":"lazy-strategy");
        await this.strategy.start();
      }
      const value=await read(this.strategy);
      this.check();
      this.strategyIdle=setTimeout(()=>void this.releaseStrategy(),20_000);
      this.strategyIdle.unref();
      return value;
    });
    this.strategyTail=result.catch(()=>this.releaseStrategy());
    return result.finally(()=>{this.strategyUsers--;});
  }
  async node(path: Path) {
    this.check();
    const snapshot = [...path];
    const n = await this.requestStrategy(nodeSchema, {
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
    const r = await this.requestStrategy(rangeSchema, {
      op: "range",
      path: snapshot,
      seat,
    });
    exactPath(r.node, this.meta, snapshot);
    checkRange(r, seat, "deferred");
    this.check();
    if(this.cache){
      const key=JSON.stringify([snapshot,seat]);
      if(this.strategyDigests.size>=16)this.strategyDigests.delete(this.strategyDigests.keys().next().value!);
      this.strategyDigests.set(key,strategyDigest(r));
    }
    return r;
  }
  async chanceMenu(path: Path) {
    if(this.window)throw Error("River window does not contain chance nodes");
    const snapshot = [...path];
    const r = studyChanceMenu.parse(await this.withStrategy(reader => reader.chanceMenu(snapshot,async()=>{
      const old = await reader.request(chanceSchema,{op:"chance",path:snapshot});
      this.validateChance(old,snapshot);
      return legacyChanceMenu(old);
    })));
    if (r.gameId !== this.meta.gameId ||
        JSON.stringify(r.path) !== JSON.stringify(snapshot) ||
        JSON.stringify(r.board) !== JSON.stringify([...this.meta.game.board,...snapshot.filter(s=>typeof s==="string")]))
      invalid();
    this.check();
    return r;
  }
  async chance(path: Path) {
    if(this.window)throw Error("River window does not contain chance nodes");
    this.check();
    const snapshot = [...path];
    const r = await this.requestStrategy(chanceSchema, {
      op: "chance",
      path: snapshot,
    });
    this.validateChance(r,snapshot);
    return r;
  }
  private validateChance(r:z.infer<typeof chanceSchema>,snapshot:Path){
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
  }
  async verify() {
    this.check();
    return this.requestStrategy(z.object({ verified: z.literal(true) }), {
      op: "verify",
    });
  }
  available() {
    try { this.check(); return true; } catch { return false; }
  }
  async request<T>(schema:z.ZodType<T>,q:Parameters<StudyReader["request"]>[1]){
    const path=q.path??[];
    const value=q.op==="meta"?this.meta:q.op==="node"?await this.node(path):
      q.op==="range"?await this.range(path,q.seat??0):q.op==="chance"?await this.chance(path):
      q.op==="verify"?await this.verify():undefined;
    if(value===undefined)throw Error("Unsupported policy archive operation");
    return schema.parse(value);
  }
  private async stopMetrics(next?: ManagedReaders, failure?: "identity") {
    // Only a deliberate switch between idle managed studies may keep the
    // interpreter. Foreground cancellation, background checkpoints and
    // partial pair extraction still terminate the old process.
    const handoff =
      next && this.idle && this.hybrid && !this.hybrid.protectsRoot() &&
      !this.hybridForeground && !this.rootUsers && !this.flights.size;
    this.clearIdle();
    const worker = this.worker;
    if (this.hybrid) {
      const disconnected = this.hybrid.protectsRoot() && !worker?.available();
      this.rootSnapshot = this.hybrid.closeSnapshot(disconnected || failure === "identity");
    }
    this.hybrid=undefined;
    this.worker = undefined;
    if (owner === this) owner = undefined;
    if (handoff) await worker?.closeForSwitch(next);
    else await worker?.close();
  }
  supportsHybrid(){return !this.window&&this.host.evaluationProtocol==="fixed-policy-hybrid/1";}
  supportsAttribution(){
    return this.supportsHybrid() && "policyAttributionProtocol" in this.meta &&
      this.meta.policyAttributionProtocol===attributionProtocol;
  }
  async attribution(path:Path,seat:0|1,op:string,combo:string|null,signal?:AbortSignal){
    if(!this.supportsAttribution())throw Object.assign(Error("Attribution unavailable"),{code:"INVALID_PATH"});
    const snapshot=[...path];
    signal?.throwIfAborted();
    const strategy=await this.range(snapshot,seat);
    if(strategy.node.actor!==seat||strategy.node.board.length<4||strategy.jointMass<=0||
      (combo!==null&&!strategy.rows.some(r=>r.combo===combo&&r.jointMass>0)))
      throw Object.assign(Error("Invalid attribution selection"),{code:"INVALID_PATH"});
    const result=await this.hybridRange(policyAttribution,snapshot,seat,"attribution",signal);
    return projectAttribution(result,strategy,op,combo);
  }
  private clearIdle() {
    clearTimeout(this.idle);
    this.idle = undefined;
  }
  // A foreground request owns its worker until release. A background root can
  // finish after the UI stops polling, so sample it at the idle deadline too.
  private armHybridIdle() {
    const hybrid = this.hybrid;
    if (!hybrid || this.idle || this.hybridForeground || this.rootUsers) return;
    const timer = this.idle = setTimeout(async () => {
      let state: RootState | undefined;
      try {
        state = await hybrid.rootCommand("status");
        if (state.status === "complete" && this.hybrid === hybrid)
          await this.saveRoot(hybrid, state);
      } catch (error) {
        // No caller is awaiting this timer. A mismatched receipt in either
        // step invalidates only the worker that actually produced it.
        if (invalidReceipt(error)) {
          if (this.hybrid === hybrid) await this.stopMetrics(undefined, "identity");
          return;
        }
      }
      if (this.idle !== timer || this.hybrid !== hybrid) return;
      this.idle = undefined;
      if (this.hybridForeground || this.rootUsers) return;
      if (state && ["queued", "running", "paused"].includes(state.status)) {
        this.armHybridIdle();
        return;
      }
      await this.stopMetrics();
    }, 20_000);
    timer.unref();
  }
  private acquireHybrid(signal?: AbortSignal):Promise<HybridReader>{
    if(!this.supportsHybrid())return Promise.reject(Object.assign(Error("Fixed-policy hybrid capability unavailable"),{code:"POLICY_VALUE_UNAVAILABLE"}));
    const acquire=metricTail.then(async()=>{
      this.check();
      signal?.throwIfAborted();
      if (owner && owner !== this) {
        await owner.stopMetrics(
          this.host.metricBudgetBytes === undefined ? this.host.readers : undefined,
        );
      }
      this.check();
      signal?.throwIfAborted();
      this.clearIdle();
      if(!this.worker?.available()||!this.hybrid){
        await this.stopMetrics();
        this.check();
        signal?.throwIfAborted();
        owner=this;
        const worker=new StudyReader(this.host,this.entry,Math.min(this.host.metricDeadlineMs??120_000,30_000),"lazy-hybrid",this.host.metricBudgetBytes);
        this.worker=worker;
        try{
          await worker.start();
          this.check();
          this.hybrid = new HybridReader(
            worker, this.entry.manifestSha256, this.host.metricDeadlineMs ?? 120_000,
            this.cache?.evaluators,
          );
        }catch(e){await this.stopMetrics();throw e;}
      }
      return this.hybrid;
    });
    metricTail=acquire.catch(()=>{});
    return acquire;
  }
  private async hybridRange<T extends z.infer<typeof metricSchema>|z.infer<typeof equitySchema>|z.infer<typeof policyAttribution>>(
    schema:z.ZodType<T>,path:Path,seat:0|1,lane:"values"|"equity"|"attribution",signal?:AbortSignal
  ):Promise<T>{
    return this.withHybrid(async hybrid=>{
      const r=await hybrid.read(schema,[...path],seat,lane,signal);
      const version = this.metricVersions.get(lane);
      if (version && version !== r.evaluation.evaluatorSha256)
        throw Object.assign(Error("Policy evaluator changed"), {code:"POLICY_VALUE_IDENTITY"});
      this.metricVersions.set(lane, r.evaluation.evaluatorSha256);
      if("visitedNodes" in r){
        if(lane!=="attribution"||r.node.valueStatus!=="ready"||r.seat!==seat||
          r.visitedNodes>this.meta.provenance.nodes)invalid();
        exactPath(nodeSchema.parse(r.node),this.meta,path);
      } else {
        exactPath(r.node,this.meta,path);
        checkRange(r,seat,lane==="equity"?"equity-ready":"ready");
      }
      this.check();
      return r;
    },signal);
  }
  private async withHybrid<T>(read: (hybrid: HybridReader) => Promise<T>, signal?: AbortSignal) {
    this.check();
    signal?.throwIfAborted();
    if (this.hybridForeground >= 4 || pendingGlobal >= 8)
      throw Object.assign(Error("Fixed-policy evaluator busy"), { code: "BUSY" });
    this.hybridForeground++;
    pendingGlobal++;
    let hybrid: HybridReader | undefined;
    try {
      hybrid = await this.acquireHybrid(signal);
      return await read(hybrid);
    } catch (e) {
      signal?.throwIfAborted();
      if (hybrid && hybrid !== this.hybrid)
        throw Object.assign(Error("Fixed-policy reader replaced"), { code: "POLICY_VALUE_CANCELLED" });
      if (invalidReceipt(e)) await this.stopMetrics(undefined, "identity");
      throw hybridFailure(e);
    } finally {
      this.hybridForeground--;
      pendingGlobal--;
      this.armHybridIdle();
    }
  }
  // Persist the two projections together. Core computes them in one job.
  // Never mix the independent reached-equity method with value-lane EQ.
  private validatePair(pair: Pair, path: Path, lane: ValueLane) {
    const evaluator = this.cache!.evaluators[lane];
    const version = this.metricVersions.get(lane);
    if (version && version !== evaluator) invalid();
    for (const seat of [0, 1] as const) {
      const report = pair.ranges[seat];
      const { node, evaluation, rows } = report;
      exactPath(node, this.meta, path);
      checkRange(report, seat, lane === "values" ? "ready" : "equity-ready");
      if (
        node.kind !== "decision" ||
        node.absoluteReach <= 0 ||
        report.jointMass <= 0 ||
        evaluation.method !==
          (lane === "values" ? "fixed-subtree-native/1" : "fixed-reached-equity-native/1") ||
        evaluation.archiveSha256 !== this.entry.manifestSha256 ||
        evaluation.evaluatorSha256 !== evaluator ||
        node.eq[seat] === null ||
        (lane === "values" && node.ev[seat] === null) ||
        new Set(rows.map((r) => r.combo)).size !== rows.length ||
        !rows.some((r) => r.jointMass > 0) ||
        rows.some((r) =>
          r.jointMass > 0
            ? r.eq === null
            : r.ev !== null ||
              r.eq !== null ||
              r.eqr !== null ||
              r.actionEv !== null ||
              r.bestEvBb !== null ||
              r.actionLossBb !== null ||
              r.strategyLossBb !== null,
        )
      )
        invalid();
    }
    const [first, second] = pair.ranges;
    if (JSON.stringify(first.node) !== JSON.stringify(second.node)) invalid();
    if (!path.length && lane === "values") {
      const state = pair.root;
      if (
        !state ||
        state.status !== "complete" ||
        state.error !== null ||
        state.bankProgress.completed !== state.bankProgress.total ||
        state.archiveSha256 !== this.entry.manifestSha256 ||
        state.evaluatorSha256 !== evaluator ||
        state.readiness.ev !== "ready" ||
        state.readiness.equity !== "ready" ||
        state.readiness["action-ev"] !== (first.node.actor === 0 ? "ready" : "not-applicable")
      )
        invalid();
    } else if (pair.root) invalid();
  }
  private discardPairs() {
    const hot = this.cache && hotPairs.get(this.cache);
    if (hot) for (const lane of ["equity", "values"] as const)
      if (hot[lane]?.generation === this.generation) delete hot[lane];
  }
  private restore(key: string, path: Path, lane: ValueLane):
    { range: (seat: 0 | 1) => ValueReport; root?: RootState } | undefined {
    const cache = this.cache!;
    const hot = hotPairs.get(cache) ?? {};
    const last = hot[lane];
    const same = last?.generation === this.generation && last.key === key;
    const row = cache.readVerified(key, same ? last.tag : undefined);
    if (!row) return;
    try {
      if (row.unchanged) {
        this.check();
        if (!same || this.metricVersions.get(lane) !== cache.evaluators[lane]) return;
        // Only immutable, previously validated projections reach this branch.
        // Each caller gets a fresh object even when it selects the same seat.
        return {
          range: seat => JSON.parse(last.ranges[seat]),
          root: last.root ? JSON.parse(last.root) : undefined,
        };
      }
      const pair = pairSchemas[lane].parse(row.value);
      this.validatePair(pair, path, lane);
      this.check();
      for (const report of pair.ranges) report.evaluation.cacheHit = true;
      this.metricVersions.set(lane, cache.evaluators[lane]);
      if (row.size <= 1024 * 1024) {
        hot[lane] = {
          generation: this.generation, key, tag: row.tag,
          ranges: [JSON.stringify(pair.ranges[0]), JSON.stringify(pair.ranges[1])],
          root: pair.root && JSON.stringify(pair.root),
        };
        hotPairs.set(cache, hot);
      }
      return { range: seat => pair.ranges[seat], root: pair.root };
    } catch {
      return;
    }
  }

  private async collectPair(
    hybrid: HybridReader,
    key: string,
    path: Path,
    lane: ValueLane,
    signal: AbortSignal,
    background: boolean,
  ): Promise<Pair> {
    const pair = await hybrid.readPair<ValueReport>(
      lane === "values" ? metricSchema : equitySchema,
      path,
      lane,
      signal,
      background,
    );
    const checkCurrent = () => {
      signal.throwIfAborted();
      this.check();
      if (hybrid !== this.hybrid)
        throw Object.assign(Error("Fixed-policy reader replaced"), { code: "POLICY_VALUE_CANCELLED" });
      return true;
    };
    checkCurrent();
    for (const seat of [0, 1] as const) {
      const r = pair.ranges[seat];
      // A projection contradicting the active job invalidates a completion
      // even when it was fetched solely to retain a background result.
      if (lane === "values" && r.evaluation.method !== "fixed-subtree-native/1")
        throw invalidProjection();
      try {
        exactPath(r.node, this.meta, path);
        checkRange(r, seat, lane === "values" ? "ready" : "equity-ready");
      } catch {
        throw invalidProjection();
      }
      const version = this.metricVersions.get(lane);
      if (version && version !== r.evaluation.evaluatorSha256)
        throw Object.assign(Error("Policy evaluator changed"), { code: "POLICY_VALUE_IDENTITY" });
      this.metricVersions.set(lane, r.evaluation.evaluatorSha256);
    }

    // A partial or unsupported native report is still returned to its
    // caller as-is, but cannot become durable evidence of completeness.
    try {
      this.validatePair(pair, path, lane);
    } catch {
      return pair;
    }
    // Before authenticating a new record, compare both projections with
    // the separate lazy reader. A warm hit needs no additional worker.
    for (const seat of [0, 1] as const) {
      const id = JSON.stringify([path, seat]);
      let expected = this.strategyDigests.get(id);
      if (!expected) {
        const source = await this.range(path, seat).catch(() => undefined);
        signal.throwIfAborted();
        this.check();
        if (!source) return pair;
        expected = this.strategyDigests.get(id) ?? strategyDigest(source);
      }
      if (strategyDigest(pair.ranges[seat]) !== expected) throw invalidProjection();
    }
    // Compression yields to other requests. Validate this exact flight again
    // before publication and before returning, including on storage failure.
    checkCurrent();
    await this.cache!.writeAsync(key, pair, checkCurrent);
    checkCurrent();
    return pair;
  }

  private async pairedRange(
    path: Path,
    seat: 0 | 1,
    lane: ValueLane,
    signal?: AbortSignal,
    completed?: HybridReader,
  ) {
    this.check();
    signal?.throwIfAborted();
    const key = this.cache!.key(this.identity, path, lane);
    let flight = this.flights.get(key);
    if (!flight || flight.controller.signal.aborted) {
      const pending = this.cache!.readBarrier(signal);
      if (pending) {
        await pending;
        signal?.throwIfAborted();
        this.check();
        flight = this.flights.get(key);
      }
    }
    if (flight && flight.waiters >= 8 && !completed)
      throw Object.assign(Error("Fixed-policy evaluator busy"), { code: "BUSY" });
    if (!flight || flight.controller.signal.aborted) {
      const hit = this.restore(key, path, lane);
      if (hit) return hit.range(seat);
      const controller = new AbortController();
      const run = (hybrid: HybridReader) =>
        this.collectPair(hybrid, key, path, lane, controller.signal, !!completed);
      const task = completed ? run(completed) : this.withHybrid(run, controller.signal);
      flight = { controller, task, waiters: 0 };
      this.flights.set(key, flight);
      const done = () => {
        if (this.flights.get(key) === flight) this.flights.delete(key);
        controller.abort();
      };
      void task.then(done, done);
    }
    flight.waiters++;
    let cancel: (() => void) | undefined;
    try {
      const aborted = new Promise<never>((_, reject) => {
        if (signal) {
          cancel = () => reject(signal.reason);
          signal.addEventListener("abort", cancel, { once: true });
          if (signal.aborted) cancel();
        }
      });
      const result = await Promise.race([flight.task, aborted]);
      signal?.throwIfAborted();
      this.check();
      return structuredClone(result.ranges[seat]);
    } finally {
      if (cancel) signal?.removeEventListener("abort", cancel);
      flight.waiters--;
      if (!flight.waiters) flight.controller.abort();
    }
  }
  private async saveRoot(hybrid: HybridReader, state: RootState) {
    if (!this.cache || !state.jobId || state.jobId === this.retainedJob) return;
    // Remain on this worker, even if another study is becoming active.
    // Retention is optional, but a contradictory job receipt invalidates
    // the observation itself. Do not publish or acknowledge a mixed pair.
    try {
      await this.pairedRange([], 0, "values", undefined, hybrid);
    } catch (error) {
      if (invalidReceipt(error)) throw error;
    }
    // Read-only or full disks must not cause repeated result extraction on every status poll.
    this.retainedJob = state.jobId;
  }
  async equityRange(path: Path, seat: 0 | 1, signal?: AbortSignal) {
    if (this.cache)
      return this.pairedRange([...path], seat, "equity", signal) as Promise<z.infer<typeof equitySchema>>;
    return this.hybridRange(equitySchema, path, seat, "equity", signal);
  }
  async rootEvaluation(action:RootAction):Promise<RootState>{
    this.check();
    if(this.hybrid&&!this.worker?.available())await this.stopMetrics();
    if(this.cache&&!this.hybrid?.protectsRoot()){
      const pending=this.cache.readBarrier();
      if(pending){
        await pending;
        this.check();
      }
    }
    if(this.cache&&!this.hybrid?.protectsRoot()){
      const key=this.cache.key(this.identity,[],"values");
      const hit=this.restore(key,[],"values");
      if(hit?.root)return hit.root;
    }
    if(action!=="start-root"&&!this.hybrid)return this.rootSnapshot??idleRoot(this.entry.manifestSha256);
    this.rootUsers++;
    let hybrid: HybridReader | undefined;
    try {
      hybrid=action==="start-root" ? await this.acquireHybrid() : this.hybrid!;
      // Status polls observe the cache without extending its lifetime.
      if (action !== "status") this.clearIdle();
      const next = await hybrid.rootCommand(action);
      if(next.status==="complete"&&this.hybrid===hybrid)await this.saveRoot(hybrid,next);
      this.check();
      if (hybrid !== this.hybrid) return this.rootSnapshot ?? idleRoot(this.entry.manifestSha256);
      if (next.status !== "idle" || !this.rootSnapshot) this.rootSnapshot = next;
      return this.rootSnapshot;
    } catch (error) {
      if (hybrid && hybrid === this.hybrid && invalidReceipt(error))
        await this.stopMetrics(undefined, "identity");
      throw hybridFailure(error);
    } finally {
      this.rootUsers--;
      this.armHybridIdle();
    }
  }
  async metricRange(
    path: Path,
    seat: 0 | 1,
    signal?: AbortSignal,
  ): Promise<Metrics> {
    this.check();
    signal?.throwIfAborted();
    if(this.cache)return this.pairedRange([...path],seat,"values",signal) as Promise<Metrics>;
    if(this.supportsHybrid())return this.hybridRange(metricSchema,path,seat,"values",signal);
    const snapshot = [...path],
      key = JSON.stringify([snapshot, seat]);
    let item = this.pending.get(key);
    if (!item) {
      if (this.pending.size >= 4 || pendingGlobal >= 8)
        throw Object.assign(Error("Fixed-policy evaluator busy"),{code:"BUSY"});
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
            this.host.metricDeadlineMs??120_000,
            this.window?"window-metrics":"lazy-metrics",
            this.host.metricBudgetBytes,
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
          r.evaluation.method!==(this.window?"explicit-river-window-fixed-policy/1":"fixed-subtree-native/1") ||
          (this.window&&r.evaluation.route!=="local") ||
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
          if(e instanceof OfflineReaderDeadline)throw Object.assign(Error("Fixed-policy value deadline"),{code:"POLICY_VALUE_TIMEOUT"});
          if(e instanceof Error&&/memory cannot be sampled/i.test(e.message))
            throw standaloneMetricError({error:"sample failed",reason:"VALUE_HOST_SAMPLE_FAILED"},this.window);
          if(e instanceof Error&&/resource budget|streaming limit|frontier exceeds/i.test(e.message))
            throw standaloneMetricError({error:"budget",reason:"VALUE_RESOURCE_LIMIT"},false);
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
    this.discardPairs();
    this.unregisterPressure?.();
    for(const flight of this.flights.values())flight.controller.abort();
    await Promise.all([this.releaseStrategy(), this.stopMetrics()]);
    await this.strategyTail;
  }
}

/** Determine layout from the bounded, digest-authenticated S3 manifest.
 *  This is format routing only; then the authoritative pinned Core reader
 *  checks index, source identity and every chunk on explicit import. */
export function policyArchiveLayout(file:string,digest:string):"policy-lossless-1"|"policy-explicit-river-window/1"|false {
  const fd=openSync(file,"r");
  try{
    const size=lstatSync(file).size;
    const head=Buffer.alloc(8);
    if(size<56||readSync(fd,head,0,8,0)!==8||head.toString()!=="RLSTUDY3")return false;
    const footer=Buffer.alloc(48);
    if(readSync(fd,footer,0,48,size-48)!==48||footer.subarray(40).toString()!=="RLSTUDY3")return false;
    const len=footer.readBigUInt64LE(32);
    if(len<1n||len>64n*1024n*1024n||len>BigInt(size-56))throw Error("Invalid policy archive index");
    const raw=Buffer.alloc(Number(len));
    if(readSync(fd,raw,0,raw.length,size-48-raw.length)!==raw.length)throw Error("Invalid policy archive index");
    const hash=createHash("sha256").update(raw).digest("hex");
    if(hash!==digest||hash!==footer.subarray(0,32).toString("hex"))throw Error("Archive manifest digest mismatch");
    const parsed=JSON.parse(raw.toString("utf8"));
    return parsed.layout==="policy-lossless-1"||parsed.layout==="policy-explicit-river-window/1"?parsed.layout:false;
  }finally{closeSync(fd);}
}

export function isLazyPolicyArchive(file:string,digest:string){return !!policyArchiveLayout(file,digest);}

/** An RLP conversion preserves its checkpoint metadata, not a convergence proof. */
export function policyImportSourceQuality(sourceKind:z.infer<typeof physicalMetaSchema>["sourceKind"],
  sourceQuality:z.infer<typeof physicalMetaSchema>["sourceQuality"]){
  if(sourceKind==="resident-policy/1")return {source:"GPU",rounds:sourceQuality.rounds};
  return {source:"CPU",scoreSource:sourceQuality.scoreSource,halfCbb:sourceQuality.halfCbb,
    targetMet:sourceQuality.targetMet,targetCbb:sourceQuality.targetCbb,solverTargetMet:sourceQuality.solverTargetMet,
    stop:sourceQuality.stop,rounds:sourceQuality.rounds};
}

export async function verifyPolicyImport(host:PolicyHost,entry:Entry){
  const reader=await PolicyArchiveReader.open(host,entry,600_000);
  try{
    await reader.verify();
    const meta=reader.meta;
    if(meta.sourceKind==="locked-river-window/1")return {
      archiveBytes:lstatSync(entry.archive).size,mode:"compact",manifestSha256:entry.manifestSha256,
      gameId:meta.gameId,board:meta.game.board,pot:Math.round(meta.game.potBb*100),nodes:meta.provenance.nodes,
      analysisProfile:profile,strategyEncoding:meta.strategyEncoding,sourceKind:meta.sourceKind,source:"Node Lock",
      layout:"policy-explicit-river-window/1",referenceStudyId:meta.provenance.referenceStudyId,
      referenceGameId:meta.provenance.referenceGameId,referenceContextId:meta.provenance.referenceContextId,
      referenceRoot:meta.provenance.referenceRoot,referencePath:meta.provenance.referencePath,
      referencePolicy:meta.provenance.referencePolicy,referenceEncoding:meta.provenance.referenceEncoding,
      referencePolicySha256:meta.provenance.referencePolicySha256,reportSha256:meta.provenance.referenceReportSha256,
      logicalPolicySha256:meta.provenance.policySha256,constraintSha256:meta.provenance.constraintSha256,
      lockMode:meta.mode,
    };
    return {archiveBytes:lstatSync(entry.archive).size,mode:"compact",manifestSha256:entry.manifestSha256,
      gameId:meta.gameId,board:meta.game.board,pot:Math.round(meta.game.potBb*100),nodes:meta.provenance.nodes,analysisProfile:profile,
      sourceManifestSha256:meta.provenance.sourceManifestSha256,
      strategyEncoding:meta.strategyEncoding,sourceKind:meta.sourceKind,qualityBasis:meta.qualityBasis,
      sourceQuality:meta.sourceQuality,...policyImportSourceQuality(meta.sourceKind,meta.sourceQuality)};
  }finally{await reader.close();}
}
