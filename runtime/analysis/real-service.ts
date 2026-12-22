import { remainingStacksFromCommitments } from "../../contracts/solver/remaining-stacks.ts";
import {
  queryPreflopStudy,
  handoffPreflopStudy,
} from "./preflop-study-source.ts";
import { completedStudyResult, describeStudy } from "./study-catalog.ts";
import { validateRangeWeights } from "../../src/modules/analysis/range-text.ts";
import { listStudySources, queryStudySource } from "./study-sources.ts";
import { validateStudy } from "./study-validation.ts";
import { studyRecordSchema } from "../../src/modules/analysis/study-library.ts";
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { nativeDistributionStatus, nativeEnginePath } from "../engines/native-distribution.ts";
import { z } from "zod";
import { researchSessionSchema } from "../../src/modules/analysis/research-context.ts";
import { widePostflopInputSchema } from "../../contracts/solver/wide-postflop.ts";
import {
  generalPostflopInputSchema,
  compressedPostflopInputSchema,
} from "../../contracts/solver/general-postflop.ts";
import {
  solverModel,
  allSolverModels,
  hasStreetMenus,
  queryModelCapability,
  usesPagedPath,
  usesNativeFile,
} from "../../contracts/solver/model-capabilities.ts";
import type {
  ResearchOrigin,
  ResearchSession,
} from "../../src/modules/analysis/research-context.ts";
import { fingerprintFile } from "../blob-file.ts";
import { DiskStore, hash, ref } from "../store.ts";
import { NativeNodeCache } from "../engines/native-access.ts";
import { TurnNodeCache } from "../engines/turn-access.ts";
import { TurnPageCache } from "../engines/turn-page-access.ts";
import { queryCompleteNode } from "../engines/query-session.ts";
import { writeCpuStudy } from "../engines/cpu-study.ts";
import { writeCpuStream } from "../engines/cpu-stream.ts";
import { turnPathSchema } from "../../contracts/solver/turn.ts";
import type { HuAttribution } from "../../src/modules/analysis/HuAttributionView.tsx";
import {
  closeResidentQueries,
  hasPinnedAttribution,
  queryNativeAttribution,
  querySelectedRiverAttribution,
} from "../engines/query-session.ts";
import { turnSelection, projectTurnPage } from "./turn-query.ts";
import { parseSolverInput, caseTreeHash } from "./model.ts";
import type { SolverInput } from "./model.ts";
import {
  assessSolverRangeCapacity,
  solverPositiveComboLimits,
} from "./solver-capacity.ts";
import {
  turnInputSchema,
  flopInputSchema,
  wideFlopInputSchema,
} from "../../contracts/solver/turn.ts";
import type { TurnPath } from "../../contracts/solver/turn.ts";
import { aggregateRows } from "./aggregate.ts";
import { exactFlopWeights, flopBoardKey } from "./flop-report-math.ts";
import { pageAttribution } from "../../src/modules/analysis/attribution-pages.ts";
import { explicitRiverSchema } from "../../contracts/solver/river-tree.ts";
import { readResidentStudy, residentStudyCandidates, residentStudyMedia } from "../engines/resident-study.ts";
import { OfflineStudies } from "./offline-study.ts";
import { startEngine } from "../engines/process-runner.ts";
import { assessCpuMemory } from "../engines/host-memory.ts";
import { cudaWorkerFromEnvironment } from "../engines/cuda-worker.ts";
import { cudaAlgorithm } from "../../contracts/solver/gpu-execution.ts";
import { checkActualIndependent, independentProductAlgorithm, independentProductMedia, independentProductInstalled, independentDefaultMemoryBytes,
  openActualIndependent, planActualIndependent, solveActualIndependent,
  type IndependentProductConfig } from "../engines/independent-product-backend.ts";
import type { IndependentArchiveReceipt } from "../engines/independent-schema8.mjs";
import { validateNode, validateRealArtifacts } from "./native-projection.ts";
import type { NativeNode } from "./native-projection.ts";
import {
  engineCommit,
  riverInputSchema,
} from "../../contracts/solver/engine.ts";
import {
  realContract,
  realSchemas,
  realReadTools,
  usesTurnPath,
} from "../../src/modules/analysis/real-domain.ts";
import type {
  RealSpec,
  RealJob,
  RealSolution,
  RealState,
  RealTool,
  RealInputs,
} from "../../src/modules/analysis/real-domain.ts";
import { contractVersion } from "../../src/modules/analysis/domain.ts";
import type {
  Ref,
  Reply,
  RuntimeState,
  RangeRecord,
} from "../../src/modules/analysis/domain.ts";
import {
  allCombos,
  handByCombo,
  handClasses,
  legalCombo,
  presets,
} from "../../src/modules/analysis/content.ts";

const terminal = new Set(["completed", "cancelled", "failed", "interrupted"]);
const comboMap = new Map(
  allCombos.flatMap((c) => [
    [c, c],
    [c.slice(2) + c.slice(0, 2), c],
  ]),
);
const normalizeCombo = (c: string) => {
  const value = comboMap.get(c);
  if (!value) throw new RealFault("VALIDATION_ERROR", `非法组合 ${c}`);
  return value;
};
function validCaseStreet(c: {
  board: string[];
  tree?: unknown;
  turn?: import("../../src/modules/analysis/real-domain.ts").AnalysisTurnProfile;
}) {
  if (!c.turn) return c.board.length === 5;
  if (c.tree) return false;
  if (hasStreetMenus(c.turn)) return [3, 4, 5].includes(c.board.length);
  if (c.turn.kind === "hu-wide-postflop/7")
    return (
      [3, 4].includes(c.board.length) &&
      !!c.turn.treeLines &&
      (c.board.length === 3 || c.turn.turnBets.every((n) => n === 0))
    );
  return (
    c.board.length ===
      (["hu-flop/5", "hu-flop/6"].includes(c.turn.kind) ? 3 : 4) &&
    (!["hu-flop/5", "hu-flop/6"].includes(c.turn.kind) || !!c.turn.flopBets)
  );
}
const unique = <T extends { ref: Ref }>(record: Record<string, T>) =>
  Object.entries(record)
    .filter(([k]) => !k.includes("@"))
    .map(([, v]) => v);
const save = <T extends { ref: Ref }>(record: Record<string, T>, value: T) => {
  if (record[value.ref.id])
    record[`${value.ref.id}@${record[value.ref.id].ref.version}`] =
      record[value.ref.id];
  record[value.ref.id] = value;
};
export function getFixed<T extends { ref: Ref }>(
  record: Record<string, T>,
  value: Ref,
): T {
  const result = record[`${value.id}@${value.version}`] ?? record[value.id];
  if (!result || result.ref.contentHash !== value.contentHash)
    throw new RealFault("NOT_FOUND", "固定引用缺失或已损坏");
  return result;
}
export class RealFault extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const demand = (condition: unknown, code: string, message: string) => {
  if (!condition) throw new RealFault(code, message);
};

export class RealAnalysisService {
  readonly offlineStudies = new OfflineStudies(() => !this.store.state.independent && !this.stopped);
  private savingStudy = false;

  async saveCpuStudy(raw: unknown, signal: AbortSignal) {
    const a = z
      .object({
        solutionId: z.string().max(120),
        contentHash: z.string().regex(/^[a-f0-9]{64}$/),
        path: turnPathSchema,
      })
      .strict()
      .parse(raw);
    const s = this.store.state;
    if (
      s.independent ||
      this.stopped ||
      this.independentProduct ||
      this.savingStudy
    )
      throw Error("当前会话无法保存 CPU 研究档");
    const solution = this.find(s, "solutions", a.solutionId);
    const spec = getFixed(s.real!.specs, solution.spec);
    const input = this.input(s, spec);
    const version = input.schemaVersion;
    const native = getFixed(s.artifacts, solution.native);
    if (
      solution.ref.contentHash !== a.contentHash ||
      solution.algorithm !== "upstream-dcfr-gamma3-v1" ||
      spec.engineCommit !== engineCommit ||
      native.mediaType !== "application/x-riverline-native" ||
      !usesPagedPath(solution.queryModel) ||
      (version !== 4 &&
        version !== 5 &&
        version !== 6 &&
        version !== 7 &&
        version !== 8 &&
        version !== 9)
    )
      throw Error("请选择当前 CPU 计算的多街固定解");
    const summary = this.artifact<{ privateCards: [string[], string[]] }>(
      s,
      solution.summary,
    );
    const prefix = a.path.slice(
      0,
      a.path.map((p) => p.kind).lastIndexOf("deal") + 1,
    );
    const context = {
      ...(usesNativeFile(solution.queryModel)
        ? { nativeFile: join(this.store.directory, "blobs", native.hash) }
        : { bytes: this.store.getBytes(native.hash) }),
      nativeHash: native.hash,
      inputHash: spec.inputHash,
      counts: solution.handCounts,
      cards: summary.privateCards,
      board: input.board,
    };
    let deadlineAtUnixMs = Date.now() + 120_000;
    this.savingStudy = true;
    try {
      const saved = await this.offlineStudies.savedCpu(a.contentHash, prefix);
      if (this.stopped || this.store.state.independent || signal.aborted)
        throw Error("保存已取消");
      if (saved) return saved;
      const folder = join(this.store.directory, "cpu-studies");
      const origin = {
        solution: a.contentHash,
        pot: input.pot,
        stack: input.stack,
        algorithm: solution.algorithm,
        rounds: solution.iterations,
        quality: solution.quality,
        inputSha256: spec.inputHash,
        binaryHash: solution.binaryHash,
        prefix,
      };
      const read = async (path: TurnPath) => {
        if (this.stopped || this.store.state.independent || signal.aborted)
          throw Error("保存已取消");
        if (Date.now() >= deadlineAtUnixMs)
          throw Error("研究档保存超时，请在下一街保存。");
        return queryCompleteNode({ ...context, version }, path, {
          deadlineAtUnixMs,
          signal,
        });
      };
      const host = this.offlineStudies.streamHost;
      let full;
      if (
        host &&
        !prefix.length &&
        input.board.length === 3 &&
        (input.schemaVersion === 8 || input.schemaVersion === 9)
      ) {
        deadlineAtUnixMs = Date.now() + 1_800_000;
        full = await writeCpuStream(
          host,
          folder,
          origin,
          input.streetMenus,
          read,
          signal,
        );
      }
      deadlineAtUnixMs = Date.now() + 120_000;
      const result =
        full ?? (await writeCpuStudy(folder, origin, read, signal));
      const key = await this.offlineStudies.addCpu(
        result.archive,
        result.manifestSha256,
      );
      return {
        key,
        format: full ? "S2" : "S1",
        manifestSha256: result.manifestSha256,
        nodes: result.nodes,
      };
    } finally {
      this.savingStudy = false;
    }
  }

  private readonly residentStudies = new Map<string, ReturnType<typeof readResidentStudy>>();

  private openResidentStudy(s: RuntimeState, solution: RealSolution) {
    if (getFixed(s.artifacts,solution.native).mediaType !== residentStudyMedia) return undefined;
    const { identity } = this.artifact<{identity:string}>(s,solution.native);
    const study = this.residentStudies.get(identity);
    if (!study) throw new RealFault("ARTIFACT_INCOMPLETE","本地解库已移动或不兼容，请恢复到配置的解库目录。");
    return study;
  }

  discoverResidentStudies(root: string) {
    const errors: string[] = [];
    for (const path of residentStudyCandidates(root)) {
      try { this.installResidentStudy(path); }
      catch (error) { errors.push(error instanceof Error ? error.message : "Invalid resident study"); }
    }
    return errors;
  }

  private installResidentStudy(path: string) {
    const book=readResidentStudy(path,true);
    const identity=hash([book.marker.manifestSha256,book.marker.indexSha256]);
    if(this.residentStudies.has(identity))return;
    const next=structuredClone(this.store.state);
    const state=this.state(next),id=`study-gpu-${identity.slice(0,32)}`;
    if(!state.studies?.[id]){
      const name="GPU · 8♥ 7♦ 2♣ · 三街双尺度";
      const pack=(arr:number[])=>arr.map(x=>x+"%").join(",");
      const menus={
        flop:[book.manifest.flopOptions,book.manifest.flopOptions],
        turn:[book.manifest.turnOptions,book.manifest.turnOptions],
        river:[book.manifest.bbOptions,book.manifest.sbOptions],
      };
      const streetMenus=Object.fromEntries(Object.entries(menus).map(([street,pair])=>
        [street,pair.map(x=>({bet:pack(x),raise:"@1:60%"}))]));
      const weights=book.ranges.map(r=>Object.fromEntries(Object.entries(r)
        .map(([c,w])=>[c,Math.round(w*10000)])));
      const common={workspaceId:next.workspaceId,expectedRevision:next.revision,requestId:crypto.randomUUID()};
      const nativeCase=this.dispatch(next,"real_case_create",{
        ...common,name,board:book.board,pot:2000,stack:9000,betPercent:"33",
        ranges:weights,turn:{kind:"hu-general-postflop/8",streetMenus},
      },[]) as import("../../src/modules/analysis/real-domain.ts").RealCase;
      const generated=this.dispatch(next,"real_spec_create",{
        ...common,caseId:nativeCase.ref.id,maxIterations:256,maxSeconds:240,targetNashConvPotFraction:0.01,
      },[]) as RealSpec;
      const {ref:_unused,...prior}=generated;
      const specData={...prior,engineCommit:book.marker.nativeTreeSourceCommit,algorithm:"riverline-resident-cfr-plus-replay/1"};
      const spec={...specData,ref:ref("real-spec",specData)};
      state.specs[spec.ref.id]=spec;
      const commitArtifact=this.put(next,Buffer.from(JSON.stringify({identity})),residentStudyMedia);
      const summary=this.put(next,Buffer.from(JSON.stringify({
        privateCards:book.privateCards,origin:"resident-gpu-frozen-study", halfNashConvPct:book.manifest.halfNashConvPct,
        storage:"fp32-banks",metrics:"strategy-reach-and-reconstructed-river-equity",
      })));
      const half=book.manifest.halfNashConvPct*0.2;
      const solutionData:Omit<RealSolution,"ref">={
        spec:spec.ref,dataKind:"engine-computed",execution:"completed",
        coverage:"complete-supported-model",availability:"available",quality:"target-met",
        exploitabilityBb:half,nashConvBb:2*half,iterations:256,stopReason:"fixed-iteration-validated",
        engineCommit:spec.engineCommit,algorithm:spec.algorithm,binaryHash:book.marker.kernelSha256,
        native:commitArtifact,summary,nodes:[],queryModel:"native-general-postflop-paged/8",
        handCounts:book.manifest.rangeWidths,
        metricDefinition:{unit:"bb",origin:"current-node",invested:"sunk",uncalledRefund:"included-in-terminal-ev",
          rake:"none",distribution:"compatible-joint-weights-conditioned-on-path",quality:"unraked-nashconv-equals-two-times-native-exploitability"},
      };
      const solution={...solutionData,ref:ref("real-solution",solutionData)};
      state.solutions[solution.ref.id]=solution;
      const jobData={spec:spec.ref,attempt:1,backend:"cuda" as const,status:"completed" as const,
        iterations:256,exploitabilityBb:half,events:[{status:"completed",at:new Date().toISOString()}],result:solution.ref};
      const job={...jobData,ref:ref("real-job",jobData)};
      state.jobs[job.ref.id]=job;
      const draftWeights=weights.map(r=>Object.entries(r).map(([c,w])=>`${c}:${w/100}`).join("\n"));
      const study=studyRecordSchema.parse({id,version:1,name,workspaceId:next.workspaceId,updated:new Date().toISOString(),
        input:{draft:{name,board:book.board.join(" "),pot:"20",stack:"90",model:"general",
          streetMenus:JSON.stringify(streetMenus),oop:draftWeights[0],ip:draftWeights[1]},
          caseRef:nativeCase.ref,jobId:job.ref.id,view:{solution:solution.ref,path:[],turnPath:[],labels:[],
            player:0,hand:"AA",hero:"AsAh",metric:"strategy",showAll:true,offset:0}}});
      validateStudy(state,study,next.workspaceId);
      (state.studies??={})[id]=study;
      this.store.commit(next);
    }
    this.residentStudies.set(identity,book);
  }
  private evResults = new Map<string, HuAttribution>();
  private evSnapshot?: { query: string; data: HuAttribution };
  private sourceResults = new Map<
    string,
    Awaited<ReturnType<typeof queryStudySource>>
  >();
  createResearch(origin: ResearchOrigin): ResearchSession {
    demand(
      !this.store.state.independent,
      "INFORMATION_RESTRICTED",
      "作答期间不能创建研究上下文",
    );
    const next = structuredClone(this.store.state),
      state = this.state(next);
    demand(
      Object.keys(state.research ?? {}).length < 2000,
      "RESOURCE_LIMIT",
      "研究会话已达容量，请先备份与整理",
    );
    const session = researchSessionSchema.parse({
      id: `research-${crypto.randomUUID()}`,
      version: 1,
      origin,
      mode: "original",
      view: origin.original,
    });
    demand(
      origin.workspaceId === next.workspaceId,
      "VALIDATION_ERROR",
      "研究原点工作区不同",
    );
    this.validateResearch(state, session);
    (state.research ??= {})[session.id] = session;
    this.store.commit(next);
    return session;
  }
  private validateResearch(state: RealState, session: ResearchSession) {
    demand(
      Buffer.byteLength(JSON.stringify(session)) <= 110000,
      "RESOURCE_LIMIT",
      "研究上下文超过单次恢复上限，请缩短草稿文本",
    );
    const { origin } = session;
    if (origin.original) {
      const solution = getFixed(state.solutions, origin.original.solution);
      const spec = getFixed(state.specs, solution.spec);
      demand(
        !!origin.specRef &&
          hash(origin.specRef) === hash(spec.ref) &&
          !!origin.caseRef &&
          hash(origin.caseRef) === hash(spec.situation),
        "VALIDATION_ERROR",
        "原点与固定解引用不一致",
      );
    }
    for (const view of [
      origin.original,
      session.view,
      session.hypothesis?.view,
    ]) {
      if (!view) continue;
      const solution = getFixed(state.solutions, view.solution);
      const turn = usesTurnPath(solution.queryModel);
      demand(
        turn ? view.path.length === 0 : view.turnPath.length === 0,
        "VALIDATION_ERROR",
        "浏览路径与模型不同",
      );
      normalizeCombo(view.hero);
    }
    if (session.mode === "original" && session.view)
      demand(
        !!origin.original &&
          hash(session.view.solution) === hash(origin.original.solution),
        "VALIDATION_ERROR",
        "原决策模式不能替换固定解",
      );
    const hypothesis = session.hypothesis;
    if (session.mode === "hypothesis" && session.view)
      demand(
        !!hypothesis?.view && hash(session.view) === hash(hypothesis.view),
        "VALIDATION_ERROR",
        "假设浏览位置与分支不同",
      );
    if (hypothesis?.caseRef) getFixed(state.cases, hypothesis.caseRef);
    if (hypothesis?.view) {
      const spec = getFixed(
        state.specs,
        getFixed(state.solutions, hypothesis.view.solution).spec,
      );
      demand(
        !!hypothesis.caseRef &&
          hash(spec.situation) === hash(hypothesis.caseRef),
        "VALIDATION_ERROR",
        "假设输入与解不匹配",
      );
    }
    if (hypothesis?.jobId) {
      const job = state.jobs[hypothesis.jobId];
      demand(
        !!job &&
          !!hypothesis.caseRef &&
          hash(getFixed(state.specs, job.spec).situation) ===
            hash(hypothesis.caseRef),
        "VALIDATION_ERROR",
        "假设作业与输入不匹配",
      );
    }
  }
  private active?: { jobId: string; run: {cancel():void;interrupt():void;result:Promise<unknown>} };
  private stopped = false;
  private nativeNodes = new NativeNodeCache();
  private turnNodes = new TurnNodeCache();
  private turnPages = new TurnPageCache();
  constructor(private store: DiskStore, private independentProduct?: IndependentProductConfig) {
    mkdirSync(join(store.directory, "real-jobs"), { recursive: true });
    mkdirSync(join(store.directory, "real-preflight"), { recursive: true });
    if (
      store.state.real &&
      Object.values(store.state.real.jobs).some((j) => !terminal.has(j.status))
    ) {
      const next = structuredClone(store.state);
      this.recover(next);
      store.commit(next);
    }
  }
  private state(s: RuntimeState): RealState {
    return (s.real ??= {
      contract: realContract,
      cases: {},
      specs: {},
      jobs: {},
      solutions: {},
    });
  }
  recover(s: RuntimeState) {
    if (s.real)
      for (const job of Object.values(s.real.jobs))
        if (!terminal.has(job.status)) {
          job.status = "interrupted";
          job.error = "业务运行时或导入已中断原进程；请按固定规格重试";
          job.events.push({ status: job.status, at: new Date().toISOString() });
        }
  }
  busy() {
    return !!this.active;
  }
  private closing?: Promise<void>;
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.stopped = true;
    const run = this.active?.run;
    run?.interrupt();
    // The native search slot remains owned until the interrupted child exits.
    this.closing = Promise.allSettled([
      run?.result,
      closeResidentQueries(),
      this.offlineStudies.close(),
    ]).then(() => {});
    return this.closing;
  }
  capabilities() {
    const distribution = nativeDistributionStatus();
    return {
      contract: realContract,
      dataKind: "engine-computed",
      engineCommit: this.independentProduct?.pin.sourceCommit ?? engineCommit,
      installed: this.independentProduct ? independentProductInstalled(this.independentProduct) : distribution.available,
      distribution: this.independentProduct
        ? { mode: "independent-cpu", solverCommit: this.independentProduct.pin.sourceCommit }
        : distribution.available
          ? { mode: distribution.mode, solverCommit: distribution.solverCommit }
          : { mode: distribution.mode, reason: distribution.reason },
      model: this.independentProduct
        ? "Riverline independent CPU, HU bounded postflop; legacy fallback disabled."
        : "HU schema8: uncompressed all-street menus, 2GiB/600s; independent schema9: compressed all-street research, 4GiB/600s, not real-time qualified. Legacy schema1–7 retain their trees; no safe subgame, rake, bunching or multiplayer equilibrium",
      models: this.independentProduct ? allSolverModels().filter(model=>model.version>=8) : allSolverModels(),
      capabilities: [
        { id: "HU-preflop", status: "unsupported" },
        {
          id: "HU-postflop",
          status: "verified-explicit-river-and-bounded-turn-flop",
          streets: ["river", "turn", "flop"],
        },
        { id: "6max-preflop", status: "unsupported" },
        { id: "6max-headsup-postflop", status: "unsupported" },
        { id: "multiway-postflop", status: "unsupported" },
      ],
      limits: {
        computeSlots: 1,
        queued: 4,
        positiveCombosPerPlayer: solverPositiveComboLimits.river,
        explicitRiverPositiveCombosPerPlayer:
          solverPositiveComboLimits.explicitRiver,
        turnPositiveCombosPerPlayer: solverPositiveComboLimits.turn,
        flopPositiveCombosPerPlayer: solverPositiveComboLimits.flop,
        wideFlopPositiveCombosPerPlayer: solverPositiveComboLimits.wideFlop,
        wideFlopMemoryBytes: 2147483648,
        wideFlopMaxSeconds: 600,
        widePostflopFlopPositiveCombosPerPlayer: 1176,
        widePostflopTurnPositiveCombosPerPlayer: 1128,
        widePostflopMemoryBytes: 2147483648,
        compressedPostflopMemoryBytes: solverModel(9).maxMemoryBytes,
        compressedPostflopMaxSeconds: solverModel(9).maxSeconds,
        compressedPostflopStorage: "upstream-u16",
        compressedPostflopRealtimeQualified: false,
        widePostflopMaxSeconds: 600,
        legacyTurnPositiveCombosPerPlayer: solverPositiveComboLimits.legacyTurn,
        explicitTreeLines: 32,
        treeLineDepth: 12,
        queryPathDepth: 16,
        nativeQuerySlots: 2,
        cachedNodes: 8,
        queryPage: 200,
        maxIterations: 100000,
        memoryEstimateBytes: 268435456,
        hardMemoryIsolation: false,
        resume: false,
      },
      quality:
        "NashConv = 2 × native exploitability; defined for this unraked two-player zero-sum subgame",
    };
  }
  private find<K extends "cases" | "specs" | "jobs" | "solutions">(
    s: RuntimeState,
    group: K,
    id: string,
  ): NonNullable<RuntimeState["real"]>[K][string] {
    const record = this.state(s)[group];
    let value = Object.hasOwn(record, id) ? record[id] : undefined;
    if (!value && id.includes("@")) {
      const split = id.lastIndexOf("@"),
        latest = Object.hasOwn(record, id.slice(0, split))
          ? record[id.slice(0, split)]
          : undefined;
      if (latest?.ref.version === Number(id.slice(split + 1))) value = latest;
    }
    if (!value) throw new RealFault("NOT_FOUND", `${group} 固定对象不存在`);
    return value as RealState[K][string];
  }
  private artifact<T>(s: RuntimeState, reference: Ref): T {
    const a = getFixed(s.artifacts, reference);
    return JSON.parse(this.store.getBytes(a.hash).toString("utf8")) as T;
  }
  private put(
    s: RuntimeState,
    bytes: Buffer,
    mediaType = "application/json",
  ): Ref {
    const a = this.store.artifact(bytes, mediaType);
    s.artifacts[a.ref.id] = a;
    return a.ref;
  }
  private input(s: RuntimeState, spec: RealSpec): SolverInput {
    const a = getFixed(s.artifacts, spec.input);
    demand(
      a.hash === spec.inputHash,
      "ARTIFACT_INCOMPLETE",
      "规格输入指纹不匹配",
    );
    const raw = this.artifact<{ schemaVersion: number }>(s, spec.input);
    return parseSolverInput(raw);
  }
  private treeEstimates = new Map<string, number>();
  private preflight(s: RuntimeState, spec: RealSpec) {
    const input = this.input(s, spec);
    if (this.independentProduct) {
      try {
        if(!independentProductInstalled(this.independentProduct))
          return {supported:false,code:"ENGINE_UNAVAILABLE",reason:"Verified independent CPU engine is not installed."};
        if(spec.engineCommit!==this.independentProduct.pin.sourceCommit || spec.algorithm!==independentProductAlgorithm)
          throw Error("Create a new spec for the selected native CPU engine.");
        const {plan}=planActualIndependent(input,{jobId:"preflight",attempt:1});
        return {supported:true,engineAdmission:"not-checked",inputHash:spec.inputHash,timeoutMs:plan.timeoutMs,memoryLimitBytes:plan.requiredMemoryBytes};
      } catch(error) {
        return {supported:false,code:"UNSUPPORTED_INPUT",reason:error instanceof Error?error.message:String(error)};
      }
    }
    if (spec.engineCommit !== engineCommit || spec.algorithm !== "upstream-dcfr-gamma3-v1")
      return { supported:false, code:"UNSUPPORTED_INPUT", reason:"该计算规格属于其他引擎，请从原局面新建计算。" };
    const distribution = nativeDistributionStatus();
    if (!distribution.available)
      return {
        supported: false,
        code: "ENGINE_UNAVAILABLE",
        reason: distribution.reason,
      };
    const binary = distribution.solver;
    const capacity = assessSolverRangeCapacity(
      input.schemaVersion,
      input.ranges,
    );
    if (!capacity.supported)
      return {
        supported: false,
        code: "UNSUPPORTED_INPUT",
        reason: `当前模型上限为每方 ${capacity.limit} 个正权重组合；未删减输入`,
      };
    const cpuCheck = (estimatedBytes: number) => {
      const memoryLimitBytes = input.limits.maxMemoryBytes;
      const cpuMemory = assessCpuMemory(estimatedBytes, memoryLimitBytes);
      const cudaConfigured = input.schemaVersion === 8 && input.board.length >= 4 &&
        cudaWorkerFromEnvironment() !== undefined;
      const metadata = { estimatedBytes, memoryLimitBytes, cpuMemory, cudaConfigured };
      return cpuMemory.fits
        ? { ...metadata, supported: true as const, model: spec.scope, inputHash: spec.inputHash }
        : { ...metadata, supported: false as const, code: "RESOURCE_LIMIT", reason: cpuMemory.reason };
    };
    const engine = statSync(binary);
    const estimateKey = `${engine.size}:${engine.mtimeMs}:${spec.inputHash}`;
    const cached = this.treeEstimates.get(estimateKey);
    if (cached !== undefined) return cpuCheck(cached);
    const minimum = assessCpuMemory(0, input.limits.maxMemoryBytes);
    if (!minimum.fits)
      return { supported: false as const, code: "RESOURCE_LIMIT", reason: minimum.reason };
    const path = join(
      this.store.directory,
      "real-preflight",
      `${spec.inputHash}.json`,
    );
    const bytes = this.store.getBytes(getFixed(s.artifacts, spec.input).hash);
    if (!existsSync(path)) writeFileSync(path, bytes, { flag: "wx" });
    demand(
      hash(readFileSync(path)) === spec.inputHash,
      "ARTIFACT_INCOMPLETE",
      "预检输入损坏",
    );
    const result = spawnSync(
      binary,
      [solverModel(input.schemaVersion).preflight, path],
      {
        windowsHide: true,
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 65536,
      },
    );
    if (result.status !== 0)
      return {
        supported: false,
        code: "UNSUPPORTED_INPUT",
        reason:
          result.stderr?.trim() || result.error?.message || "原生预检失败",
      };
    const data = z
      .object({ ok: z.literal(true), estimatedBytes: z.number().int().nonnegative() })
      .parse(JSON.parse(result.stdout));
    if (this.treeEstimates.size >= 64) {
      const oldest = this.treeEstimates.keys().next().value;
      if (oldest !== undefined) this.treeEstimates.delete(oldest);
    }
    this.treeEstimates.set(estimateKey, data.estimatedBytes);
    return cpuCheck(data.estimatedBytes);
  }
  followRanges(s: RuntimeState) {
    if (!s.real) return;
    for (const item of unique(s.real.cases)) {
      const ranges = item.ranges.map((r) => s.ranges[r.id]?.ref ?? r) as [
        Ref,
        Ref,
      ];
      if (ranges.some((r, p) => r.contentHash !== item.ranges[p].contentHash)) {
        const { ref: old, ...payload } = item;
        const next = { ...payload, ranges };
        save(s.real.cases, {
          ...next,
          ref: ref("real-case", next, old.id, old.version + 1),
        });
      }
    }
  }
  async executeAsync(
    name: RealTool,
    raw: unknown,
    exposeResults = true,
  ): Promise<Reply> {
    try {
      const parsed = realSchemas[name].safeParse(raw);
      if (
        !parsed.success ||
        parsed.data.workspaceId !== this.store.state.workspaceId ||
        this.store.state.independent
      )
        return this.execute(name, raw);
      if (
        !realReadTools.has(name) &&
        this.store.state.receipts[`${name}:${parsed.data.requestId}`]
      )
        return this.execute(name, raw);
      if (name === "real_study_source_query") {
        if(this.independentProduct) throw new RealFault("UNSUPPORTED_INPUT","This source has no independent study adapter.");
        const a = realSchemas.real_study_source_query.parse(raw);
        const data = await queryStudySource(nativeEnginePath("solver"), this.store.directory, a);
        const key = hash(raw);
        this.sourceResults.set(key, data);
        try {
          return this.execute(name, raw, exposeResults);
        } finally {
          this.sourceResults.delete(key);
        }
      }
      if (name === "real_ev_attribution") {
        if(this.independentProduct) throw new RealFault("UNSUPPORTED_INPUT","The independent engine does not provide terminal attribution in this build.");
        demand(
          !this.store.state.independent,
          "INFORMATION_RESTRICTED",
          "独立作答期间不可读取分析证据",
        );
        demand(
          hasPinnedAttribution(),
          "UNSUPPORTED_INPUT",
          "当前引擎未安装终局 EV 构成",
        );
        const a = realSchemas.real_ev_attribution.parse(raw);
        const state = this.store.state;
        const solution = this.find(state, "solutions", a.solutionId);
        if (this.isIndependentSolution(state,solution))
          throw new RealFault("UNSUPPORTED_INPUT","此研究未保存终局归因，请从原局面重新计算。");
        const version = queryModelCapability(solution.queryModel)?.version;
        demand(
          usesTurnPath(solution.queryModel) &&
            (version === 4 ||
              version === 5 ||
              version === 6 ||
              version === 7 ||
              version === 8 ||
              version === 9),
          "UNSUPPORTED_INPUT",
          "当前解不支持终局 EV 构成",
        );
        const spec = getFixed(state.real!.specs, solution.spec);
        const native = getFixed(state.artifacts, solution.native);
        const summary = this.artifact<{ privateCards: [string[], string[]] }>(
          state,
          solution.summary,
        );
        const board = this.input(state, spec).board;
        demand(
          board.length + a.path.filter((step) => step.kind === "deal").length >=
            4,
          "UNSUPPORTED_INPUT",
          "终局 EV 构成仅适用于转牌和河牌",
        );
        const context = {
          ...(usesNativeFile(solution.queryModel)
            ? { nativeFile: join(this.store.directory, "blobs", native.hash) }
            : { bytes: this.store.getBytes(native.hash) }),
          nativeHash: native.hash,
          inputHash: spec.inputHash,
          counts: solution.handCounts,
          cards: summary.privateCards,
          board,
          version: version as 4 | 5 | 6 | 7 | 8 | 9,
        };
        const budget = {
          deadlineAtUnixMs: Date.now() + 15000,
          signal: AbortSignal.timeout(15000),
        };
        const chosen =
          a.riverCards ?? (a.riverCard ? [a.riverCard] : undefined);
        demand(
          !(a.riverCards && a.riverCard) &&
            (a.actionIndex === undefined || chosen !== undefined),
          "UNSUPPORTED_INPUT",
          "只有指定某张或某组河牌时，才能传入运行时行动。",
        );
        const queryKey = hash({
          solution: solution.ref,
          path: a.path,
          player: a.player,
          limit: a.limit,
          chosen,
          actionIndex: a.actionIndex,
        });
        const replyPage = (data: HuAttribution) => {
          const key = hash(raw);
          this.evResults.set(
            key,
            pageAttribution(data, a.offset, a.rowLimit, queryKey),
          );
          try {
            return this.execute(name, raw, exposeResults);
          } finally {
            this.evResults.delete(key);
          }
        };
        if (this.evSnapshot?.query === queryKey)
          return replyPage(this.evSnapshot.data);
        const task = chosen
          ? querySelectedRiverAttribution(
              context,
              a.path,
              chosen,
              a.player,
              a.limit,
              a.actionIndex,
              budget,
            ).then(({ rows, visitedNodes, action }) => ({
              visitedNodes,
              referenceEv: undefined,
              rows: rows.map(({ event: _, ...row }) => row),
              runout: {
                card: chosen[0],
                cards: chosen,
                action,
                eventByCombo: Object.fromEntries(
                  rows.map((row) => [
                    [row.combo.slice(0, 2), row.combo.slice(2)].sort().join(""),
                    row.event,
                  ]),
                ),
              },
            }))
          : queryNativeAttribution(context, a.path, a.limit, budget).then(
              (data) => ({
                visitedNodes: data.visitedNodes,
                referenceEv: data.referenceEv,
                runout: undefined,
                rows: data.sides
                  .find((side) => side.player === a.player)!
                  .rows.map((row) =>
                    row.coverage === "available"
                      ? {
                          ...row,
                          contributions: row.contributions.map((v) => v / 100),
                          totalEv: row.totalEv / 100,
                          nodeEv: row.nodeEv / 100,
                          ...(row.cachedNodeEv === undefined
                            ? {}
                            : { cachedNodeEv: row.cachedNodeEv / 100 }),
                        }
                      : row,
                  ),
              }),
            );
        const data = await task.catch((error: unknown) => {
          // The query transport labels every native error UNSUPPORTED_INPUT.
          // Classify the actual native cause before treating a node as unsupported.
          const message = String(error).replace(
            /^(?:Error:\s*)?UNSUPPORTED_INPUT:\s*(?=[a-z]+-[a-z]+:)/,
            "",
          );
          if (
            /attribution traversal node budget|指定河牌归因超出节点预算/i.test(
              message,
            )
          )
            throw new RealFault("RESOURCE_LIMIT", "归因遍历超出节点预算。");
          if (/budget.exhausted|deadline|timed out/i.test(message))
            throw new RealFault(
              "RESOURCE_LIMIT",
              "归因查询超过时间上限。可少选河牌，或进入更深的行动节点再读。",
            );
          if (/resource.limit/i.test(message))
            throw new RealFault(
              "RESOURCE_LIMIT",
              "求解或其他查询正在占用资源。请稍后重新读取。",
            );
          if (/numerical.error|conservation/i.test(message))
            throw new RealFault(
              "ARTIFACT_INCOMPLETE",
              "整批归因未通过概率或 EV 守恒校验，未展示结果。可改选较少的河牌出张；选出张后的结果只代表该条件。",
            );
          if (/unsupported.input/i.test(message))
            throw new RealFault(
              "UNSUPPORTED_INPUT",
              "当前节点不支持终局 EV 构成。",
            );
          throw new RealFault(
            "ARTIFACT_INCOMPLETE",
            "未能验证此节点的终局 EV 构成，未展示不完整结果。",
          );
        });
        const result: HuAttribution = {
          solution: solution.ref,
          player: a.player,
          visitedNodes: data.visitedNodes,
          limit: a.limit,
          unit: "bb",
          rows: data.rows,
          runout: data.runout,
          referenceEv: data.referenceEv,
        };
        this.evSnapshot = { query: queryKey, data: result };
        return replyPage(result);
      }
      if (name === "real_turn_solution_query") {
        const a = parsed.data as RealInputs["real_turn_solution_query"],
          solution = this.find(this.store.state, "solutions", a.solutionId);
        if (this.openResidentStudy(this.store.state,solution))
          return this.execute(name,raw,exposeResults);
        if (this.isIndependentSolution(this.store.state,solution))
          return this.execute(name, raw, exposeResults);
        if (this.independentProduct) throw new RealFault("UNSUPPORTED_INPUT","Legacy engine fallback is disabled.");
        demand(
          usesTurnPath(solution.queryModel),
          "UNSUPPORTED_INPUT",
          "此工具只读取转牌版本化路径",
        );
        const spec = getFixed(this.store.state.real!.specs, solution.spec),
          native = getFixed(this.store.state.artifacts, solution.native),
          summary = this.artifact<{ privateCards: [string[], string[]] }>(
            this.store.state,
            solution.summary,
          );
        const context = {
          ...(usesNativeFile(solution.queryModel)
            ? { nativeFile: join(this.store.directory, "blobs", native.hash) }
            : { bytes: this.store.getBytes(native.hash) }),
          nativeHash: native.hash,
          inputHash: spec.inputHash,
          counts: solution.handCounts,
          cards: summary.privateCards,
          board: this.input(this.store.state, spec).board,
          version: queryModelCapability(solution.queryModel)!.version as
            | 4
            | 5
            | 6
            | 7
            | 8,
        };
        if (usesPagedPath(solution.queryModel)) {
          const input = this.input(this.store.state, spec);
          await this.turnPages.prepare(
            context,
            a.path,
            turnSelection(input, summary.privateCards, a).selection,
          );
        } else
          await this.turnNodes.prepare(
            { ...context, bytes: this.store.getBytes(native.hash) },
            a.path,
          );
      }
      if (
        [
          "real_solution_query",
          "real_range_aggregate",
          "real_range_derive",
        ].includes(name)
      ) {
        const args = parsed.data as RealInputs["real_solution_query"];
        const solution = this.find(
          this.store.state,
          "solutions",
          args.solutionId,
        );
        if (solution.queryModel === "native-paged/2") {
          const spec = getFixed(this.store.state.real!.specs, solution.spec),
            native = getFixed(this.store.state.artifacts, solution.native);
          const summary = this.artifact<{ privateCards: [string[], string[]] }>(
            this.store.state,
            solution.summary,
          );
          await this.nativeNodes.prepare(
            {
              bytes: this.store.getBytes(native.hash),
              nativeHash: native.hash,
              inputHash: spec.inputHash,
              counts: solution.handCounts,
              cards: summary.privateCards,
            },
            args.path,
          );
        }
      }
      // Recheck current identity, permissions and revisions after the external reader returns.
      return this.execute(name, raw, exposeResults);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code =
        error instanceof RealFault
          ? error.code
          : ([
              "RESOURCE_LIMIT",
              "UNSUPPORTED_INPUT",
              "ARTIFACT_INCOMPLETE",
            ].find((c) => message.includes(c)) ?? "ARTIFACT_INCOMPLETE");
      return {
        ok: false,
        code,
        message,
        currentRevision: this.store.state.revision,
        retryable: code === "RESOURCE_LIMIT",
      };
    }
  }
  execute(name: RealTool, raw: unknown, exposeResults = true): Reply {
    try {
      const parsed = realSchemas[name].safeParse(raw);
      if (!parsed.success)
        return {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "真实工具输入无效",
          retryable: false,
          fieldErrors: parsed.error.issues,
        };
      const input = parsed.data;
      demand(
        input.workspaceId === this.store.state.workspaceId,
        "VALIDATION_ERROR",
        "工作区不匹配",
      );
      demand(
        !this.store.state.independent ||
          [
            "real_capabilities",
            "real_workspace_get",
            "real_analysis_get",
            "real_analysis_cancel",
          ].includes(name),
        "INFORMATION_RESTRICTED",
        "独立作答期间不可读取或生成分析证据，请先作答或登记辅助身份",
      );
      const write = !realReadTools.has(name),
        key = `${name}:${input.requestId ?? ""}`,
        payloadHash = hash(input),
        receipt = this.store.state.receipts[key];
      if (write) {
        demand(
          input.requestId && input.expectedRevision !== undefined,
          "VALIDATION_ERROR",
          "写操作需要 requestId 与 expectedRevision",
        );
        if (receipt) {
          demand(
            receipt.hash === payloadHash,
            "IDEMPOTENCY_CONFLICT",
            "同一请求标识的内容不同",
          );
          return receipt.reply;
        }
        demand(
          // Cancellation targets an immutable job ID, not an editable workspace
          // snapshot. Progress may advance the revision while the request travels
          // through MCP/HTTP; it must not prevent cancellation of that same job.
          // Future revisions and every other write retain optimistic concurrency.
          name === "real_analysis_cancel"
            ? input.expectedRevision! <= this.store.state.revision
            : input.expectedRevision === this.store.state.revision,
          "REVISION_CONFLICT",
          "工作区已变化，请保留输入并读取新版本",
        );
      }
      const next = structuredClone(this.store.state),
        refs: Ref[] = [];
      const data = this.dispatch(next, name, raw, refs);
      const expose =
        exposeResults &&
        [
          "real_preflop_query",
          "real_preflop_handoff",
          "real_study_source_query",
          "real_solution_load",
          "real_solution_query",
          "real_turn_solution_query",
          "real_ev_attribution",
          "real_range_aggregate",
          "real_range_derive",
        ].includes(name) &&
        !next.exposures.includes("real-analysis:possible");
      if (expose)
        next.exposures = [
          ...new Set([
            ...next.exposures,
            "real-analysis:possible",
            "backup:possible",
            ...presets.map((p) => `analysis:${p.id}`),
          ]),
        ];
      const changed = write || expose;
      const reply: Reply = {
        ok: true,
        contractVersion,
        workspaceId: next.workspaceId,
        requestId: input.requestId,
        revision: next.revision + (changed ? 1 : 0),
        artifactRefs: refs,
        data,
      };
      demand(
        Buffer.byteLength(JSON.stringify(reply)) <= 120000,
        "RESOURCE_LIMIT",
        "结果超过单页上限，请缩小分页",
      );
      if (changed) {
        if (write) next.receipts[key] = { hash: payloadHash, reply };
        next.changes.push({ sequence: next.revision + 1, tool: name, refs });
        this.store.commit(next);
      }
      if (name === "real_analysis_cancel")
        this.active?.jobId === (data as RealJob).ref.id
          ? this.active.run.cancel()
          : queueMicrotask(() => this.pump());
      if (name === "real_analysis_start" || name === "real_analysis_retry")
        queueMicrotask(() => this.pump());
      return reply;
    } catch (error) {
      return {
        ok: false,
        code:
          error instanceof RealFault
            ? error.code
            : error instanceof Error &&
                error.message.includes("ARTIFACT_INCOMPLETE")
              ? "ARTIFACT_INCOMPLETE"
              : "VALIDATION_ERROR",
        message: error instanceof Error ? error.message : String(error),
        currentRevision: this.store.state.revision,
        retryable:
          error instanceof RealFault &&
          ["REVISION_CONFLICT", "RESOURCE_LIMIT"].includes(error.code),
      };
    }
  }
  private dispatch(
    s: RuntimeState,
    name: RealTool,
    raw: unknown,
    refs: Ref[],
  ): unknown {
    const parse = <K extends RealTool>(key: K) =>
      realSchemas[key].parse(raw) as RealInputs[K];
    const state = this.state(s);
    const returned = <T extends { ref: Ref }>(v: T) => {
      refs.push(v.ref);
      return v;
    };
    switch (name) {
      case "real_preflop_query":
        return queryPreflopStudy(parse(name));
      case "real_preflop_handoff":
        return handoffPreflopStudy({ ...parse(name), offset: 0, limit: 200 });
      case "real_range_presets":
        parse(name);
        return Object.values(state.rangePresets ?? {}).map((v) => ({
          name: v.name,
          combos: Object.keys(v.weights).length,
        }));
      case "real_range_preset_get": {
        const a = parse(name);
        demand(
          Object.hasOwn(state.rangePresets ?? {}, a.name),
          "NOT_FOUND",
          "范围预设不存在",
        );
        return state.rangePresets![a.name];
      }
      case "real_range_preset_save": {
        const a = parse(name);
        validateRangeWeights(a.weights);
        demand(
          Object.hasOwn(state.rangePresets ?? {}, a.name) ||
            Object.keys(state.rangePresets ?? {}).length < 100,
          "RESOURCE_LIMIT",
          "命名范围预设已达100项",
        );
        state.rangePresets ??= {};
        Object.defineProperty(state.rangePresets, a.name, {
          value: { name: a.name, weights: a.weights },
          enumerable: true,
          configurable: true,
          writable: true,
        });
        return { name: a.name, combos: Object.keys(a.weights).length };
      }
      case "real_study_sources":
        parse(name);
        return listStudySources();
      case "real_study_source_query": {
        parse(name);
        const result = this.sourceResults.get(hash(raw));
        demand(result, "UNSUPPORTED_INPUT", "来源查询需要异步业务入口");
        return result;
      }
      case "real_study_list": {
        const a = parse(name);
        const studies = Object.values(state.studies ?? {}).reverse();
        const end = Math.min(a.offset + a.limit, studies.length);
        return {
          items: studies
            .slice(a.offset, end)
            .map((v) => describeStudy(s, state, v, this.store.directory)),
          nextOffset: end < studies.length ? end : null,
          total: studies.length,
        };
      }
      case "real_study_get": {
        const a = parse(name);
        const study = state.studies?.[a.studyId];
        demand(study, "NOT_FOUND", "独立研究不存在，请恢复原备份");
        validateStudy(state, study!, s.workspaceId);
        return study;
      }
      case "real_study_save": {
        const a = parse(name);
        const old = a.studyId ? state.studies?.[a.studyId] : undefined;
        demand(!a.studyId || old, "NOT_FOUND", "独立研究不存在");
        demand(
          old ? old.version === a.studyVersion : a.studyVersion === undefined,
          "RESEARCH_CONFLICT",
          "独立研究已更新，请重新打开或另存副本",
        );
        demand(
          old || Object.keys(state.studies ?? {}).length < 2000,
          "RESOURCE_LIMIT",
          "独立研究目录已达容量",
        );
        const study = studyRecordSchema.parse({
          id: old?.id ?? `study-${crypto.randomUUID()}`,
          version: (old?.version ?? 0) + 1,
          workspaceId: s.workspaceId,
          name: a.name,
          updated: new Date().toISOString(),
          input: a.input,
          copiedFrom: a.copiedFrom ?? old?.copiedFrom,
          practiceOrigin: old?.practiceOrigin ?? a.practiceOrigin,
        });
        validateStudy(state, study, s.workspaceId);
        (state.studies ??= {})[study.id] = study;
        return study;
      }
      case "real_research_get":
      case "real_research_list":
      case "real_research_fork":
      case "real_research_save": {
        const a = parse(name),
          old = state.research?.[a.sessionId];
        demand(
          old && old.origin.workspaceId === s.workspaceId,
          "NOT_FOUND",
          "原研究会话不在当前工作区",
        );
        if (name === "real_research_get") return old;
        if (name === "real_research_list")
          return Object.values(state.research ?? {})
            .reverse()
            .filter(
              (v) =>
                v.id !== old!.id &&
                v.hypothesis &&
                v.origin.handId === old!.origin.handId &&
                v.origin.decision === old!.origin.decision &&
                v.origin.reportId === old!.origin.reportId,
            )
            .slice(0, 10)
            .map((v) => ({
              id: v.id,
              name: v.hypothesis!.draft.name ?? "已保存假设",
            }));
        if (name === "real_research_fork") {
          demand(
            Object.keys(state.research ?? {}).length < 2000,
            "RESOURCE_LIMIT",
            "研究会话已达容量，请先备份与整理",
          );
          const fork = structuredClone(old!);
          fork.id = `research-${crypto.randomUUID()}`;
          fork.version = 1;
          state.research![fork.id] = fork;
          return fork;
        }
        const update = parse("real_research_save");
        demand(
          update.sessionVersion === old!.version,
          "RESEARCH_CONFLICT",
          "此研究分支已被更新，请复制为新分支或重新读取后继续",
        );
        const session = researchSessionSchema.parse({
          ...old,
          version: old!.version + 1,
          mode: update.mode,
          view: update.view,
          hypothesis: update.hypothesis ?? old!.hypothesis,
        });
        this.validateResearch(state, session);
        delete state.research![session.id];
        state.research![session.id] = session;
        return { id: session.id, version: session.version };
      }
      case "real_browse_save": {
        const a = parse(name),
          solution = getFixed(state.solutions, a.view.solution),
          turn = usesTurnPath(solution.queryModel);
        demand(
          turn ? a.view.path.length === 0 : a.view.turnPath.length === 0,
          "VALIDATION_ERROR",
          "浏览路径模型不匹配",
        );
        demand(
          a.view.hand === "" ||
            handClasses.some((h) => h.label === a.view.hand),
          "VALIDATION_ERROR",
          "未知牌类",
        );
        normalizeCombo(a.view.hero);
        state.views ??= {};
        delete state.views[solution.ref.id];
        state.views[solution.ref.id] = a.view;
        while (Object.keys(state.views).length > 200)
          delete state.views[Object.keys(state.views)[0]];
        return a.view;
      }
      case "real_browse_get": {
        const solution = this.find(s, "solutions", parse(name).solutionId),
          view = state.views?.[solution.ref.id];
        return view && hash(view.solution) === hash(solution.ref) ? view : null;
      }
      case "real_capabilities":
        return this.capabilities();
      case "real_workspace_get": {
        const request = parse(name);
        const exactCase = !s.independent && request.caseId
          ? state.cases[request.caseId] ??
            (() => {
              const [id, version] = request.caseId.split("@");
              const c = state.cases[id];
              return c?.ref.version === Number(version) ? c : undefined;
            })()
          : undefined;
        const finished =
          request.caseId?.includes("@") && exactCase
            ? completedStudyResult(state, exactCase.ref)
            : undefined;
        return {
          completedCaseResult: finished && {
            solution: finished.ref,
            spec: finished.spec,
          },
          browse: s.independent
            ? undefined
            : Object.values(state.views ?? {})
                .reverse()
                .find((v) => {
                  const solution = state.solutions[v.solution.id],
                    spec = solution && getFixed(state.specs, solution.spec);
                  return (
                    !!solution &&
                    (!parse(name).caseId ||
                      spec.situation.id === parse(name).caseId)
                  );
                }),
          contract: realContract,
          revision: s.revision,
          restricted: !!s.independent,
          totalCases: unique(state.cases).length,
          selectedCase: exactCase,
          selectedSolution:
            s.independent || !parse(name).solutionId
              ? undefined
              : Object.hasOwn(state.solutions, parse(name).solutionId!)
                ? state.solutions[parse(name).solutionId!].ref
                : undefined,
          cases: s.independent ? [] : unique(state.cases).slice(-10),
          specs: s.independent ? [] : unique(state.specs).slice(-10),
          jobs: unique(state.jobs)
            .filter(
              (job) =>
                !parse(name).jobSpecId || job.spec.id === parse(name).jobSpecId,
            )
            .slice(-10)
            .map((j) => (s.independent ? { ref: j.ref, status: j.status } : j)),
          solutions: s.independent
            ? []
            : unique(state.solutions)
                .slice(-10)
                .map(({ ref, spec, quality, iterations }) => ({
                  ref,
                  spec,
                  quality,
                  iterations,
                })),
        };
      }
      case "real_flop_report_sources": {
        const a = parse(name);
        const anchor = this.find(s, "solutions", a.solutionId);
        const context = (solution: RealSolution) => {
          const spec = getFixed(state.specs, solution.spec);
          if (
            spec.scope !== "given-range-flop-subgame" ||
            spec.constraints.kind !== "none" ||
            !usesPagedPath(solution.queryModel)
          )
            return null;
          const input = this.input(s, spec);
          if (input.board.length !== 3 || input.locks.length) return null;
          // The public cards and run budgets may differ; ranges, tree, economics,
          // model, implementation and metric definition must agree.
          const {
            board,
            caseId: _case,
            limits: _budget,
            ranges: engineRanges,
            ...model
          } = input;
          const positive = (weights: Record<string, number>) =>
            Object.fromEntries(
              Object.entries(weights).filter(([, w]) => w > 0),
            );
          const ranges = spec.ranges.map((range) =>
            positive(
              Object.fromEntries(
                Object.entries(getFixed(s.ranges, range).weights).map(
                  ([combo, weight]) => [combo, weight / 10000],
                ),
              ),
            ),
          ) as [Record<string, number>, Record<string, number>];
          // An engine may omit board-blocked hands, but every legal positive
          // weight must match the immutable parent range exactly.
          if (
            !ranges.every(
              (side, player) =>
                hash(
                  Object.fromEntries(
                    Object.entries(side).filter(([combo]) =>
                      legalCombo(combo, board),
                    ),
                  ),
                ) === hash(positive(engineRanges[player])),
            )
          )
            return null;
          const contextKey = hash([
            { ...model, ranges },
            spec.constraints,
            spec.valueModel,
            solution.queryModel,
            solution.engineCommit,
            solution.binaryHash,
            solution.metricDefinition,
          ]);
          return { board, ranges, contextKey, situation: spec.situation };
        };
        const base = context(anchor);
        demand(
          base,
          "UNSUPPORTED_INPUT",
          "仅可比较同一 HU 输入的无锁、分页固定翻牌解。",
        );
        const weight = exactFlopWeights(base!.ranges);
        const scanLimit = 60;
        const solutions = unique(state.solutions);
        const recent = solutions.slice(-scanLimit).reverse();
        const targets = new Set(
          [
            ...(a.candidateBoard ? [a.candidateBoard] : []),
            ...(a.candidateBoards ?? []),
          ].map(flopBoardKey),
        );
        const anchorMetricHash = hash(anchor.metricDefinition);
        const matchesImplementation = (solution: RealSolution) =>
          solution.queryModel === anchor.queryModel &&
          solution.engineCommit === anchor.engineCommit &&
          solution.binaryHash === anchor.binaryHash &&
          hash(solution.metricDefinition) === anchorMetricHash;
        // Recent discovery stays bounded. An exact check finds older solutions by
        // inspecting small immutable case metadata before opening any input blobs.
        const targeted: RealSolution[] = [];
        if (targets.size) {
          for (let i = solutions.length - recent.length - 1; i >= 0; i--) {
            const solution = solutions[i];
            if (!matchesImplementation(solution)) continue;
            const spec = getFixed(state.specs, solution.spec);
            if (
              spec.scope !== "given-range-flop-subgame" ||
              spec.constraints.kind !== "none"
            )
              continue;
            const { board } = getFixed(state.cases, spec.situation);
            if (board.length === 3 && targets.has(flopBoardKey(board)))
              targeted.push(solution);
          }
        }
        const contexts = new Map<string, ReturnType<typeof context>>();
        const candidates = new Map<
          string,
          {
            solution: Ref;
            board: string[];
            quality: RealSolution["quality"];
            caseId: string;
            jobId?: string;
            exploitabilityBb: number;
            coverage: number;
          }
        >();
        const jobs = new Map(
          unique(state.jobs)
            .filter((job) => job.status === "completed" && job.result)
            .map((job) => [job.result!.id, job.ref.id]),
        );
        for (const solution of [anchor, ...recent, ...targeted]) {
          if (!matchesImplementation(solution)) continue;
          const specKey = solution.spec.contentHash;
          if (!contexts.has(specKey)) contexts.set(specKey, context(solution));
          const candidate = contexts.get(specKey);
          if (!candidate || candidate.contextKey !== base!.contextKey) continue;
          const key = flopBoardKey(candidate.board);
          const existing = candidates.get(key);
          if (existing) {
            if (existing.solution.id === anchor.ref.id) continue;
            const improve =
              existing.quality !== solution.quality
                ? solution.quality === "target-met"
                : solution.exploitabilityBb < existing.exploitabilityBb;
            if (!improve) continue;
          }
          const { mass, coverage } = weight(candidate.board);
          if (!(mass > 0)) continue;
          candidates.set(key, {
            solution: solution.ref,
            board: candidate.board,
            quality: solution.quality,
            caseId: candidate.situation.id,
            jobId: jobs.get(solution.ref.id),
            exploitabilityBb: solution.exploitabilityBb,
            coverage,
          });
        }
        const inspectBoard = (board: string[]) => {
          const candidate = weight(board);
          return {
            board,
            coverage: candidate.coverage,
            hasSaved: candidates.has(candidate.key),
          };
        };
        return {
          anchor: anchor.ref,
          candidate: a.candidateBoard
            ? inspectBoard(a.candidateBoard)
            : undefined,
          checkedBoards: a.candidateBoards?.map(inspectBoard),
          sources: [...candidates.values()],
          scanLimit,
        };
      }
      case "real_case_create": {
        const a = parse(name),
          ranges = a.ranges.map((weights, p) => {
            const normalized: Record<string, number> = {};
            for (const [combo, value] of Object.entries(weights)) {
              const c = normalizeCombo(combo);
              demand(
                !Object.hasOwn(normalized, c),
                "VALIDATION_ERROR",
                "重复的等价组合",
              );
              normalized[c] = value;
            }
            const payload = {
              playerId: p === 0 ? "OOP" : "IP",
              weights: normalized,
            };
            const r: RangeRecord = {
              ...payload,
              ref: ref("range", payload),
              origin: "input",
              history: [],
              future: [],
              protected: [],
            };
            s.ranges[r.ref.id] = r;
            return r.ref;
          }) as [Ref, Ref];
        const payload = {
          name: a.name,
          board: a.board,
          pot: a.pot,
          stack: a.stack,
          betPercent: a.betPercent,
          ...(a.tree ? { tree: a.tree } : {}),
          ...(a.turn ? { turn: a.turn } : {}),
          ranges,
        };
        demand(
          validCaseStreet(a),
          "UNSUPPORTED_INPUT",
          "公共牌数量与下注模型不匹配",
        );
        const c = { ...payload, ref: ref("real-case", payload) };
        state.cases[c.ref.id] = c;
        return returned(c);
      }
      case "real_case_revise": {
        const a = parse(name),
          old = this.find(s, "cases", a.caseId),
          { ref: previous, ...payload } = old;
        demand(
          state.cases[previous.id].ref.contentHash === previous.contentHash,
          "REVISION_CONFLICT",
          "局面版本已更新，保留输入并从新版本修订",
        );
        const next = {
          ...payload,
          ...Object.fromEntries(
            Object.entries(a).filter(
              ([k, v]) =>
                ["name", "board", "pot", "stack", "betPercent"].includes(k) &&
                v !== undefined,
            ),
          ),
        };
        if (a.tree === null) delete next.tree;
        else if (a.tree) next.tree = a.tree;
        if (a.turn === null) delete next.turn;
        else if (a.turn) next.turn = a.turn;
        demand(
          validCaseStreet(next),
          "UNSUPPORTED_INPUT",
          "公共牌数量与模型不匹配",
        );
        demand(
          !(a.rangeIds && a.ranges),
          "VALIDATION_ERROR",
          "不能同时指定范围引用和范围内容",
        );
        if (a.ranges)
          next.ranges = a.ranges.map((weights, p) => {
            const previousRange = getFixed(s.ranges, old.ranges[p]),
              normalized: Record<string, number> = {};
            for (const [combo, value] of Object.entries(weights)) {
              const c = normalizeCombo(combo);
              demand(
                !Object.hasOwn(normalized, c),
                "VALIDATION_ERROR",
                "重复等价组合",
              );
              normalized[c] = value;
            }
            demand(
              previousRange.protected.every(
                (c) => (normalized[c] ?? 0) === (previousRange.weights[c] ?? 0),
              ),
              "VALIDATION_ERROR",
              "范围包含受保护组合，请先通过范围工具解除保护",
            );
            if (hash(normalized) === hash(previousRange.weights))
              return previousRange.ref;
            const r = structuredClone(previousRange);
            r.history.push(r.weights);
            r.future = [];
            r.weights = normalized;
            r.origin = "user-hypothesis";
            r.source ??= {
              range: previousRange.ref,
              nodeId: "user",
              action: "edit",
              model: "hypothesis",
            };
            r.ref = ref("range", r, r.ref.id, r.ref.version + 1);
            save(s.ranges, r);
            return r.ref;
          }) as [Ref, Ref];
        if (a.rangeIds)
          next.ranges = a.rangeIds.map((id, p) => {
            const r = s.ranges[id];
            demand(
              r && r.playerId === (p === 0 ? "OOP" : "IP"),
              "VALIDATION_ERROR",
              "范围玩家不匹配",
            );
            return r.ref;
          }) as [Ref, Ref];
        const c = {
          ...next,
          ref: ref("real-case", next, previous.id, previous.version + 1),
        };
        save(state.cases, c);
        return returned(c);
      }
      case "real_spec_create": {
        const a = parse(name),
          c = this.find(s, "cases", a.caseId),
          ranges = c.ranges.map((r) => getFixed(s.ranges, r));
        demand(
          hasStreetMenus(c.turn) ||
            c.turn?.kind === "hu-flop/6" ||
            c.turn?.kind === "hu-wide-postflop/7" ||
            a.maxSeconds <= 120,
          "UNSUPPORTED_INPUT",
          "旧模型时间上限为 120 秒",
        );
        const publicBetLock = a.publicBetLock;
        demand(
          !a.allowFlopBoardBlocking ||
            (c.board.length === 3 && !!c.turn && !publicBetLock),
          "UNSUPPORTED_INPUT",
          "仅无锁 HU 翻牌规格可以排除公共牌阻断；原始范围仍保留在规格引用中。",
        );
        if (publicBetLock) {
          demand(
            (!c.turn && !!c.tree) || c.turn?.kind === "hu-wide-postflop/7",
            "UNSUPPORTED_INPUT",
            "固定公开下注只支持显式河牌树",
          );
          const player = publicBetLock.path.length === 0 ? 0 : 1;
          const expected = Object.entries(ranges[player].weights)
            .filter(([, w]) => w > 0)
            .map(([combo]) => normalizeCombo(combo))
            .sort();
          demand(
            hash(expected) ===
              hash(publicBetLock.combos.map(normalizeCombo).sort()),
            "VALIDATION_ERROR",
            "公开下注锁须覆盖该行动方的完整正权重范围",
          );
          const prefix = publicBetLock.path.length === 0 ? [] : ["check"];
          demand(
            (c.turn?.kind === "hu-wide-postflop/7"
              ? c.turn.treeLines!
              : c.tree!.lines
            ).some(
              (line) =>
                line.length > prefix.length &&
                prefix.every((kind, i) => line[i].kind === kind) &&
                ["bet", "all-in"].includes(line[prefix.length].kind),
            ),
            "VALIDATION_ERROR",
            "公开下注锁与固定树不一致",
          );
        }
        const locks = publicBetLock
          ? [
              {
                path: publicBetLock.path,
                allocations: Object.fromEntries(
                  publicBetLock.combos.map((combo) => [
                    normalizeCombo(combo),
                    [0, 1],
                  ]),
                ),
              },
            ]
          : [];
        const commonInput = {
          caseId: c.ref.id,
          board: c.board,
          pot: c.pot,
          stack: c.stack,
          ranges: ranges.map((r) =>
            Object.fromEntries(
              Object.entries(r.weights)
                .filter(
                  ([combo]) =>
                    !a.allowFlopBoardBlocking || legalCombo(combo, c.board),
                )
                .map(([k, v]) => [k, v / 10000]),
            ),
          ),
          limits: {
            maxIterations: this.independentProduct && raw && typeof raw==="object" &&
              !Object.hasOwn(raw,"maxIterations") ? (c.board.length===3?400:1000) : a.maxIterations,
            targetExploitability: (c.pot * a.targetNashConvPotFraction) / 2,
            maxMemoryBytes:
              this.independentProduct ? independentDefaultMemoryBytes() :
              c.turn?.kind === "hu-compressed-postflop/9"
                ? 4294967296
                : hasStreetMenus(c.turn) ||
                    c.turn?.kind === "hu-flop/6" ||
                    c.turn?.kind === "hu-wide-postflop/7"
                  ? 2147483648
                  : 268435456,
            maxSeconds: a.maxSeconds,
          },
          locks,
        };
        const input = hasStreetMenus(c.turn)
          ? (c.turn.kind === "hu-compressed-postflop/9"
              ? compressedPostflopInputSchema
              : generalPostflopInputSchema
            ).parse({
              ...commonInput,
              schemaVersion: c.turn.kind === "hu-compressed-postflop/9" ? 9 : 8,
              streetMenus: c.turn.streetMenus,
            })
          : c.turn?.kind === "hu-wide-postflop/7"
            ? widePostflopInputSchema.parse({
                ...commonInput,
                schemaVersion: 7,
                treeLines: c.turn.treeLines,
                turnBets: c.turn.turnBets,
                riverBets: c.turn.riverBets,
              })
            : c.turn
              ? (c.turn.kind === "hu-flop/6"
                  ? wideFlopInputSchema
                  : c.turn.kind === "hu-flop/5"
                    ? flopInputSchema
                    : turnInputSchema
                ).parse({
                  ...commonInput,
                  schemaVersion:
                    c.turn.kind === "hu-flop/6"
                      ? 6
                      : c.turn.kind === "hu-flop/5"
                        ? 5
                        : c.turn.kind === "hu-turn/4"
                          ? 4
                          : 3,
                  ...(c.board.length === 3
                    ? { flopBets: c.turn.flopBets }
                    : {}),
                  turnBets: c.turn.turnBets,
                  riverBets: c.turn.riverBets,
                })
              : c.tree
                ? explicitRiverSchema.parse({
                    ...commonInput,
                    schemaVersion: 2,
                    treeLines: c.tree.lines,
                  })
                : riverInputSchema.parse({
                    ...commonInput,
                    schemaVersion: 1,
                    sizes: [
                      [`${c.betPercent}%`, ""],
                      ["", ""],
                    ],
                  });
        const bytes = Buffer.from(JSON.stringify(input)),
          inputRef = this.put(s, bytes),
          payload = {
            situation: c.ref,
            ranges: c.ranges,
            ...(a.allowFlopBoardBlocking
              ? { boardBlocking: "exclude-board-conflicts-v1" as const }
              : {}),
            input: inputRef,
            inputHash: hash(bytes),
            treeHash: caseTreeHash(c),
            targetNashConvPotFraction: a.targetNashConvPotFraction,
            engineCommit: this.independentProduct?.pin.sourceCommit ?? engineCommit,
            algorithm: this.independentProduct ? independentProductAlgorithm : "upstream-dcfr-gamma3-v1",
            scope:
              c.board.length === 5
                ? ("given-range-river-subgame" as const)
                : c.board.length === 3
                  ? ("given-range-flop-subgame" as const)
                  : ("given-range-turn-subgame" as const),
            operation: "solve-equilibrium" as const,
            valueModel:
              c.turn?.kind === "hu-compressed-postflop/9"
                ? ("exact-postflop-runouts-all-street-menus-u16/9" as const)
                : hasStreetMenus(c.turn)
                  ? ("exact-postflop-runouts-all-street-menus/8" as const)
                  : c.turn
                    ? c.board.length === 3
                      ? ("exact-flop-turn-river-runouts" as const)
                      : ("exact-turn-river-runouts" as const)
                    : ("exact-river-terminal" as const),
            constraints: publicBetLock
              ? {
                  kind: "fixed-public-bet" as const,
                  path: publicBetLock.path,
                  allocationsHash: hash(locks),
                }
              : { kind: "none" as const },
            tableFormat: "HU" as const,
            backgroundPlayers: 2 as const,
            activePlayers: 2 as const,
            solvingPlayers: 2 as const,
          };
        const spec = { ...payload, ref: ref("real-spec", payload) };
        state.specs[spec.ref.id] = spec;
        refs.push(inputRef);
        return returned(spec);
      }
      case "real_preflight":
        return this.preflight(s, this.find(s, "specs", parse(name).specId));
      case "real_analysis_start": {
        const request = parse(name);
        const fixed = this.find(s, "specs", request.specId);
        if (request.reuseExisting) {
          const previous = unique(state.jobs)
            .reverse()
            .find(
              (job) =>
                job.spec.id === fixed.ref.id &&
                job.spec.contentHash === fixed.ref.contentHash &&
                Boolean(job.preferCuda) === Boolean(request.preferCuda),
            );
          if (previous) return returned(previous);
        }
        return returned(this.newJob(s, fixed, 1, request.preferCuda));
      }
      case "real_analysis_retry": {
        const request = parse(name);
        const old = this.find(s, "jobs", request.jobId);
        demand(
          ["failed", "interrupted", "cancelled"].includes(old.status),
          "VALIDATION_ERROR",
          "只能重试失败、中断或已取消作业",
        );
        const fixed = getFixed(state.specs, old.spec);
        if (!request.budgetMode)
          return returned(this.newJob(s, fixed, old.attempt + 1, old.preferCuda));
        demand(
          old.status === "failed" &&
            /budget-exceeded:\s*time|wall-time budget exceeded/i.test(
              old.error ?? "",
            ),
          "VALIDATION_ERROR",
          "仅对时间超限作业提供预算调整重试",
        );
        const input = this.input(s, fixed);
        const ceiling = solverModel(input.schemaVersion).maxSeconds;
        const maxSeconds = Math.min(
          ceiling,
          Math.max(120, input.limits.maxSeconds * 2),
        );
        demand(
          request.budgetMode === "extended"
            ? maxSeconds > input.limits.maxSeconds
            : old.iterations > 0 && old.iterations < input.limits.maxIterations,
          "VALIDATION_ERROR",
          request.budgetMode === "extended"
            ? "已到此模型时间上限"
            : "没有可作为试算上限的已记录迭代数",
        );
        const adjusted = parseSolverInput({
          ...input,
          limits: {
            ...input.limits,
            maxSeconds,
            maxIterations:
              request.budgetMode === "preview"
                ? old.iterations
                : input.limits.maxIterations,
          },
        });
        const bytes = Buffer.from(JSON.stringify(adjusted)),
          inputRef = this.put(s, bytes);
        const { ref: _original, ...saved } = fixed;
        const payload = { ...saved, input: inputRef, inputHash: hash(bytes) };
        const replacement = { ...payload, ref: ref("real-spec", payload) };
        state.specs[replacement.ref.id] = replacement;
        refs.push(inputRef);
        return returned(this.newJob(s, replacement, old.attempt + 1, old.preferCuda));
      }
      case "real_analysis_get":
        return this.find(s, "jobs", parse(name).jobId);
      case "real_analysis_cancel": {
        const j = this.find(s, "jobs", parse(name).jobId);
        demand(!terminal.has(j.status), "TOO_LATE", "作业已结束，保留原结果");
        j.status =
          this.active?.jobId === j.ref.id ? "cancel_requested" : "cancelled";
        j.events.push({ status: j.status, at: new Date().toISOString() });
        return returned(j);
      }
      case "real_solution_load": {
        const solution = this.find(s, "solutions", parse(name).solutionId);
        this.openResidentStudy(s,solution);
        for (const r of [
          solution.native,
          solution.summary,
          ...solution.nodes.map((n) => n.artifact),
        ]) {
          const a = getFixed(s.artifacts, r);
          if (
            usesNativeFile(solution.queryModel) &&
            r.id === solution.native.id
          ) {
            const file = fingerprintFile(
              join(this.store.directory, "blobs", a.hash),
              queryModelCapability(solution.queryModel)?.maxMemoryBytes ??
                268435456,
            );
            demand(
              file.hash === a.hash && file.bytes === a.bytes,
              "ARTIFACT_INCOMPLETE",
              "大型原生制品指纹不匹配",
            );
          } else this.store.getBytes(a.hash);
        }
        return returned(solution);
      }
      case "real_solution_query": {
        const a = parse(name),
          v = this.view(s, a.solutionId, a.path, a.player);
        let rows = v.rows;
        if (a.combos)
          rows = a.combos.map((c) => {
            const canonical = normalizeCombo(c);
            return v.rows.find((row) => row.combo === canonical)!;
          });
        if (a.hand) rows = rows.filter((r) => r.hand === a.hand);
        if (a.inRangeOnly) rows = rows.filter((r) => r.inputWeight > 0);
        return {
          solution: v.solution.ref,
          node: v.node,
          definition: v.solution.metricDefinition,
          player: a.player,
          playerRole: a.player === 0 ? "OOP" : "IP",
          total: rows.length,
          items: rows
            .slice(a.offset, a.offset + a.limit)
            .map(({ index: _, ...row }) => row),
          nextOffset:
            a.offset + a.limit < rows.length ? a.offset + a.limit : null,
        };
      }
      case "real_ev_attribution": {
        const a = parse(name),
          solution = this.find(s, "solutions", a.solutionId),
          result = this.evResults.get(hash(raw));
        demand(
          result &&
            result.solution.contentHash === solution.ref.contentHash &&
            result.player === a.player,
          "ARTIFACT_INCOMPLETE",
          "终局 EV 构成尚未通过校验",
        );
        return result;
      }
      case "real_turn_solution_query": {
        const a = parse(name);
        const solution = this.find(s, "solutions", a.solutionId);
        const resident=this.openResidentStudy(s,solution);
        if(resident)return resident.query(solution,a);
        if(this.isIndependentSolution(s,solution)){
          const spec=getFixed(state.specs,solution.spec);
          const summary=this.artifact<{independentReceipt:IndependentArchiveReceipt}>(s,solution.summary);
          checkActualIndependent(solution,summary.independentReceipt);
          const study=openActualIndependent(this.input(s,spec),summary.independentReceipt,
            this.store.getBytes(getFixed(s.artifacts,solution.native).hash));
          return study.query(solution,a);
        }
        if(this.independentProduct) throw new RealFault("UNSUPPORTED_INPUT","Legacy engine fallback is disabled.");
        if (usesPagedPath(solution.queryModel)) {
          const spec = getFixed(s.real!.specs, solution.spec),
            input = this.input(s, spec),
            summary = this.artifact<{ privateCards: [string[], string[]] }>(
              s,
              solution.summary,
            ),
            selection = turnSelection(input, summary.privateCards, a),
            page = this.turnPages.get(
              {
                nativeHash: getFixed(s.artifacts, solution.native).hash,
                inputHash: spec.inputHash,
              },
              a.path,
              selection.selection,
            );
          demand(page, "ARTIFACT_INCOMPLETE", "请通过异步查询读取转牌节点页");
          return projectTurnPage(solution, input, a, selection, page!);
        }
        const v = this.view(s, a.solutionId, [], a.player, a.path);
        let rows = v.rows;
        if (a.combos)
          rows = a.combos.map(
            (c) => v.rows.find((r) => r.combo === normalizeCombo(c))!,
          );
        if (a.hand) rows = rows.filter((r) => r.hand === a.hand);
        if (a.inRangeOnly) rows = rows.filter((r) => r.inputWeight > 0);
        return {
          solution: v.solution.ref,
          node: v.node,
          definition: v.solution.metricDefinition,
          player: a.player,
          total: rows.length,
          items: rows
            .slice(a.offset, a.offset + a.limit)
            .map(({ index: _, ...r }) => r),
          nextOffset:
            a.offset + a.limit < rows.length ? a.offset + a.limit : null,
          aggregate: aggregateRows(
            v.rows,
            v.mass,
            v.node.actions,
            v.node.actor,
            a.player,
          ),
        };
      }
      case "real_range_aggregate": {
        const a = parse(name),
          v = this.view(s, a.solutionId, a.path, a.player);
        return {
          solution: v.solution.ref,
          node: v.node,
          distribution: v.solution.metricDefinition.distribution,
          player: a.player,
          playerRole: a.player === 0 ? "OOP" : "IP",
          denominator: v.mass,
          frequencies: v.node.actions.map((action, index) => ({
            action,
            frequency:
              v.mass > 0 && v.node.actor === a.player
                ? v.rows.reduce(
                    (sum, r) =>
                      sum + r.compatibleMass * (r.allocation?.[index] ?? 0),
                    0,
                  ) / v.mass
                : null,
          })),
          classes: handClasses.map((h) => ({
            hand: h.label,
            probability:
              v.mass > 0
                ? v.rows
                    .filter((r) => r.hand === h.label)
                    .reduce((sum, r) => sum + r.compatibleMass, 0) / v.mass
                : null,
          })),
        };
      }
      case "real_range_derive": {
        const a = parse(name),
          solution = this.find(s, "solutions", a.solutionId),
          spec = getFixed(state.specs, solution.spec),
          page = this.rawNode(s, solution, a.path);
        demand(
          !page.terminal &&
            page.player !== null &&
            a.action < page.actions.length,
          "UNSUPPORTED_INPUT",
          "路径不是可派生的决策节点",
        );
        const p = page.player!,
          v = this.view(s, a.solutionId, a.path, p),
          source = {
            range: spec.ranges[p],
            solution: solution.ref,
            nodeId: JSON.stringify(a.path),
            path: a.path.map(String),
            action: page.actions[a.action],
            model: "own-action-reach-from-fixed-engine-strategy",
          };
        demand(
          v.rows.every((r) => r.ownReachWeight === 0 || r.allocation !== null),
          "UNAVAILABLE_METRIC",
          "存在未定义策略的正权重组合，未将缺失策略填成零",
        );
        const weights = Object.fromEntries(
          v.rows
            .filter((r) => r.index !== null)
            .map((r) => [
              r.combo,
              r.ownReachWeight * (r.allocation?.[a.action] ?? 0) * 10000,
            ]),
        );
        const payload = { playerId: p === 0 ? "OOP" : "IP", weights, source };
        const record: RangeRecord = {
          ...payload,
          ref: ref("range", payload),
          origin: "derived",
          history: [],
          future: [],
          protected: [],
        };
        s.ranges[record.ref.id] = record;
        return returned(recordSummary(record));
      }
    }
  }
  private newJob(s: RuntimeState, spec: RealSpec, attempt: number, preferCuda?: boolean) {
    const check = this.preflight(s, spec);
    demand(
      check.supported,
      "code" in check ? String(check.code) : "UNSUPPORTED_INPUT",
      "reason" in check ? String(check.reason) : "未支持",
    );
    const state = this.state(s);
    demand(
      Object.values(state.jobs).filter((j) => !terminal.has(j.status)).length <
        4,
      "RESOURCE_LIMIT",
      "真实作业队列已满",
    );
    const payload = { spec: spec.ref, attempt, ...(preferCuda ? { preferCuda: true as const } : {}) };
    const job: RealJob = {
      ref: ref("real-job", payload),
      ...payload,
      status: "queued",
      events: [{ status: "queued", at: new Date().toISOString() }],
      iterations: 0,
      exploitabilityBb: null,
    };
    state.jobs[job.ref.id] = job;
    return job;
  }
  private rawNode(
    s: RuntimeState,
    solution: RealSolution,
    path: number[],
  ): NativeNode {
    demand(
      !usesTurnPath(solution.queryModel),
      "UNSUPPORTED_INPUT",
      "转牌解须使用 real_turn_solution_query 的行动/发牌路径",
    );
    if (solution.queryModel === "native-paged/2") {
      const spec = getFixed(this.state(s).specs, solution.spec),
        native = getFixed(s.artifacts, solution.native);
      const node = this.nativeNodes.get(
        { nativeHash: native.hash, inputHash: spec.inputHash },
        path,
      );
      demand(
        node,
        "NATIVE_QUERY_REQUIRED",
        "原生节点尚未准备，请通过异步应用入口读取",
      );
      return node!;
    }
    const page = solution.nodes.find(
      (n) => JSON.stringify(n.path) === JSON.stringify(path),
    );
    demand(page, "UNSUPPORTED_INPUT", "该路径不在固定树中");
    return validateNode(this.artifact(s, page!.artifact), solution.handCounts);
  }
  private view(
    s: RuntimeState,
    id: string,
    path: number[],
    player: 0 | 1,
    turnPath?: TurnPath,
  ) {
    const solution = this.find(s, "solutions", id),
      spec = getFixed(this.state(s).specs, solution.spec),
      input = this.input(s, spec),
      turnNode =
        solution.queryModel === "native-turn/3" && turnPath !== undefined
          ? this.turnNodes.get(
              {
                nativeHash: getFixed(s.artifacts, solution.native).hash,
                inputHash: spec.inputHash,
              },
              turnPath,
            )
          : undefined,
      page = turnNode
        ? { ...turnNode, path: [] }
        : this.rawNode(s, solution, path),
      summary = this.artifact<{ privateCards: [string[], string[]] }>(
        s,
        solution.summary,
      ),
      cards = summary.privateCards[player].map(normalizeCombo),
      indices = new Map(cards.map((c, i) => [c, i]));
    const mass = page.compatibleWeights[player].reduce((sum, w) => sum + w, 0);
    const rows = allCombos.map((combo) => {
      const i = indices.get(combo),
        dead = !legalCombo(combo, turnNode?.board ?? input.board),
        weight = i === undefined ? 0 : page.weights[player][i],
        compatible = i === undefined ? 0 : page.compatibleWeights[player][i],
        reachable = !dead && i !== undefined && weight > 0 && compatible > 0;
      return {
        combo,
        hand: handByCombo[combo],
        index: i ?? null,
        dead,
        inputWeight: input.ranges[player][combo] ?? 0,
        ownReachWeight: weight,
        compatibleMass: compatible,
        conditionalProbability: mass > 0 ? compatible / mass : null,
        availability: dead
          ? "dead"
          : i === undefined
            ? "outside-input-range"
            : !reachable
              ? "unreachable"
              : "available",
        allocation:
          reachable && page.player === player
            ? page.actions.map((_, a) => page.strategy[a * cards.length + i!])
            : null,
        equity: reachable ? page.equity[player][i!] : null,
        evBb: reachable ? page.ev[player][i!] / 100 : null,
        actionEvBb:
          reachable && page.player === player
            ? page.actions.map(
                (_, a) => page.actionEv[a * cards.length + i!] / 100,
              )
            : null,
      };
    });
    const returned =
      page.terminal && page.invested[0] !== page.invested[1]
        ? [
            Math.max(0, page.invested[0] - page.invested[1]),
            Math.max(0, page.invested[1] - page.invested[0]),
          ]
        : [0, 0];
    return {
      solution,
      rows,
      mass,
      node: {
        path: turnPath ?? path,
        ...(turnNode
          ? { kind: turnNode.kind, chanceCards: turnNode.chanceCards }
          : {}),
        terminal: page.terminal,
        actor: page.player,
        actions: page.actions,
        board: turnNode?.board ?? input.board,
        potBb:
          (input.pot +
            page.invested[0] +
            page.invested[1] -
            returned[0] -
            returned[1]) /
          100,
        investedBb: page.invested.map((v) => v / 100),
        remainingStacksBb: page.terminal ? null : remainingStacksFromCommitments(input.stack, page.invested),
        returnedBb: returned.map((v) => v / 100),
      },
    };
  }
  private isIndependentSolution(s:RuntimeState,solution:RealSolution){
    return getFixed(s.artifacts,solution.native).mediaType===independentProductMedia;
  }

  private runIndependentJob(job:RealJob,spec:RealSpec,input:SolverInput,directory:string,config:IndependentProductConfig){
    const controller=new AbortController();
    mkdirSync(directory,{recursive:true});
    let pending="";
    const progress=(chunk:string)=>{
      pending+=chunk;
      const parts=pending.split(/\r?\n/);
      pending=parts.pop()??"";
      if (pending.length>4096) pending="";
      for(const line of parts){
        const match=/^progress\t(\d+)\t([^\t]+)(?:\t|$)/.exec(line);
        if(!match||this.stopped||!Number.isFinite(Number(match[2])))continue;
        const state=structuredClone(this.store.state);
        const j=state.real?.jobs[job.ref.id];
        if(!j||j.status!=="running")continue;
        j.iterations=Number(match[1]);j.exploitabilityBb=Number(match[2])/100;
        this.store.commit(state);
      }
    };
    const result=solveActualIndependent(config,input,{jobId:job.ref.id,attempt:job.attempt},
      directory,controller.signal,progress).then(({archive,receipt})=>{
      if(this.stopped)return;
      const next=structuredClone(this.store.state), state=this.state(next), j=state.jobs[job.ref.id];
      if(controller.signal.aborted||j.status==="cancel_requested") {
        j.status="cancelled";
      } else {
        demand(receipt.sourceCommit===spec.engineCommit,"ARTIFACT_INCOMPLETE","Solver build does not match its frozen request.");
        const native=this.put(next,archive,independentProductMedia);
        const summary=this.put(next,Buffer.from(JSON.stringify({
          independentReceipt:receipt,privateCards:input.ranges.map(r=>Object.keys(r).filter(c=>r[c]>0)),
        })));
        const payload:Omit<RealSolution,"ref">={
          spec:spec.ref,dataKind:"engine-computed",execution:"completed",coverage:"complete-supported-model",
          availability:"available",quality:"target-met",exploitabilityBb:receipt.halfNashConvCbb/100,
          nashConvBb:receipt.halfNashConvCbb/50,iterations:receipt.rounds,stopReason:"quality-target",
          engineCommit:receipt.sourceCommit,algorithm:spec.algorithm,binaryHash:receipt.engineSha256,
          native,summary,nodes:[],queryModel:"native-general-postflop-paged/8",
          handCounts:input.ranges.map(r=>Object.values(r).filter(w=>w>0).length) as [number,number],
          metricDefinition:{unit:"bb",origin:"current-node",invested:"sunk",uncalledRefund:"included-in-terminal-ev",
            rake:"none",distribution:"compatible-joint-weights-conditioned-on-path",
            quality:"unraked-nashconv-equals-two-times-native-exploitability"},
        };
        const solution={...payload,ref:ref("real-solution",payload)};
        state.solutions[solution.ref.id]=solution;
        j.result=solution.ref;j.iterations=receipt.rounds;j.exploitabilityBb=payload.exploitabilityBb;
        j.binaryHash=receipt.engineSha256;j.status="completed";
      }
      j.events.push({status:j.status,at:new Date().toISOString()});
      this.store.commit(next);
    }).catch(error=>{
      if(this.stopped)return;
      const next=structuredClone(this.store.state),j=this.state(next).jobs[job.ref.id];
      j.status=controller.signal.aborted||j.status==="cancel_requested"?"cancelled":"failed";
      if(j.status==="failed")j.error=error instanceof Error?error.message:String(error);
      j.events.push({status:j.status,at:new Date().toISOString()});
      this.store.commit(next);
    }).finally(()=>{
      this.active=undefined;
      if(!this.stopped)queueMicrotask(()=>this.pump());
    });
    this.active={jobId:job.ref.id,run:{result,cancel:()=>controller.abort(),interrupt:()=>controller.abort()}};
  }
  private pump() {
    if (this.stopped || this.active || !this.store.state.real) return;
    const next = structuredClone(this.store.state),
      state = this.state(next);
    for (const j of Object.values(state.jobs))
      if (j.status === "cancel_requested") {
        j.status = "cancelled";
        j.events.push({ status: "cancelled", at: new Date().toISOString() });
      }
    const job = Object.values(state.jobs).find((j) => j.status === "queued");
    if (!job) {
      if (JSON.stringify(next.real) !== JSON.stringify(this.store.state.real))
        this.store.commit(next);
      return;
    }
    job.status = "running";
    job.events.push({ status: job.status, at: new Date().toISOString() });
    this.store.commit(next);
    try {
      const spec = getFixed(state.specs, job.spec),
        input = this.input(next, spec),
        directory = join(this.store.directory, "real-jobs", job.ref.id);
      if (this.independentProduct) {
        this.runIndependentJob(job,spec,input,directory,this.independentProduct);
        return;
      }
      if(spec.algorithm!=="upstream-dcfr-gamma3-v1" || spec.engineCommit!==engineCommit)
        throw Error("此任务绑定其他 CPU 引擎，请从原局面新建计算。");
      const run = startEngine(input, {
        directory,
        jobId: job.ref.id,
        attempt: job.attempt,
        experimentalCuda: job.preferCuda,
        beforeSpawn: () => {
          // Refresh after resident queries release memory; queued RAM readings are stale.
          const check = this.preflight(this.store.state, spec);
          return check.supported ? undefined : check.reason;
        },
        onEvent: (event) => {
          if (this.stopped || event.kind !== "progress") return;
          const progress = structuredClone(this.store.state),
            j = progress.real?.jobs[job.ref.id];
          if (!j || terminal.has(j.status)) return;
          j.iterations = Number(event.payload.iterations);
          j.exploitabilityBb = Number(event.payload.exploitability) / 100;
          this.store.commit(progress);
        },
      });
      this.active = { jobId: job.ref.id, run };
      void run.result
        .then((result) => {
          if (this.stopped) return;
          const updated = structuredClone(this.store.state),
            j = updated.real!.jobs[job.ref.id];
          try {
            j.binaryHash = result.binaryHash;
            j.cancelLatencyMs = result.cancelLatencyMs;
            if (result.gpuExecution) j.backend = "cuda";
            if (result.cpuExecution) j.backend = "cpu";
            if (result.fallbackReason) j.fallbackReason = result.fallbackReason;
            if (result.status !== "completed") {
              j.status = result.status;
              j.error = result.error;
            } else if (j.status === "cancel_requested") {
              j.status = "cancelled";
            } else {
              j.status = "postprocessing";
              j.events.push({ status: j.status, at: new Date().toISOString() });
              const report = JSON.parse(
                readFileSync(result.summary!.path, "utf8"),
              ) as {
                privateCards: [string[], string[]];
                iterations: number;
                exploitability: number;
                stopReason: string;
                algorithm: string;
                input: SolverInput;
              };
              demand(
                (spec.constraints.kind === "none"
                  ? report.input.locks.length === 0
                  : hash(report.input.locks) ===
                    spec.constraints.allocationsHash) &&
                  report.algorithm === (result.gpuExecution ? cudaAlgorithm : spec.algorithm),
                "ARTIFACT_INCOMPLETE",
                "不支持的锁定或算法结果",
              );
              const nativeArtifact = solverModel(input.schemaVersion).fileBacked
                ? this.store.artifactFile(
                    result.native!,
                    "application/x-riverline-native",
                    solverModel(input.schemaVersion).maxMemoryBytes,
                  )
                : this.store.artifact(
                    readFileSync(result.native!.path),
                    "application/x-riverline-native",
                  );
              updated.artifacts[nativeArtifact.ref.id] = nativeArtifact;
              const native = nativeArtifact.ref,
                summary = this.put(updated, readFileSync(result.summary!.path));
              const nodes = (result.nodes ?? []).map((n) => {
                const bytes = readFileSync(n.path);
                const page = validateNode(
                  JSON.parse(bytes.toString()),
                  report.privateCards.map((c) => c.length) as [number, number],
                );
                demand(
                  JSON.stringify(page.path) === JSON.stringify(n.history),
                  "ARTIFACT_INCOMPLETE",
                  "节点路径不匹配",
                );
                return { path: n.history, artifact: this.put(updated, bytes) };
              });
              const payload: Omit<RealSolution, "ref"> = {
                spec: spec.ref,
                dataKind: "engine-computed",
                execution: "completed",
                coverage: "complete-supported-model",
                availability: "available",
                quality:
                  report.stopReason === "quality-target"
                    ? "target-met"
                    : "budget-exhausted",
                exploitabilityBb: report.exploitability / 100,
                nashConvBb: (2 * report.exploitability) / 100,
                iterations: report.iterations,
                stopReason: report.stopReason,
                engineCommit,
                algorithm: report.algorithm,
                binaryHash: result.binaryHash,
                ...(result.cpuExecution ? { cpuExecution: result.cpuExecution } : {}),
                ...(result.gpuExecution ? { gpuExecution: result.gpuExecution } : {}),
                native,
                summary,
                nodes,
                queryModel: solverModel(report.input.schemaVersion).queryModel,
                handCounts: report.privateCards.map((c) => c.length) as [
                  number,
                  number,
                ],
                metricDefinition: {
                  unit: "bb",
                  origin: "current-node",
                  invested: "sunk",
                  uncalledRefund: "included-in-terminal-ev",
                  rake: "none",
                  distribution: "compatible-joint-weights-conditioned-on-path",
                  quality:
                    spec.constraints.kind === "fixed-public-bet"
                      ? "fixed-public-prefix-half-constrained-nashconv"
                      : "unraked-nashconv-equals-two-times-native-exploitability",
                },
              };
              const solution = {
                ...payload,
                ref: ref("real-solution", payload),
              };
              demand(
                result.identity.specHash === spec.inputHash,
                "ARTIFACT_INCOMPLETE",
                "运行输入与固定规格指纹不一致",
              );
              const candidate = {
                ...updated,
                real: {
                  ...updated.real!,
                  specs: { [spec.ref.id]: spec },
                  solutions: { [solution.ref.id]: solution },
                },
              };
              validateRealArtifacts(
                candidate,
                (r) => this.store.getBytes(getFixed(updated.artifacts, r).hash),
                (r) => {
                  const a = getFixed(updated.artifacts, r);
                  return {
                    path: join(this.store.directory, "blobs", a.hash),
                    hash: a.hash,
                    bytes: a.bytes,
                  };
                },
              );
              updated.real!.solutions[solution.ref.id] = solution;
              j.result = solution.ref;
              j.iterations = report.iterations;
              j.exploitabilityBb = report.exploitability / 100;
              j.status = "completed";
            }
          } catch (error) {
            j.status = "failed";
            j.error = String(error);
            delete j.result;
          }
          j.events.push({ status: j.status, at: new Date().toISOString() });
          this.store.commit(updated);
        })
        .catch((error) => {
          if (this.stopped) return;
          const updated = structuredClone(this.store.state);
          const j = updated.real?.jobs[job.ref.id];
          if (!j || terminal.has(j.status)) return;
          j.status = j.status === "cancel_requested" ? "cancelled" : "failed";
          if (j.status === "failed") j.error = String(error);
          j.events.push({ status: j.status, at: new Date().toISOString() });
          this.store.commit(updated);
        })
        .finally(() => {
          this.active = undefined;
          if (!this.stopped) queueMicrotask(() => this.pump());
        });
    } catch (error) {
      const failed = structuredClone(this.store.state),
        j = failed.real!.jobs[job.ref.id];
      j.status = "failed";
      j.error = String(error);
      j.events.push({ status: j.status, at: new Date().toISOString() });
      this.store.commit(failed);
      queueMicrotask(() => this.pump());
    }
  }
}
function recordSummary(record: RangeRecord) {
  const { weights, history, future, ...summary } = record;
  return {
    ...summary,
    positiveCombos: Object.values(weights).filter((w) => w > 0).length,
  };
}
