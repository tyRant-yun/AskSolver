import { InspectionPages } from "./inspection-pages.ts";
import { lockProcess } from "./lock-process.ts";
import { admitLock, checkLockPeak, lockLimit, lockWorkerFailure, policyReaderMinimum, publicLockDetail, type LockPlatform, type LockGrant } from "./lock-budget.ts";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmdirSync, rmSync, lstatSync } from "node:fs";
import { freemem } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { isExperiment, lockPlan, type ConstraintPlan, type LockPlan } from "../../contracts/research.ts";
import { policySolvePlan, type SolvePlan } from "../../contracts/research-solve.ts";
import { frozenPolicySource, storageTargetIntent, storageTargetWitness, storageVerification, storageValueCoverage, storageTargetExpectation } from "../../contracts/solver/storage-target.ts";
import { frozenSourceDigest, verifyStorageTargetBinding } from "../engines/storage-target-binding.ts";
import compactWorker from "../../contracts/solver/compact-worker.json";
import { requirePolicySolve, policySolveStreet, newNodeLockUnavailable } from "./policy-solve.ts";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { workspaceSpace } from "../desktop-storage.ts";
import { M,archivePublicationIdentity } from "../analysis/managed-studies.ts";
import { PolicyArchiveReader,policyArchiveLayout } from "../engines/policy-archive-reader.ts";
import { StudyS1 } from "../engines/study-s1.ts";
import { studyMeta, studyNode } from "../../contracts/solver/offline-study.ts";
import { researchJobs, type Submit } from "../jobs/research.ts";
import { hash } from "../store.ts";
import { type Cpu, problem } from "./observe.ts";
import { cpuResourceMessage } from "./cpu-resources.ts";
import { compileSolve } from "./model.ts";
import { qualityTargetCbb } from "../../contracts/study-quality.ts";
import { experimentVersion } from "../../contracts/research-opponent.ts";
import { readOpponentReceipt } from "./opponent-evidence.ts";
import { adaptiveLock, opponentWorker, pairedCommit, pairedFeatures, pairedWorker } from "./paired-worker.ts";
import { pairedBinding, readPairedReceipt } from "./paired-evidence.ts";

const size = z.number().int().nonnegative();
const cpuCost = z.object({
  nodes: size,
  ram: size,
  room: size,
  estimate: size,
  disk: size,
  blocked: z.array(z.string().regex(/^[\w ,.-]+$/)),
  activeThreads: size,
  startStreet: z.union([size, z.string().regex(/^\w+$/)]),
  targetIntent:storageTargetIntent,
  targetExpectation:z.strictObject({
    mode:z.literal("compact"),
    layout:z.literal("policy-lossless-1"),
    strategyEncoding:z.literal("raw-average-fp32"),
    valueCoverage:z.literal("strategy-reach-only/fixed-policy-lazy"),
  }),
});
// Both fresh and recovered responses use the same allowlist. The catalog also
// stores local publication metadata that does not belong in a tool response.
const cpuReceipt = z.object({
  manifestSha256: studyDigest,
  gameId: studyDigest,
  board: z.array(z.string().regex(/^[2-9TJQKA][cdhs]$/)),
  nodes: size.positive(),
  archiveBytes: size.positive(),
  mode: z.enum(["standard", "compact", "full"]),
  source: z.literal("CPU"),
  strategyEncoding: z
    .string()
    .regex(/^[\w.-]+(?:\/\d+)?$/)
    .nullish(),
  pot: size.positive(),
  bits: size.nullish(),
  rounds: size,
  stop: z
    .string()
    .regex(/^[\w -]+$/)
    .nullish(),
  scoreSource: z.enum(["training", "physical"]).nullish(),
  solverTargetMet: z.boolean().nullish(),
  targetMet: z.boolean().nullish(),
  halfCbb: z.number().nullish(),
  targetCbb: z.number().nonnegative(),
  audited: z.boolean(),
  maxRootErrorCbb: z.number().nullish(),
  analysisProfile:z.literal("fixed-policy-lazy/1").optional(),
  targetIntent:storageTargetIntent.optional(),
  targetWitness:storageTargetWitness.optional(),
  frozenSource:frozenPolicySource.optional(),
  frozenSourceSha256:studyDigest.optional(),
  physicalPolicySha256:studyDigest.optional(),
  logicalPolicyBytesConsumed:size.positive().optional(),
  recoverySha256:studyDigest.optional(),
  storageVerification:storageVerification.optional(),
  valueCoverage:storageValueCoverage.optional(),
});

function threshold(plan: SolvePlan) {
  const targetCbb = qualityTargetCbb(
    plan.targetPctPot,
    Math.round(plan.potBb * 100),
  );
  return { targetCbb, effectiveTargetPctPot: plan.targetPctPot };
}

function solveInput(plan: SolvePlan, frame: string) {
  const { name, mode, bits, threads, rounds, audit, maxSeconds, targetIntent } = policySolvePlan.parse(plan);
  return {
    name,
    mode,
    bits,
    threads,
    rounds,
    audit,
    targetIntent,
    frame,
    ms: maxSeconds * 1000,
    target: threshold(plan).targetCbb,
  };
}

function verifySolve(raw: unknown, plan: SolvePlan, recovering = false) {
  const receipt = cpuReceipt.parse(raw);
  const target = threshold(plan);
  const fresh=policySolvePlan.safeParse(plan);
  if(fresh.success) {
    const source=receipt.frozenSource, witness=receipt.targetWitness, intent=fresh.data.targetIntent;
    if(!source||!witness||!receipt.targetIntent||
       hash(receipt.targetIntent)!==hash(intent)||
       receipt.analysisProfile!=="fixed-policy-lazy/1"||
       receipt.strategyEncoding!=="raw-average-fp32"||
       !receipt.recoverySha256||!receipt.logicalPolicyBytesConsumed||
       source.backend!=="cpu"||source.gameId!==receipt.gameId||
       source.publicNodes!==receipt.nodes||source.rounds!==receipt.rounds||
       (!recovering&&source.sourceCommit!==compactWorker.sourceCommit)||
       receipt.frozenSourceSha256!==frozenSourceDigest(source)||
       receipt.physicalPolicySha256!==witness.physicalPolicySha256)
      throw Error("Policy archive publication proof mismatch");
    const actual=verifyStorageTargetBinding(intent,source,witness,policySolveStreet(plan),receipt.logicalPolicyBytesConsumed);
    if(receipt.valueCoverage!==actual.valueCoverage||hash(receipt.storageVerification)!==hash(actual.verification))
      throw Error("Policy archive value coverage or verification mismatch");
  } else {
    // Previous published valued jobs remain readable. No fresh execution may
    // use this branch or treat an invalid policy intent as a legacy job.
    if(!recovering||plan.targetIntent!==undefined||receipt.targetIntent!==undefined||receipt.analysisProfile!==undefined)
      throw Error("Unsupported historical solve result");
  }
  const legacy =
    recovering && !fresh.success &&
    receipt.targetCbb !== target.targetCbb &&
    receipt.targetCbb === Math.round(plan.targetPctPot * plan.potBb);
  if (
    (!legacy && receipt.targetCbb !== target.targetCbb) ||
    receipt.audited !== plan.audit ||
    receipt.mode !== plan.mode ||
    receipt.pot !== Math.round(plan.potBb * 100) ||
    receipt.rounds > plan.rounds ||
    hash(receipt.board) !== hash(plan.board)
  )
    throw Error("无法核对基础求解结果");
  // A previously published job remains readable after upgrading the target
  // contract. Retain the applied rounded threshold; never claim a tighter
  // originally requested target was reached unless the retained score proves it.
  if (legacy)
    return {
      ...receipt,
      effectiveTargetPctPot: receipt.targetCbb / plan.potBb,
      legacyRoundedTarget: true,
      requestedTargetCbb: target.targetCbb,
      requestedTargetMet:
        receipt.halfCbb == null || !target.targetCbb
          ? null
          : receipt.halfCbb <= target.targetCbb,
    };
  return { ...receipt, ...target };
}

const policyScript="import sys;sys.path.insert(0,sys.argv.pop(1));from study.policy_lock_cli import main;raise SystemExit(main())";
const previewEvidence=z.object({
  referenceStudyId:studyDigest,referenceRoot:lockPlan.shape.root,referencePath:lockPlan.shape.path,
  referencePolicy:z.literal("exact"),referenceEncoding:z.literal("raw-average-fp32"),
  referencePolicySha256:studyDigest,reportSha256:studyDigest,gameId:studyDigest,
  mode:lockPlan.shape.mode,rootBoard:z.array(z.string()).length(5),board:z.array(z.string()).length(5),
  actor:z.union([z.literal(0),z.literal(1)]),actions:z.array(z.string()).min(2),
  path:lockPlan.shape.path,rounds:size.positive(),
}).passthrough();
const windowReceipt=previewEvidence.extend({
  layout:z.literal("policy-explicit-river-window/1"),analysisProfile:z.literal("fixed-policy-lazy/1"),
  strategyEncoding:z.literal("normalized-policy-fp64/1"),metricsState:z.literal("not-materialized"),
  targetIntent:z.literal("complete-strategy-only"),archiveByteVerified:z.literal(true),
  manifestSha256:studyDigest,logicalPolicySha256:studyDigest,archiveBytes:size.positive(),nodes:size.positive(),
  quality:z.object({mode:lockPlan.shape.mode,rounds:size.positive(),algorithm:z.string(),
    restricted:z.object({halfNashConvPctPot:z.number().min(-1e-8)}).passthrough(),
    unlocked:z.object({halfNashConvPctPot:z.number().min(-1e-8)}).passthrough(),
    targets:z.array(z.unknown()),responseComparison:z.unknown().optional()}).passthrough(),
}).passthrough();
function checkReference(raw:unknown,plan:LockPlan){
  const p=previewEvidence.parse(raw);
  if(p.referenceStudyId!==plan.studyId||hash(p.referenceRoot)!==hash(plan.root)||hash(p.referencePath)!==hash(plan.path)||
    hash(p.path)!==hash(plan.path.slice(plan.root.length))||p.mode!==plan.mode||
    p.rounds!==(plan.mode==="response"?1:plan.rounds)||hash(p.rootBoard)!==hash(p.board))throw Error("Policy lock source identity mismatch");
  return p;
}
function referenceBinding(raw:unknown,plan:LockPlan){const p=checkReference(raw,plan);
  return {gameId:p.gameId,policySha256:p.referencePolicySha256,reportSha256:p.reportSha256};
}
function routePolicy(cpu:Cpu,plan:LockPlan){
  const entry=cpu.find(plan.studyId);
  if(!entry)throw problem("REFERENCE_REQUIRED","无法找到参考档");
  if(entry.analysisProfile!=="fixed-policy-lazy/1"){
    throw problem("LOCK_UNAVAILABLE","当前生产版本只支持已验证的完整策略档锁定，旧值档写入已退役");
  }
  if(!cpu.policyLockSource||!cpu.host.policyHost?.policyWindow)
    throw problem("LOCK_UNAVAILABLE","当前 CPU 模块不支持完整策略档锁定");
  if(plan.referencePolicy||policyArchiveLayout(entry.archive,plan.studyId)!=="policy-lossless-1")
    throw problem("LOCK_UNAVAILABLE","仅支持原生完整策略档精确引用；派生锁定档暂不可再次锁定");
  const source=cpu.catalog.list().entries.find(r=>r.receipt.manifestSha256===plan.studyId&&r.available&&!r.trash);
  if(!source||source.receipt.board.length+plan.root.filter(x=>typeof x==="string").length!==5||
    plan.path.slice(plan.root.length).some(x=>typeof x==="string"))
    throw problem("LOCK_UNAVAILABLE","完整策略档目前仅支持河牌窗口");
  return true;
}
const script = `
import sys,json
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from study.store import open_study
from research_lock import handle, reader_reservation, LockMemoryError
q=json.load(sys.stdin)
try:
    memory=int(sys.argv[3])
    reader=reader_reservation(sys.argv[2],int(sys.argv[4]),memory)
    with open_study(Path(sys.argv[2]),q['studyId']) as db:
        result=handle(db,q,memory_bytes=memory-reader)
        result['cost']['estimatedReaderBytes']=reader
    print(json.dumps(dict(result=result),allow_nan=False))
except (LockMemoryError,MemoryError):
    print(json.dumps(dict(error='约束窗口内存预算不足，请缩小观察范围或释放内存',code='RESOURCE_LIMIT')))
except (ValueError,KeyError,IndexError) as e:
    print(json.dumps(dict(error=str(e)[:300] if isinstance(e,ValueError) else '无效节点或组合')))
`;
async function worker(
  cpu: Cpu,
  plan: LockPlan,
  signal: AbortSignal,
  grant: LockGrant,
  output?: string,
) {
  const entry = cpu.find(plan.studyId);
  const policy=routePolicy(cpu,plan);
  const sourceNodes = cpu.catalog
    .list()
    .entries.find(
      (r) =>
        r.receipt.manifestSha256 === plan.studyId && r.available && !r.trash,
    )?.receipt.nodes;
  if (
    typeof sourceNodes !== "number" ||
    !Number.isSafeInteger(sourceNodes) ||
    sourceNodes <= 0
  )
    throw problem("RESOURCE_LIMIT", "缺少有效的参考研究节点预算");
  if (!entry || !(policy?cpu.policyLockSource:cpu.lockSource))
    throw problem(
      "REFERENCE_REQUIRED",
      "需要已登记的精确研究档和支持锁定的 CPU 模块",
    );
  const stamp=archivePublicationIdentity(entry.archive);
  const host=policy?cpu.host.policyHost!:cpu.host;
  const memory = String(grant.memoryBytes);
  const { raw, code } = await lockProcess(host.python, [
    policy ? policyScript : script, host.evaluationRoot, entry.archive,
    ...(policy ? [plan.studyId, "--memory-bytes", memory, "--source-nodes", String(sourceNodes)]
               : [memory, String(sourceNodes)]),
  ], JSON.stringify({ ...plan, action: output ? "solve" : "preview", output }), signal, grant, !!output);
  let reply: unknown;
  try { reply = JSON.parse(raw); }
  catch { throw problem("WORKER_ERROR", "无法解析约束计算回执"); }
  if (code === 1 && reply && typeof reply === "object" && "code" in reply) {
    if (reply.code === "RESOURCE_LIMIT") throw lockWorkerFailure(reply);
    if (reply.code === "LOCK_INVALID")
      throw problem("LOCK_INVALID", "参考策略、锁定输入或约束窗口未通过核对");
  }
  if (code !== 0 || !reply || typeof reply !== "object" || !("result" in reply) ||
      !reply.result || typeof reply.result !== "object" || !("referenceStudyId" in reply.result) ||
      reply.result.referenceStudyId !== plan.studyId)
    throw problem("WORKER_ERROR", "无法核对约束计算结果，请检查研究档和计算模块");
  if (!cpu.find(plan.studyId) || hash(archivePublicationIdentity(entry.archive)) !== hash(stamp))
    throw problem("STALE_PREVIEW", "参考档发生变化，请重新预览");
  if (policy) checkReference(reply.result, plan);
  return reply.result as Record<string, unknown>;
}

export function lockService(
  cpu: Cpu,
  allowed: () => boolean,
  available = freemem,
  platform?: LockPlatform,
) {
  const { catalog } = cpu;
  const issued = new Map<
    string,
    { previewId: string; digest: string; expires: number; peak?: number; diskBytes?: number }
  >();
  const pages=new InspectionPages();
  let previewing: AbortController | undefined;
  const identity = (plan: Submit["plan"], frame?: string,evidence?:ReturnType<typeof referenceBinding>) =>
    hash({
      plan,
      source: "kind" in plan ? cpu.solveSource : evidence?cpu.policyLockSource:cpu.lockSource,
      ...(evidence && !("kind" in plan)
        ? isExperiment(plan)
          ? { policyWindow: experimentVersion, engineCommit: pairedCommit, evidence }
          : plan.paired
            ? { policyWindow: plan.paired.version, engineCommit: pairedCommit, evidence }
            : { policyWindow: "policy-explicit-river-window/1", evidence }
        : {}),
      ...("kind" in plan ? { qualityTarget: "fractional-cbb/1", newStorage:"complete-strategy-only/1" } : {}),
      frame,
    });
  function issue<P extends Submit["plan"]>(
    plan: P,
    frame?: string,
    blocked = false, evidence?:ReturnType<typeof referenceBinding>, peak?: number, diskBytes?: number,
  ) {
    const previewId = identity(plan, frame,evidence);
    const intentId = randomUUID();
    if (!blocked) {
      for (const [id, item] of issued)
        if (item.expires <= Date.now() || issued.size >= 256) issued.delete(id);
      issued.set(intentId, {
        previewId,
        digest: hash(plan), peak, diskBytes,
        expires: Date.now() + 15 * 60 * 1000,
      });
    }
    return { plan, previewId, intentId };
  }
  function check(plan: Submit["plan"]) {
    if (!allowed())
      throw problem("INFORMATION_RESTRICTED", "当前不可使用研究服务");
    if ("kind" in plan) {
      if (!cpu.solveSource)
        throw problem("SOLVE_UNAVAILABLE", "CPU 求解器尚未就绪");
      requirePolicySolve(cpu,plan);
      return;
    }
    if (isExperiment(plan)) {
      if (pairedFeatures(cpu)?.opponentProtocol!==experimentVersion)
        throw problem("LOCK_UNAVAILABLE","未启用与原始策略读取器同源的对手模型模块，请检查完整组件");
    } else if (plan.paired && !pairedFeatures(cpu))
      throw problem("LOCK_UNAVAILABLE", "当前未启用经过核验的三街配对研究模块");
    // Production constraints may write the new complete policy window only.
    if(!cpu.policyLockSource||!cpu.host?.policyHost?.policyWindow)
      throw problem("LOCK_UNAVAILABLE",newNodeLockUnavailable);
  }
  function admission(plan: ConstraintPlan) {
    check(plan);
    const entry = cpu.find(plan.studyId);
    if (!entry) throw problem("REFERENCE_REQUIRED","无法找到参考档");
    if (!isExperiment(plan) && !plan.paired) routePolicy(cpu,plan);
    else if (entry.analysisProfile !== "fixed-policy-lazy/1" ||
             policyArchiveLayout(entry.archive,plan.studyId) !== "policy-lossless-1")
      throw problem("LOCK_UNAVAILABLE","仅支持已登记的完整原始策略档");
    return {
      floor: policyReaderMinimum(entry.archive),
      ceiling: adaptiveLock ? undefined : 2 * 1024 * M,
    };
  }
  const windowCost = z.object({
    estimatedBytes: size.positive().safe(),
    estimatedReaderBytes: size.positive().safe(),
    estimatedArchiveBytes: size.positive().safe(),
  });
  // Include a durable job event in each quote. Paired reports have no
  // derived archive. Existing library files are already reflected in free.
  const journalBytes = 2*M;
  function archiveRoom(required = journalBytes) {
    let available: number;
    try { available=workspaceSpace(catalog.library).availableBytes; }
    catch { throw lockLimit("disk-sample",null,null); }
    if (!Number.isSafeInteger(required)||required<=0) throw problem("WORKER_ERROR","工作空间估算无效");
    if (required > available) throw lockLimit("disk", required, available);
    return required;
  }
  async function preview(plan: ConstraintPlan, request?: AbortSignal) {
    request?.throwIfAborted();
    check(plan);
    if (previewing || cpu.busy()) throw problem("BUSY", "正在预览另一项约束");
    catalog.ensureWritable();
    if (plan.root.some((step, i) => plan.path[i] !== step))
      throw problem("WINDOW_MISMATCH", "观察根必须覆盖锁定节点");
    const controller = (previewing = new AbortController());
    try {
      const pending = request ? AbortSignal.any([request, controller.signal]) : controller.signal;
      return await admitLock({ platform, signal: pending, available, ...admission(plan) }, async (signal, grant) => {
        check(plan);
        if (cpu.busy()) throw problem("BUSY", "正在运行其他求解任务");
        const release = cpu.acquire("");
        try {
          if (isExperiment(plan) || plan.paired) {
            archiveRoom();
            const r = isExperiment(plan)
              ? await opponentWorker({cpu,plan,signal,grant,pages}, "preview")
              : await pairedWorker({cpu,plan,signal,grant}, "preview");
            check(plan);
            signal.throwIfAborted();
            const peak = checkLockPeak(r.cost,grant);
            return { ...r, engineCommit: pairedCommit, ...issue(plan, undefined, false, pairedBinding(r), peak,journalBytes) };
          }
          const result = await worker(cpu, plan, signal, grant);
          check(plan);
          signal.throwIfAborted();
          const cost = windowCost.parse(result.cost);
          const peak = checkLockPeak(cost,grant);
          const diskBytes=archiveRoom(cost.estimatedArchiveBytes+journalBytes);
          return { ...result, ...issue(plan,undefined,false,referenceBinding(result,plan),peak,diskBytes) };
        } finally {
          release();
        }
      });
    } finally {
      previewing = undefined;
    }
  }
  async function solvePreview(plan: SolvePlan) {
    check(plan);
    if (previewing || cpu.busy()) throw problem("BUSY", "已有预检或求解在运行");
    catalog.ensureWritable();
    const { frame, summary } = compileSolve(plan);
    const controller = (previewing = new AbortController());
    try {
      const event = await cpu.research(
        solveInput(plan, frame),
        controller.signal,
      );
      check(plan);
      controller.signal.throwIfAborted();
      const resource = cpuResourceMessage(event);
      if (resource) throw problem("RESOURCE_LIMIT", resource);
      const parsed = cpuCost.safeParse(event.plan);
      if (event.stage !== "planned" || !parsed.success)
        throw problem(
          "WORKER_ERROR",
          "CPU 预检未返回有效的资源估算，请检查求解器状态后重新预检",
        );
      const expected=policySolvePlan.parse(plan).targetIntent;
      if(parsed.data.startStreet!==policySolveStreet(plan)||hash(parsed.data.targetIntent)!==hash(expected)||
        hash(parsed.data.targetExpectation)!==hash(storageTargetExpectation(expected.profile,"cpu",policySolveStreet(plan))))
        throw problem("WORKER_ERROR","CPU preflight did not authenticate the requested policy target.");
      const cost = { ...parsed.data, ...threshold(plan) };
      return { ...issue(plan, frame, cost.blocked.length > 0), summary, cost };
    } finally {
      previewing = undefined;
    }
  }
  const home = join(catalog.home, "experiments");
  const pending = (id: string) => resolve(catalog.library, id + ".rls");
  async function execute(input: Submit, jobId: string, signal: AbortSignal, grant?: LockGrant) {
    const plan = input.plan;
    check(plan);
    if ("kind" in plan) {
      const { frame } = compileSolve(plan);
      if (input.previewId !== identity(plan, frame))
        throw problem("STALE_PREVIEW", "求解输入或求解器已更新，请重新预览");
      const event = await cpu.research(solveInput(plan, frame), signal, {
        jobId,
        verify(raw) {
          check(plan);
          signal.throwIfAborted();
          return verifySolve(raw, plan);
        },
      });
      const resource = cpuResourceMessage(event, "launch");
      if (resource) throw problem("RESOURCE_LIMIT", resource);
      if (
        event.stage !== "saved" &&
        (event.message === "verification" || event.message === "numerical")
      )
        throw problem(
          "WORKER_ERROR",
          "档案写入或数值校验失败，未发布。请保留原计划和审计设置，核对存储模式与预算",
        );
      if (event.stage !== "saved")
        throw problem(
          "WORKER_ERROR",
          "求解或发布失败，请检查计算资源并重新预检",
        );
      const receipt = verifySolve(event.receipt, plan);
      if (event.key !== receipt.manifestSha256)
        throw Error("基础求解档案摘要不匹配");
      return { studyId: event.key, receipt };
    }
    if (!grant) throw problem("WORKER_ERROR","锁定任务缺少资源授权");
    if (isExperiment(plan) || plan.paired) {
      if (cpu.busy()) throw problem("BUSY", "已有其他求解或预检任务在运行");
      archiveRoom();
      const release = cpu.acquire("");
      try {
        const r = isExperiment(plan)
          ? await opponentWorker({cpu,plan,signal,grant}, "solve")
          : await pairedWorker({cpu,plan,signal,grant}, "solve");
        checkLockPeak(r.cost, grant);
        check(plan);
        signal.throwIfAborted();
        const previewId = identity(plan, undefined, pairedBinding(r));
        if (input.previewId !== previewId)
          throw problem("STALE_PREVIEW", "参考策略、求解引擎或预检证据已变化");
        const body = { ...r, jobId, plan, previewId, engineCommit: pairedCommit };
        archiveRoom();
        return { ...body, evidenceSha256: hash(body) };
      } finally {
        release();
      }
    }
    const policy=routePolicy(cpu,plan);
    if (!policy&&input.previewId !== identity(plan))
      throw problem("STALE_PREVIEW", "求解器已更新，请重新预览");
    const source = cpu.find(plan.studyId);
    if (!source) throw problem("REFERENCE_REQUIRED", "无法找到参考档");
    const sourceStamp=policy?archivePublicationIdentity(source.archive):undefined;
    const dir = join(home, jobId);
    // Another desktop solver may own the publisher even when the lock queue is empty.
    if (cpu.busy())
      throw problem("BUSY", "其他求解任务占用解库，请在其完成后重新预览");
    const release = cpu.acquire(dir);
    const temp = pending(jobId);
    try {
      mkdirSync(dir);
      const result = await worker(cpu, plan, signal, grant, temp);
      const cost = windowCost.parse(result.cost);
      checkLockPeak(cost,grant);
      signal.throwIfAborted();
      const studyId = studyDigest.parse(result.manifestSha256);
      const publicationIdentity=archivePublicationIdentity(temp);
      let normalizedResult:Record<string,unknown>=result;
      if(policy){
        const r=windowReceipt.parse(result);
        if(input.previewId!==identity(plan,undefined,referenceBinding(r,plan)))
          throw problem("STALE_PREVIEW","参考策略或约束预览已变化，请重新预览");
        const reader=await PolicyArchiveReader.open(cpu.host.policyHost!,{archive:temp,manifestSha256:studyId,label:"Node Lock"},120_000);
        try{
          const meta=reader.meta;
          const original=await PolicyArchiveReader.open(cpu.host.policyHost!,{archive:source.archive,manifestSha256:plan.studyId,label:source.label});
          try{
            if(original.meta.sourceKind==="locked-river-window/1"||
              original.meta.provenance.policySha256!==r.referencePolicySha256)
              throw Error("Original strategy evidence mismatch");
            if(meta.sourceKind==="locked-river-window/1"&&
              (meta.provenance.referenceGameId!==original.meta.gameId||meta.provenance.referenceContextId!==original.meta.contextId))
              throw Error("Original game/context evidence mismatch");
          }finally{await original.close();}
          if(meta.sourceKind!=="locked-river-window/1")throw Error("Invalid derived policy window");
          const p=meta.provenance, root=await reader.node([]), target=await reader.node(plan.path.slice(plan.root.length));
          if(!meta.nodeLock||meta.mode!==plan.mode||p.referenceStudyId!==plan.studyId||
            hash(p.referenceRoot)!==hash(plan.root)||hash(p.referencePath)!==hash(plan.path)||
            p.referencePolicySha256!==r.referencePolicySha256||p.referenceReportSha256!==r.reportSha256||
            p.policySha256!==r.logicalPolicySha256||p.nodes!==r.nodes||meta.gameId!==r.gameId||
            root.gameId!==r.gameId||target.actor!==r.actor||hash(target.actions)!==hash(r.actions)||
            r.quality.mode!==plan.mode||r.quality.rounds!==r.rounds||r.archiveBytes!==lstatSync(temp).size||
            !Number.isSafeInteger(meta.game.potBb*100)&&Math.abs(Math.round(meta.game.potBb*100)-meta.game.potBb*100)>1e-7)
            throw Error("Derived policy receipt identity mismatch");
          // Exact origin metadata and source constraint certificate are checked
          // by the native window reader's full byte verification.
          await reader.verify();
          signal.throwIfAborted();
          if(plan.rule.kind==="manual"){
            const report=await reader.range(plan.path.slice(plan.root.length),r.actor);
            for(const [combo,row] of Object.entries(plan.rule.rows)){
              const found=report.rows.find(x=>x.combo===combo);
              if(!found||!found.strategy)throw Error("Derived lock row missing");
              for(const [action,value] of Object.entries(row)){
                const i=target.actions.indexOf(action);
                if(i<0||Math.abs(found.strategy[i]-value)>1e-10)throw Error("Derived lock row drift");
              }
            }
          }else{
            const action=plan.rule.action;
            if(typeof r.target!=="number"||!meta.nodeLock.targets.some(t=>t.action===action&&hash(t.path)===hash(plan.path.slice(plan.root.length))&&
              Math.abs(t.target-(r.target as number))<=1e-10))throw Error("Derived lock target missing");
          }
          if(hash(meta.nodeLock.targets)!==hash((r.quality.targets as unknown[]).map(x=>studyMeta.shape.nodeLock.unwrap().shape.targets.element.parse(x)))||
             meta.nodeLock.restricted.halfNashConvPctPot!==Math.max(0,r.quality.restricted.halfNashConvPctPot)||
             meta.nodeLock.unlocked.halfNashConvPctPot!==Math.max(0,r.quality.unlocked.halfNashConvPctPot))
            throw Error("Derived policy quality mismatch");
          normalizedResult={...r,quality:{solution:r.quality},board:meta.game.board,pot:Math.round(meta.game.potBb*100),
            constraintSha256:p.constraintSha256,referenceGameId:p.referenceGameId,referenceContextId:p.referenceContextId,sourceKind:meta.sourceKind};
        }finally{await reader.close();}
      }else{
      const reader = new StudyS1({
        archive: temp,
        manifestSha256: studyId,
        label: "Node Lock",
      });
      try {
        const meta = await reader.request(studyMeta, { op: "meta" });
        const root = await reader.request(studyNode, { op: "node", path: [] });
        if (
          !meta.quality?.solution ||
          meta.provenance.referenceStudyId !== plan.studyId ||
          meta.provenance.referencePolicy !==
            (plan.referencePolicy ?? "exact") ||
          meta.provenance.referenceEncoding !== result.referenceEncoding ||
          hash(meta.provenance.referenceRoot) !== hash(plan.root) ||
          root.gameId !== result.gameId ||
          hash(meta.provenance.referencePath) !== hash(plan.path)
        )
          throw Error("无法核对约束结果");
      } finally {
        await reader.close();
      }
      }
      check(plan);
      signal.throwIfAborted();
      if (!cpu.find(plan.studyId)) throw Error("参考研究已移除");
      if(sourceStamp&&hash(archivePublicationIdentity(source.archive))!==hash(sourceStamp))throw Error("参考策略已变化，未登记锁定结果");
      const receipt = {
        ...normalizedResult,
        studyId,
        mode: policy?"compact":"s1",
        lockMode: plan.mode,
        source: "Node Lock",
        jobId,
      };
      const rule = plan.rule;
      const label =
        rule.kind === "manual"
          ? "组合 " + Object.keys(rule.rows).length
          : (rule.kind === "ev" ? "EV " : "") +
            ({ fold: "弃牌", call: "跟注", check: "过牌" }[rule.action] ??
              rule.action) +
            (rule.deltaPp >= 0 ? " +" : " ") +
            rule.deltaPp +
            "pp";
      catalog.publishGpu(
        jobId,
        receipt,
        ("锁定 · " + label + " · " + source.label).slice(0, 100),
        publicationIdentity,
      );
      return receipt;
    } finally {
      release();
      if (!catalog.ownsPublication(jobId)) rmSync(temp, { force: true });
      rmSync(join(dir, "cancel"), { force: true });
      if (existsSync(dir)) rmdirSync(dir);
    }
  }
  async function run(input: Submit, jobId: string, signal: AbortSignal) {
    try {
      // Compact solve already has its own gate. The job journal owns
      // cancellation and a verified publication still wins a cancellation race.
      if ("kind" in input.plan) return await execute(input, jobId, signal);
      let item = issued.get(input.intentId);
      if (!item) {
        // A queued job can outlive the process or the in-memory preview map.
        // Recompute its quote with a fresh grant and the same source binding.
        const fresh = await preview(input.plan,signal);
        item=issued.get(fresh.intentId);
        issued.delete(fresh.intentId);
      }
      if (!item || item.previewId!==input.previewId || item.digest!==hash(input.plan) ||
          !item.peak || !item.diskBytes)
        throw problem("STALE_PREVIEW","参考策略或约束预览已变化，请重新预览");
      const { peak, diskBytes }=item;
      return await admitLock({ platform, signal, available, ...admission(input.plan), peak, diskBytes, execution:true },
        (admitted, grant) => {
          archiveRoom(diskBytes);
          return execute(input,jobId,admitted,grant);
        });
    } catch (err) {
      if (err instanceof Error && err.name==="AbortError" && !signal.aborted) jobs.cancel(jobId);
      if (publicLockDetail(err).limitDetail) throw err;
      // Native process and filesystem failures can contain private workspace paths.
      if (
        err instanceof Error &&
        (/^[\u4e00-\u9fff]/.test(err.message) ||
          ["POLICY_STORAGE_REQUIRED","SOLVE_UNAVAILABLE","LOCK_UNAVAILABLE"].includes(String((err as {code?:unknown}).code))) &&
        !/[\\/]/.test(err.message)
      )
        throw err;
      throw Error("无法完成求解或发布，请检查原档、解库空间和求解器状态");
    }
  }
  const jobs = researchJobs(home, run, (id, plan) => {
    const record = catalog
      .list()
      .entries.find((r) => r.receipt.jobId === id && r.available && !r.trash);
    if (!record || !plan) return record?.receipt;
    const receipt = verifySolve(record.receipt, plan, true);
    return { studyId: receipt.manifestSha256, receipt };
  });
  return {
    preview,
    solvePreview,
    paired: () => pairedFeatures(cpu),
    jobs: {
      ...jobs,
      get(jobId: string) {
        const job = jobs.get(jobId);
        if (job.result?.version === "node-lock/2")
          job.result = readPairedReceipt(jobId, job.result);
        if (job.result?.version === experimentVersion)
          job.result = readOpponentReceipt(jobId, job.result);
        return job;
      },
    },
    submit(input: Submit) {
      return jobs.submit(input, () => {
        check(input.plan);
        catalog.ensureWritable();
        const item = issued.get(input.intentId);
        if (
          !item ||
          item.expires <= Date.now() ||
          item.previewId !== input.previewId ||
          item.digest !== hash(input.plan)
        )
          throw problem("STALE_PREVIEW", "计划已变化或预览已过期，请重新预览");
        const jobsNow = jobs.list();
        if (
          cpu.busy() &&
          !jobsNow.some(
            (j) => j.status === "running" || j.status === "cancelling",
          )
        )
          throw problem("BUSY", "其他求解任务正在运行，请稍后重试");
        if (jobsNow.filter((j) => j.status === "queued").length >= 4)
          throw problem("BUSY", "研究队列已满");
      });
    },
    close() {
      previewing?.abort();
      pages.clear();
      return jobs.close();
    },
  };
}
