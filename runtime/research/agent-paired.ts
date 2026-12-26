import { z } from "zod";
import {
  pairedPreview,
  type PairedResult,
} from "../../contracts/research-paired-report.ts";
import { type LockPlan } from "../../contracts/research.ts";
import { readPairedReceipt, verifyPaired } from "./paired-evidence.ts";
import {
  pairedBrief,
  effectLabel,
  type PairedBrief,
} from "../../src/modules/analysis/coach-paired.ts";

const seatName = (s: number) => (s === 0 ? "OOP" : "IP");
const value = (x: number) => x.toFixed(6);
const signed = (x: number) => (x > 0 ? "+" : "") + value(x);

export function pairedDescription(raw: unknown, plan: LockPlan) {
  const p = pairedPreview.parse(raw);
  verifyPaired(plan, p);
  return [
    "配对实验 " + p.referenceStudyId.slice(0, 10),
    p.rootBoard.join(" ") + " · 观察根 " + JSON.stringify(p.referenceRoot),
    seatName(p.actor) +
      " 锁定 " +
      p.constraints.length +
      " 处，共 " +
      p.constraints.reduce((n, t) => n + t.rows.length, 0) +
      " 条组合",
    p.mode === "response"
      ? "固定对手，分别计算一次最佳回应"
      : "无锁和受限各最多 " +
        p.rounds +
        " 轮，目标 " +
        p.targetPctPot +
        "% 底池",
    "CPU FP64 · " +
      p.cost.nodes +
      " 节点 · 预计 " +
      ((p.cost.estimatedBytes + p.cost.estimatedReaderBytes) / 1048576).toFixed(
        1,
      ) +
      " MiB",
    "保存对照报告，原档不变",
  ].join(" · ");
}

export function summarizePaired(r: PairedResult): PairedBrief {
  const s = r.responder;
  function side(part: PairedResult["locked"]) {
    return {
      evBb: part.evBb[s],
      rounds: part.rounds,
      stop: part.stop,
      targetMet: part.targetMet,
      restrictedPct: part.restricted.halfNashConvPctPot,
      unlockedPct: part.unlocked.halfNashConvPctPot,
      trainingMs: part.trainingMs,
      convergenceMs: part.convergenceMs,
    };
  }
  const settings = r.plan.paired;
  if (!settings || r.plan.rule.kind !== "manual")
    throw Error("配对实验缺少逐组合约束。");
  const targets = [r.plan.rule, ...settings.extra];
  const points = r.constraints.map((c, index) => {
    const node = r.nodes.find(
      (n) => JSON.stringify(n.path) === JSON.stringify(c.path),
    );
    if (!node) throw Error("锁定处没有对应的实验读数。");
    const sample = [];
    for (const row of c.rows) {
      const actions = targets[index].rows[row.combo];
      for (const [action, to] of Object.entries(actions)) {
        sample.push({
          combo: row.combo,
          action,
          to,
          from: row.reference[c.actions.indexOf(action)],
          jointMass: row.referenceJointMass,
        });
        if (sample.length >= 4) break;
      }
      if (sample.length >= 4) break;
    }
    return {
      path: c.path,
      actor: c.actor,
      board: c.board,
      callCbb: c.callCbb,
      potCbb: c.potCbb,
      reach: node.locked.reach,
      count: c.rows.length,
      sample,
    };
  });
  return pairedBrief.parse({
    version: r.version,
    jobId: r.jobId,
    evidenceSha256: r.evidenceSha256,
    engineCommit: r.engineCommit,
    referenceStudyId: r.referenceStudyId,
    referenceRoot: r.referenceRoot,
    referencePath: r.referencePath,
    rootBoard: r.rootBoard,
    rootPotCbb: r.rootPotCbb,
    actor: r.actor,
    responder: s,
    mode: r.mode,
    units: r.units,
    targetPctPot: r.targetPctPot,
    deltaBb: r.deltaBb,
    bothMet: r.bothMet,
    deltaBoundsBb: r.deltaBoundsBb,
    qualityBasis: r.qualityBasis,
    sourceBb: r.source.evBb[s],
    fixedBb: r.fixed.evBb[s],
    adaptationBb: r.responseComparison?.adaptationBb,
    baseline: side(r.baseline),
    locked: side(r.locked),
    points,
  });
}

export function pairedJobBrief(raw: unknown) {
  const job = z
    .object({
      jobId: z.uuid(),
      status: z.string(),
      result: z.unknown().optional(),
    })
    .parse(raw);
  if (
    !z.object({ version: z.literal("node-lock/2") }).safeParse(job.result)
      .success
  )
    return;
  if (job.status !== "succeeded") throw Error("实验尚未完成。");
  return summarizePaired(readPairedReceipt(job.jobId, job.result));
}
export function pairedExplanation(p: PairedBrief) {
  const description =
    p.mode === "response"
      ? "固定对手，比较同一席的最佳回应"
      : "同窗无锁与受限分别重求";
  const lines = [
    "配对实验 · " + description + " · " + p.rootBoard.join(" "),
    seatName(p.responder) +
      " 收益 " +
      value(p.baseline.evBb) +
      " → " +
      value(p.locked.evBb) +
      " bb，变化 " +
      signed(p.deltaBb) +
      " bb。",
    effectLabel(p.deltaBb, p.deltaBoundsBb) +
      "。以匹配底池平分为零点，局部差不能相加。",
    "仅按原策略继续时 " +
      value(p.sourceBb) +
      " → " +
      value(p.fixedBb) +
      " bb。",
    ...(p.mode === "response"
      ? [
          "回应增益 " +
            signed(p.adaptationBb ?? p.locked.evBb - p.fixedBb) +
            " bb，只针对两套固定对手策略。",
        ]
      : [
          "无锁 " +
            p.baseline.rounds +
            " 轮，受限 " +
            p.locked.rounds +
            " 轮，" +
            (p.bothMet ? "两侧均达目标" : "未同时达标") +
            "。",
        ]),
    ...(p.deltaBoundsBb
      ? ["收益差界 [" + p.deltaBoundsBb.map(signed).join(", ") + "] bb。"]
      : []),
    ...p.points.map(
      (n) =>
        "路径 " +
        JSON.stringify(n.path) +
        "，" +
        n.count +
        " 条组合，待跟 " +
        n.callCbb / 100 +
        " bb。" +
        (n.reach === 0 ? "锁定后未到达，条件 EV 不可用。" : ""),
    ),
    "依据 " +
      p.version +
      " · 原档 " +
      p.referenceStudyId.slice(0, 12) +
      " · 回执 " +
      p.evidenceSha256.slice(0, 12) +
      "。原档未改，本次只保存实验报告。",
  ];
  return {
    jobId: p.jobId,
    experiment: p,
    assumptions: null,
    referenceComparison: false,
    verified: lines.join("\n"),
  };
}
