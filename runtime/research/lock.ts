import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmdirSync, rmSync, statfsSync } from "node:fs";
import { freemem } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import type { LockPlan } from "../../contracts/research.ts";
import { policySolvePlan, type SolvePlan } from "../../contracts/research-solve.ts";
import { frozenPolicySource, storageTargetIntent, storageTargetWitness, storageVerification, storageValueCoverage, storageTargetExpectation } from "../../contracts/solver/storage-target.ts";
import { frozenSourceDigest, verifyStorageTargetBinding } from "../engines/storage-target-binding.ts";
import compactWorker from "../../contracts/solver/compact-worker.json";
import { requirePolicySolve, policySolveStreet, newNodeLockUnavailable } from "./policy-solve.ts";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { cap, M } from "../analysis/managed-studies.ts";
import { StudyS1 } from "../engines/study-s1.ts";
import { studyMeta, studyNode } from "../../contracts/solver/offline-study.ts";
import { researchJobs, type Submit } from "../jobs/research.ts";
import { hash } from "../store.ts";
import { type Cpu, problem } from "./observe.ts";
import { compileSolve } from "./model.ts";
import { qualityTargetCbb } from "../../contracts/study-quality.ts";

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
function worker(
  cpu: Cpu,
  plan: LockPlan,
  signal: AbortSignal,
  memoryBytes: number,
  output?: string,
) {
  const entry = cpu.find(plan.studyId);
  if(entry?.analysisProfile==="fixed-policy-lazy/1")throw problem("LOCK_UNAVAILABLE","Policy archive Node Lock is not supported yet.");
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
  if (!entry || !cpu.lockSource)
    throw problem(
      "REFERENCE_REQUIRED",
      "需要已登记的精确研究档和支持锁定的 CPU 模块",
    );
  return new Promise<Record<string, unknown>>((accept, reject) => {
    const child = spawn(
      cpu.host.python,
      [
        "-I",
        "-B",
        "-c",
        script,
        cpu.host.evaluationRoot,
        entry.archive,
        String(memoryBytes),
        String(sourceNodes),
      ],
      {
        windowsHide: true,
        env: { ...process.env, OPENBLAS_NUM_THREADS: "1" },
        stdio: "pipe",
      },
    );
    const stop = () => {
      child.kill();
    };
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    const timer = setTimeout(stop, output ? 120000 : 30000);
    let raw = "";
    child.stdout.setEncoding("utf8").on("data", (part) => {
      raw += part;
      if (raw.length > 1024 * 1024) stop();
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.once("error", () =>
      reject(problem("WORKER_ERROR", "无法启动 CPU 研究模块")),
    );
    child.once("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      try {
        if (code !== 0) throw Error();
        const reply = JSON.parse(raw);
        if (reply.error)
          return reject(
            problem(
              reply.code === "RESOURCE_LIMIT"
                ? "RESOURCE_LIMIT"
                : "LOCK_INVALID",
              reply.error,
            ),
          );
        if (!reply.result || reply.result.referenceStudyId !== plan.studyId)
          throw Error();
        accept(reply.result);
      } catch {
        reject(
          problem(
            "WORKER_ERROR",
            "约束计算已停止或无法核对结果，请检查研究档、计算规模和运行环境",
          ),
        );
      }
    });
    child.stdin.end(
      JSON.stringify({ ...plan, action: output ? "solve" : "preview", output }),
    );
  });
}

export function lockService(
  cpu: Cpu,
  allowed: () => boolean,
  available = freemem,
) {
  const { catalog } = cpu;
  const issued = new Map<
    string,
    { previewId: string; digest: string; expires: number }
  >();
  let previewing: AbortController | undefined;
  const identity = (plan: Submit["plan"], frame?: string) =>
    hash({
      plan,
      source: "kind" in plan ? cpu.solveSource : cpu.lockSource,
      ...("kind" in plan ? { qualityTarget: "fractional-cbb/1", newStorage:"complete-strategy-only/1" } : {}),
      frame,
    });
  function issue<P extends Submit["plan"]>(
    plan: P,
    frame?: string,
    blocked = false,
  ) {
    const previewId = identity(plan, frame);
    const intentId = randomUUID();
    if (!blocked) {
      for (const [id, item] of issued)
        if (item.expires <= Date.now() || issued.size >= 256) issued.delete(id);
      issued.set(intentId, {
        previewId,
        digest: hash(plan),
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
    // Existing S1 Node Lock results may be read; its producer cannot write strategy-only yet.
    throw problem("LOCK_UNAVAILABLE",newNodeLockUnavailable);
  }
  function guardMemory(required = 258 * M) {
    const free = available();
    if (
      !Number.isSafeInteger(free) ||
      !Number.isSafeInteger(required) ||
      required < 0 ||
      free - 768 * M < required
    )
      throw problem("RESOURCE_LIMIT", "可用内存不足，请先释放内存");
    return Math.min(2 * 1024 * M, free - 768 * M);
  }
  const windowCost = z.object({
    estimatedBytes: size.positive().max(1024 * M),
    estimatedReaderBytes: size.positive().max(2 * 1024 * M),
    estimatedArchiveBytes: size.positive().max(1024 * M),
  });
  async function preview(plan: LockPlan) {
    check(plan);
    if (previewing || cpu.busy()) throw problem("BUSY", "正在预览另一项约束");
    catalog.ensureWritable();
    if (plan.root.some((step, i) => plan.path[i] !== step))
      throw problem("WINDOW_MISMATCH", "观察根必须覆盖锁定节点");
    const release = cpu.acquire("");
    const controller = (previewing = new AbortController());
    try {
      const result = await worker(cpu, plan, controller.signal, guardMemory());
      check(plan);
      const cost = windowCost.parse(result.cost);
      guardMemory(cost.estimatedBytes + cost.estimatedReaderBytes);
      const fs = statfsSync(catalog.library);
      if (
        cost.estimatedArchiveBytes >
        Math.min(
          fs.bavail * fs.bsize - 64 * M,
          cap -
            catalog
              .list()
              .entries.reduce((s, e) => s + e.receipt.archiveBytes, 0),
        )
      )
        throw problem("RESOURCE_LIMIT", "研究库预算或磁盘空间不足");
      return { ...result, ...issue(plan) };
    } finally {
      previewing = undefined;
      release();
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
      const parsed = cpuCost.safeParse(event.plan);
      if (event.stage !== "planned" || !parsed.success)
        throw problem(
          "WORKER_ERROR",
          "CPU 预检失败，请检查范围、行动树和计算资源",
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
  async function execute(input: Submit, jobId: string, signal: AbortSignal) {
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
    if (input.previewId !== identity(plan))
      throw problem("STALE_PREVIEW", "求解器已更新，请重新预览");
    const source = cpu.find(plan.studyId);
    if (!source) throw problem("REFERENCE_REQUIRED", "无法找到参考档");
    const dir = join(home, jobId);
    // Another desktop solver may own the publisher even when the lock queue is empty.
    if (cpu.busy() || previewing)
      throw problem("BUSY", "其他求解任务占用解库，请在其完成后重新预览");
    const release = cpu.acquire(dir);
    const temp = pending(jobId);
    try {
      mkdirSync(dir);
      const result = await worker(cpu, plan, signal, guardMemory(), temp);
      const cost = windowCost.parse(result.cost);
      guardMemory(cost.estimatedBytes + cost.estimatedReaderBytes);
      const studyId = studyDigest.parse(result.manifestSha256);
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
      check(plan);
      signal.throwIfAborted();
      if (!cpu.find(plan.studyId)) throw Error("参考研究已移除");
      const receipt = {
        ...result,
        studyId,
        mode: "s1",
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
      return await execute(input, jobId, signal);
    } catch (err) {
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
    jobs,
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
      return jobs.close();
    },
  };
}
