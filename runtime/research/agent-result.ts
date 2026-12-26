import { z } from "zod";
import { pairedBrief } from "../../src/modules/analysis/coach-paired.ts";
import { pairedExplanation } from "./agent-paired.ts";
import { studyNode } from "../../contracts/solver/offline-study.ts";
import { domainAssumptions } from "../../contracts/research-assumptions.ts";
import { nodeMetricFacts, comboMetricFacts } from "../../contracts/research-metric-facts.ts";
import { lockTargetDeltas } from "./metric-facts.ts";
import type {
  ResearchOperation,
  ResearchReply,
} from "../../contracts/research.ts";

const resolved = z.object({
  status: z.literal("succeeded"),
  result: z.object({ studyId: z.string() }),
});
const reference = z.object({
  referenceStudyId: z.string().optional(),
  referenceRoot: studyNode.shape.path.optional(),
});
const target = z.object({
  kind: z.string(),
  action: z.string(),
  reference: z.number(),
  target: z.number(),
  onReference: z.number().nullable(),
  achieved: z.number().nullable(),
});
const quality = z.object({
  targets: z.array(target),
  restricted: z.object({ halfNashConvPctPot: z.number() }),
  unlocked: z.object({ halfNashConvPctPot: z.number() }),
});
const actual = z.object({
  assessment: z
    .object({
      targetMet: z.boolean().nullable(),
      halfCbb: z.number().nullable(),
      targetCbb: z.number().nullable(),
    })
    .nullable(),
  quality: quality.nullable(),
  source: reference,
});
const pct = (p: number | null) =>
  p == null ? "未知" : (p * 100).toFixed(3) + "%";
const value = (v: number | null) => (v === null ? "未知" : v.toFixed(3));
const delta = (v: number) =>
  Math.abs(v) < 0.0005 ? "0.000" : (v > 0 ? "+" : "") + v.toFixed(3);
function action(name: string) {
  const [verb, amount] = name.split(":");
  if (verb === "check") return "过牌";
  if (verb === "call") return "跟注";
  if (verb === "fold") return "弃牌";
  return (
    (verb === "bet-to" ? "下注至 " : "加注至 ") + Number(amount) / 100 + " bb"
  );
}
const decision = z.object({
  node: z.object({
    actions: z.string().array(),
    board: z.string().array(),
    actor: z.number().nullable(),
    potBb: z.number(),
    frequencies: z.number().array().nullable(),
  }),
  combo: z.string(),
  seat: z.number(),
  jointMass: z.number(),
  strategy: z.number().array().nullable(),
  actionEv: z.number().nullable().array().nullable(),
  ev: z.number().nullable(),
  comboMetricFacts: comboMetricFacts.nullish(),
});
const attribution = z.object({
  totalEv: z.number(),
  parts: z.array(
    z.object({
      action: z.number(),
      outcome: z.enum(["fold", "opponentFold", "showdown"]),
      probability: z.number(),
      ev: z.number(),
    }),
  ),
});
export function comboMetrics(raw: unknown, parts?: unknown) {
  const data = decision.safeParse(raw);
  if (!data.success) return;
  const { node, combo, seat, jointMass, strategy, actionEv, ev } = data.data;
  if (!jointMass || node.actor !== seat || !strategy || !node.frequencies)
    return;
  const lines = [
    node.board.join(" ") +
      " · " +
      (seat === 0 ? "OOP " : "IP ") +
      combo +
      " · 底池 " +
      node.potBb +
      " bb · 单手 EV " +
      value(ev) +
      " bb",
  ];
  for (const [i, name] of node.actions.entries())
    lines.push(
      action(name) +
        " · 范围 " +
        pct(node.frequencies[i]) +
        " · 单手 " +
        pct(strategy[i]) +
        (actionEv?.[i] == null
          ? ""
          : " · 动作 EV " + value(actionEv[i]) + " bb"),
    );
  const metrics = data.data.comboMetricFacts;
  if (metrics) lines.push("存档策略类型：" + metrics.kind + "；支持动作EV极差（固定后续策略，并非全局误差界）：" + value(metrics.supportedActionEvSpreadBb) + " bb");
  if (parts) {
    const { totalEv, parts: rows } = attribution.parse(parts);
    lines.push("按首个动作和终局拆分 · 加权合计 " + value(totalEv) + " bb");
    const categories = {
      fold: "本方弃牌",
      opponentFold: "对手弃牌",
      showdown: "摊牌（含输赢）",
    };
    for (const r of rows)
      lines.push(
        action(node.actions[r.action]) +
          " → " +
          categories[r.outcome] +
          " " +
          pct(r.probability) +
          " · 贡献 " +
          delta(r.ev) +
          " bb",
      );
  }
  return lines.join("\n");
}
const reach = z.object({
  inputWeightedCombos: z.number(),
  effectiveWeightedCombos: z.number(),
});
const amount = z.object({ weightedCombos: z.number(), allPct: z.number() });
const portion = amount.extend({ openPct: z.number() });
const preview = z.object({
  board: z.string().array(),
  oop: reach,
  ip: reach,
  actions: z
    .object({
      open: amount,
      threeBet: amount,
      call: portion,
      fourBet: portion,
      fold: portion,
    })
    .nullable(),
  hero: z.object({ combo: z.string(), weight: z.number() }).nullable(),
  continueTopPct: z.number().optional(),
  callBasis: z.string().nullable(),
});
export function rangeMetrics(raw: unknown) {
  const data = preview.safeParse(raw);
  if (!data.success) return;
  const { board, oop, ip, actions, hero, continueTopPct, callBasis } =
    data.data;
  const mass = (s: z.infer<typeof reach>) =>
    value(s.inputWeightedCombos) + " → " + value(s.effectiveWeightedCombos);
  const lines = [
    board.join(" ") + " · 加权组合（去公共牌前 → 后）",
    "OOP " + mass(oop) + " · IP " + mass(ip),
  ];
  if (hero) lines.push(hero.combo + " 权重 " + pct(hero.weight));
  if (actions) {
    lines.push(
      continueTopPct !== undefined
        ? "IP 跟注和 4bet 共用全部起手牌的前 " + continueTopPct + "%"
        : "跟注量分母为" +
            (callBasis === "open" ? "开池总量" : "全部 1326 组合"),
    );
    const part = (x: z.infer<typeof portion>) =>
      value(x.weightedCombos) +
      " · " +
      value(x.allPct) +
      "% / " +
      value(x.openPct) +
      "%";
    lines.push(
      "阻断前 · 共 1326 组合",
      "IP 开池 " +
        value(actions.open.weightedCombos) +
        "（" +
        value(actions.open.allPct) +
        "%） · OOP 3bet " +
        value(actions.threeBet.weightedCombos) +
        "（" +
        value(actions.threeBet.allPct) +
        "%）",
      "IP 继续 " +
        value(actions.call.weightedCombos + actions.fourBet.weightedCombos) +
        " · 只带跟注部分进入翻牌",
      "IP 加权组合 · 占全部 / 占开池",
      "跟注 " +
        part(actions.call) +
        "\n4bet " +
        part(actions.fourBet) +
        "\n弃牌 " +
        part(actions.fold),
      "线性排序是假设，未求解翻前均衡。极化或花色偏好需另设组合权重。",
    );
  }
  return lines.join("\n");
}
// A guard against invented arithmetic, not a semantic proof. Check only a
// single three-bet preview. Comparisons and plans can introduce new numbers.
export function extraFigures(answer: string, sources: unknown[]) {
  const values = (s: string) => s.match(/\d+(?:\.\d+)?/g) ?? [];
  const known = values(JSON.stringify(sources)).map(Number);
  return values(answer).some((token) => {
    const num = Number(token);
    if (Number.isInteger(num) && num < 10) return false;
    const decimals = Math.min(10, token.split(".")[1]?.length ?? 0);
    return !known.some((n) => Number(n.toFixed(decimals)) === num);
  });
}
export function lockMetrics(data: z.infer<typeof quality>) {
  const lines: string[] = [];
  for (const t of data.targets.slice(0, 4)) {
    const d = lockTargetDeltas(t);
    lines.push(
      action(t.action) +
        " · 原频率 " +
        pct(t.reference) +
        "，目标 " +
        pct(t.target) +
        "，原权重下实现 " +
        pct(t.onReference) +
        "，新到达下 " +
        pct(t.achieved) +
        (t.achieved === null
          ? ""
          : "（相对原频率 " +
            delta(d.actualDeltaPp!) +
            " pp）"),
    );
    if (d.targetErrorPp !== null)
      lines.push("原权重下与目标差：" + delta(d.targetErrorPp) + " pp");
    if (t.onReference !== null && t.achieved !== null)
      lines.push(
        "先换策略（固定原权重）" +
          delta(d.strategyDeltaPp!) +
          " pp，再换到达权重（固定新策略）" +
          delta(d.reweightingDeltaPp!) +
          " pp",
      );
  }
  lines.push(
    "半 NashConv 占底池 · 受限 " +
      value(data.restricted.halfNashConvPctPot) +
      "%，解除约束后重评同一策略 " +
      value(data.unlocked.halfNashConvPctPot) +
      "%",
  );
  return lines;
}
export function compareMetrics(raw: unknown) {
  const { before, after } = z
    .object({ before: studyNode, after: studyNode })
    .parse(raw);
  const a = before.frequencies,
    b = after.frequencies;
  const lines: string[] = [];
  if (a && b)
    for (const [i, name] of before.actions.entries())
      lines.push(
        action(name) +
          " " +
          pct(a[i]) +
          " → " +
          pct(b[i]) +
          "（" +
          delta((b[i] - a[i]) * 100) +
          " pp）",
      );
  for (const i of [0, 1] as const) {
    const x = before.ev[i],
      y = after.ev[i];
    if (x !== null && y !== null)
      lines.push(
        (i === 0 ? "OOP" : "IP") +
          " 范围 EV " +
          value(x) +
          " → " +
          value(y) +
          " bb（" +
          delta(y - x) +
          " bb）",
      );
  }
  return lines;
}
export async function resultReview(
  jobId: string,
  execute: (name: ResearchOperation, input: unknown) => Promise<ResearchReply>,
) {
  async function query(name: ResearchOperation, input: unknown) {
    const r = await execute(name, input);
    if (!r.ok) throw Error(r.message);
    return r.data;
  }
  const receipt=await query("job.get", { jobId });
  const paired=z.object({jobId:z.literal(jobId),status:z.literal("succeeded"),result:pairedBrief}).safeParse(receipt);
  if(paired.success&&paired.data.result.jobId===jobId)return pairedExplanation(paired.data.result);
  const job = resolved.safeParse(receipt);
  if (!job.success) throw Error("作业尚未发布，不能展示。");
  const { studyId } = job.data.result;
  const at = { studyId, path: [] };
  const raw = await query("node.inspect", at);
  const node = studyNode.parse(raw);
  const { source, quality, assessment } = actual.parse(raw);
  const assumptions = z
    .object({ assumptions: domainAssumptions.optional() })
    .parse(raw).assumptions;
  const metrics = z.object({metricFacts:nodeMetricFacts.optional()}).parse(raw).metricFacts;
  const lines = [
    node.board.join(" ") +
      " · 底池 " +
      node.potBb +
      " bb · " +
      (node.actor === 0 ? "OOP" : "IP") +
      " 行动",
  ];
  const { referenceStudyId, referenceRoot } = source;
  const derived = !!(referenceStudyId && referenceRoot);
  if (derived) {
    const diff = await query("node.compare", {
      studyId: referenceStudyId,
      path: referenceRoot,
      otherStudyId: studyId,
      otherPath: [],
      requireRelation: "direct-derivation",
    });
    lines.push("原档 → 派生档", ...compareMetrics(diff));
  } else {
    const frequencies = node.frequencies;
    if (frequencies)
      lines.push(
        node.actions
          .map((n, i) => action(n) + " " + pct(frequencies[i]))
          .join(" · "),
      );
    lines.push(
      "范围 EV · OOP " +
        value(node.ev[0]) +
        " bb，IP " +
        value(node.ev[1]) +
        " bb",
    );
  }
  if (quality) lines.push(...lockMetrics(quality));
  if (assessment)
    lines.push(
      "半 NashConv " +
        value(assessment.halfCbb) +
        " cbb，目标 " +
        value(assessment.targetCbb) +
        " cbb · " +
        (assessment.targetMet === true
          ? "达到目标"
          : assessment.targetMet === false
            ? "未达目标"
            : "达标情况未知"),
    );
  const shown = z
    .object({ referenceComparison: z.boolean(), status: z.literal("shown") })
    .parse(await query("view.show", { ...at, panel: "strategy" }));
  if (derived && !shown.referenceComparison)
    lines.push("对照数据已读取，页面未附对照栏。");
  return {
    jobId,
    studyId,
    source: reference.parse(source),
    assumptions: assumptions ?? null,
    metricFacts: metrics,
    referenceComparison: shown.referenceComparison,
    verified: lines.join("\n"),
  };
}
