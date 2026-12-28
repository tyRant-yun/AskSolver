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
  observationWindow,
  experimentQuality,
  bypassesCheck,
  bypassExplanation,
  type PairedBrief,
} from "../../src/modules/analysis/coach-paired.ts";

const seatName = (s: number) => (s === 0 ? "OOP" : "IP");
const value = (x: number) => x.toFixed(6);
const signed = (x: number) => (x > 0 ? "+" : "") + value(x);

export function pairedDescription(raw: unknown, plan: LockPlan) {
  const p = pairedPreview.parse(raw);
  verifyPaired(plan, p);
  const count = p.constraints.length;
  const hands = p.constraints.reduce((n, t) => n + t.rows.length, 0);
  const ram = (
    (p.cost.estimatedBytes + p.cost.estimatedReaderBytes) /
    1048576
  ).toFixed(1);
  const archive = Math.ceil(p.cost.estimatedArchiveBytes / 1048576);
  function describe(en: boolean) {
    const t = (cn: string, us: string) => (en ? us : cn);
    return [
      t("配对实验 ", "Paired study ") + p.referenceStudyId.slice(0, 10),
      p.rootBoard.join(" ") + " · " + observationWindow(p.referenceRoot, t),
      seatName(p.actor) +
        t(" 锁定 ", " locked at ") +
        count +
        t(" 处，共 ", count === 1 ? " point, " : " points, ") +
        hands +
        t(" 条组合", hands === 1 ? " hand row" : " hand rows"),
      p.mode === "response"
        ? t(
            "固定对手，分别计算一次最佳回应",
            "One best response against each fixed opponent",
          )
        : t(
            "无锁和受限各最多 ",
            "Original and constrained solves, each capped at ",
          ) +
          p.rounds +
          t(" 轮，目标 ", " rounds, target ") +
          p.targetPctPot +
          t("% 底池", "% of pot"),
      experimentQuality(p.qualityBasis, t),
      "CPU FP64 · " +
        p.cost.nodes +
        t(" 节点 · 预计内存 ", " nodes · Estimated RAM ") +
        ram +
        " MiB" +
        t(" · 存档 ", " · Archive ") +
        archive +
        " MiB",
      t(
        "保存对照报告，原档不变",
        "Saves a comparison report and preserves the source study",
      ),
    ].join(" · ");
  }
  return { description: describe(false), descriptionEn: describe(true) };
}

// In a full turn experiment the responder can avoid every changed node.
// Verify the opener from physical hands as well as the reported distribution.
function turnOpening(r: PairedResult) {
  const root = r.nodes[0];
  if (
    r.mode !== "response" ||
    r.referenceRoot.length ||
    r.rootBoard.length !== 4 ||
    root.kind !== "decision" ||
    root.actions.length < 2 ||
    root.actor !== r.responder
  )
    return;
  for (const side of [root.source, root.baseline, root.locked]) {
    const f = side.frequencies;
    if (!f || f.length !== root.actions.length) return;
    const weights = root.actions.map(() => 0);
    let mass = 0;
    for (const { jointMass, strategy, status, blocked } of side.rows[
      r.responder
    ]) {
      if (!jointMass) continue;
      if (blocked || status !== "live" || strategy?.length !== f.length) return;
      mass += jointMass;
      for (let i = 0; i < f.length; i++) weights[i] += jointMass * strategy[i];
    }
    if (
      !mass ||
      f.some(
        (v, i) =>
          (v === 0) !== (weights[i] === 0) ||
          Math.abs(weights[i] / mass - v) > 1e-8,
      )
    )
      return;
  }
  return root.actions.map((action, i) => ({
    action,
    source: root.source.frequencies![i],
    baseline: root.baseline.frequencies![i],
    locked: root.locked.frequencies![i],
  }));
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
  // Keep actual reach distinct from the same strategy reweighted onto the
  // source range. A zero-reach continuation cannot teach a decision frequency.
  const observations = settings.observe.flatMap((path) => {
    const n = r.nodes.find(
      (n) => JSON.stringify(n.path) === JSON.stringify(path),
    );
    if (!n || n.actor !== s || n.kind !== "decision") return [];
    const i = n.actions.indexOf("call");
    if (i < 0) return [];
    const read = (v: typeof n.source) =>
      v.reach > 0 ? (v.frequencies?.[i] ?? null) : null;
    const project = (v: typeof n.source) =>
      v.reach > 0 && n.source.reach > 0 ? (v.onReference?.[i] ?? null) : null;
    return [
      {
        path,
        board: n.board,
        action: "call",
        callCbb: n.callCbb,
        potCbb: n.potCbb,
        sourceReach: n.source.reach,
        baselineReach: n.baseline.reach,
        lockedReach: n.locked.reach,
        source: read(n.source),
        baseline: read(n.baseline),
        locked: read(n.locked),
        baselineOnSource: project(n.baseline),
        lockedOnSource: project(n.locked),
      },
    ];
  });
  return pairedBrief.parse({
    ...(observations.length ? { observations, opening: turnOpening(r) } : {}),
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
export function pairedExplanation(p: PairedBrief, en = false) {
  const description =
    p.mode === "response"
      ? en
        ? "Compare best responses for the same seat against two fixed opponents"
        : "固定对手，比较同一席的最佳回应"
      : en
        ? "Separate unrestricted and constrained solves in the same window"
        : "同窗无锁与受限分别重求";
  const text = (zh: string, english: string) => (en ? english : zh);
  const lines = [
    text("配对实验 · ", "Paired experiment · ") +
      description +
      " · " +
      p.rootBoard.join(" ") +
      " · " +
      observationWindow(p.referenceRoot, text),
    experimentQuality(p.qualityBasis, text),
    ...(bypassesCheck(p) ? [bypassExplanation(text)] : []),
    seatName(p.responder) +
      text(" 收益 ", " payoff ") +
      value(p.baseline.evBb) +
      " → " +
      value(p.locked.evBb) +
      text(" bb，变化 ", " bb, change ") +
      signed(p.deltaBb) +
      " bb",
    effectLabel(p.deltaBb, p.deltaBoundsBb, en) +
      text(
        "。以匹配底池平分为零点，局部差不能相加。",
        ". Zero is an even split of the matched pot. Do not add local differences.",
      ),
    text("仅按原策略继续时 ", "Keeping the original strategy ") +
      value(p.sourceBb) +
      " → " +
      value(p.fixedBb) +
      " bb",
    p.mode === "response"
      ? text("回应增益 ", "Adaptation gain ") +
        signed(p.adaptationBb ?? p.locked.evBb - p.fixedBb) +
        text(
          " bb，仅比较面对同一改动对手时调整与不调整的差别。",
          " bb against the modified opponent, relative to keeping the original strategy.",
        )
      : text("无锁 ", "Unrestricted ") +
        p.baseline.rounds +
        text(" 轮，受限 ", " rounds, constrained ") +
        p.locked.rounds +
        text(" 轮，", " rounds. ") +
        (p.bothMet
          ? text("两侧均达目标", "Both targets met")
          : text("未同时达标", "Both targets were not confirmed")),
    ...(p.mode === "equilibrium"
      ? [text(
          "窗口半 NashConv（占窗口起始底池） · 无锁基线 ",
          "Window half NashConv (% of initial window pot) · baseline ",
        ) + value(p.baseline.restrictedPct) + text("%，受限策略 ", "%, constrained strategy ") +
          value(p.locked.restrictedPct) + text(
            "%，解除约束后重评同一策略 ",
            "%, same strategy re-evaluated without the lock ",
          ) + value(p.locked.unlockedPct) + text(
            "%。重评没有重新求解，也不代表原档的整体误差。",
            "%. Re-evaluation is not a fresh solve or an estimate of global archive error.",
          )]
      : []),
    ...(p.deltaBoundsBb
      ? [
          text("收益差界 [", "Payoff difference bounds [") +
            p.deltaBoundsBb.map(signed).join(", ") +
            "] bb",
        ]
      : []),
    ...p.points.map(
      (n) =>
        text("路径 ", "Path ") +
        JSON.stringify(n.path) +
        " · " +
        n.count +
        text(" 条组合，待跟 ", " combos, to call ") +
        n.callCbb / 100 +
        " bb" +
        (n.reach === 0
          ? text(
              "。锁定后未到达，条件 EV 不可用。",
              ". Unreached after the lock. Conditional EV unavailable.",
            )
          : ""),
    ),
    ...(p.observations ?? []).map((n) => {
      const fmt = (v: number | null) =>
        v === null ? text("未到达", "unreached") : (v * 100).toFixed(2) + "%";
      return (
        text("路径 ", "Path ") +
        JSON.stringify(n.path) +
        text(" 待跟 ", " to call ") +
        n.callCbb / 100 +
        text(
          " bb。范围跟注（各自到达）原档 ",
          " bb. Range call rates at each respective reach · original ",
        ) +
        fmt(n.source) +
        text("，基线 ", ", baseline ") +
        fmt(n.baseline) +
        text(" → 受限 ", " → constrained ") +
        fmt(n.locked)
      );
    }),
    text("依据 ", "Source ") +
      p.version +
      text(" · 原档 ", " · study ") +
      p.referenceStudyId.slice(0, 12) +
      text(" · 回执 ", " · receipt ") +
      p.evidenceSha256.slice(0, 12) +
      text(
        "。原档未改，本次只保存实验报告。",
        ". Original study unchanged. Only the experiment report was saved.",
      ),
  ];
  return {
    jobId: p.jobId,
    experiment: p,
    assumptions: null,
    referenceComparison: false,
    verified: lines.join("\n"),
  };
}
