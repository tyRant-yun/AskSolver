import { z } from "zod";
import { solvedHero } from "./solve-hero.ts";
import type { Spot } from "../../contracts/research-solve.ts";
import type { ResearchGrant } from "../../contracts/research-grant.ts";
import {sensitivityEvidence} from "../../contracts/research-sensitivity.ts";
import {sensitivityExplanation} from "./agent-sensitivity.ts";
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
  jobId: z.uuid(),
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
  p==null?"未知":p>0&&p<1&&(p<0.000005||p>0.999995)
    ?(Number((p*100).toPrecision(10))===100?">99.999999%":Number((p*100).toPrecision(10))+"%"):(p*100).toFixed(3)+"%";
const value = (v: number | null) => v===null?"未知":v!==0&&Math.abs(v)<0.001?String(Number(v.toPrecision(6))):v.toFixed(3);
const delta = (v: number) =>
  (v > 0 ? "+" : "") + value(v);
function action(name: string, potBb?: number) {
  const [verb, amount] = name.split(":");
  if (verb === "check") return "过牌";
  if (verb === "call") return "跟注";
  if (verb === "fold") return "弃牌";
  // An opening bet uses the pot before betting. Raise-to totals include
  // prior commitments and cannot be divided by the current pot.
  if (verb === "bet-to" && potBb && potBb > 0 && Number(amount) > 0) {
    const percentage = Number(amount) / potBb; // cbb / bb
    const percent = Number(percentage.toFixed(2)) || Number(percentage.toPrecision(3));
    return "下注 " + percent + "% 底池（至 " + Number(amount) / 100 + " bb）";
  }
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
  nodeEv: z.number().optional(),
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
  const handEv = ev ?? attribution.safeParse(parts).data?.nodeEv;
  const lines = [
    node.board.join(" ") +
      " · " +
      (seat === 0 ? "OOP " : "IP ") +
      combo +
      " · 底池 " +
      Number(node.potBb.toFixed(6)) +
      " bb" +
      (handEv == null ? " · 本条组合回执未提供单手 EV" : " · 单手 EV " + value(handEv) + " bb（按原策略）"),
  ];
  for (const [i, name] of node.actions.entries())
    lines.push(
      action(name, node.potBb) +
        " · 范围 " +
        pct(node.frequencies[i]) +
        " · 单手 " +
        pct(strategy[i]) +
        (actionEv?.[i] == null
          ? ""
          : " · 动作 EV " + value(actionEv[i]) + " bb"),
    );
  const metrics = data.data.comboMetricFacts;
  if (metrics) {
    lines.push("存档策略类型：" + metrics.kind);
    if (metrics.supportedActionEvSpreadBb != null)
      lines.push("支持动作 EV 极差（固定后续策略）" + value(metrics.supportedActionEvSpreadBb) + " bb，不代表全局误差界。");
  }
  if (parts) {
    const { totalEv, parts: rows } = attribution.parse(parts);
    lines.push("按首个动作和终局拆分 · 加权合计 " + value(totalEv) + " bb");
    lines.push("每行是动作与终局的联合概率，摊牌包含输赢和平分，不能当胜率。贡献已乘动作频率。");
    const categories = {
      fold: "本方弃牌",
      opponentFold: "对手弃牌",
      showdown: "摊牌（含输赢）",
    };
    for (const r of rows)
      lines.push(
        action(node.actions[r.action], node.potBb) +
          " → " +
          categories[r.outcome] +
          " " +
          pct(r.probability) +
          " · 贡献 " +
          (r.ev>0?"+":"")+value(r.ev) +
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
// Keep the actual model inputs visible even when unverified prose is withheld.
export function rangeAssumptions(
  r: Extract<Spot["ranges"], { kind: "threeBet" | "threeBetBands" }>,
  grant: ResearchGrant,
  en: boolean,
) {
  const assumptions = en
    ? `Linear assumptions · OOP 3-bets ${r.threeBetMixPct}% of the top ${r.threeBetTopPct}%. IP 4-bets ${r.fourBetMixPct}% of the top ${r.fourBetTopPct}%.`
    : `线性范围假设 · OOP 在前 ${r.threeBetTopPct}% 中以 ${r.threeBetMixPct}% 频率 3bet，IP 在前 ${r.fourBetTopPct}% 中以 ${r.fourBetMixPct}% 频率 4bet。`;
  if (grant.plans || grant.read === "dialogue") return assumptions;
  const library = grant.read === "library";
  return assumptions + "\n" + (en
    ? `For a solve preview, open “${library ? "Library" : "This study"}”, enable “Allow previews” and ask again. Starting a job still requires your confirmation.`
    : `如需预检求解，请在「${library ? "研究库" : "当前研究"}」中勾选「允许提出计算方案」后再提问。启动计算仍需你确认。`);
}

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
function actionLabel(name: string, en: boolean) {
  if (!en) return action(name);
  const [verb, amount] = name.split(":");
  if (!amount) return verb;
  return (
    (verb === "bet-to" ? "bet to " : "raise to ") + Number(amount) / 100 + " bb"
  );
}

export function lockMetrics(data: z.infer<typeof quality>, en = false) {
  const lines: string[] = [];
  const frequency = (n: number | null) =>
    en && n === null ? "unknown" : pct(n);
  for (const t of data.targets.slice(0, 4)) {
    const d = lockTargetDeltas(t);
    lines.push(
      actionLabel(t.action, en) +
        (en ? " · Original " : " · 原频率 ") +
        frequency(t.reference) +
        (en ? ", target " : "，目标 ") +
        frequency(t.target) +
        (en ? ", with original weights " : "，原权重下实现 ") +
        frequency(t.onReference) +
        (en ? ", with new reach " : "，新到达下 ") +
        frequency(t.achieved) +
        (t.achieved === null
          ? ""
          : (en ? " (change " : "（相对原频率 ") +
            delta(d.actualDeltaPp!) +
            (en ? " pp)" : " pp）")),
    );
    if (d.targetErrorPp !== null)
      lines.push(
        (en ? "Gap to target at original weights " : "原权重下与目标差 ") +
          delta(d.targetErrorPp) +
          " pp",
      );
    if (t.onReference !== null && t.achieved !== null)
      lines.push(
        (en
          ? "Strategy change at original weights "
          : "先换策略（固定原权重）") +
          delta(d.strategyDeltaPp!) +
          (en
            ? " pp, then reweight at the new strategy "
            : " pp，再换到达权重（固定新策略）") +
          delta(d.reweightingDeltaPp!) +
          " pp",
      );
  }
  lines.push(
    (en
      ? "Half NashConv as a share of pot · restricted "
      : "半 NashConv 占底池 · 受限 ") +
      value(data.restricted.halfNashConvPctPot) +
      (en
        ? "%, same strategy re-evaluated without the constraint "
        : "%，解除约束后重评同一策略 ") +
      value(data.unlocked.halfNashConvPctPot) +
      "%",
  );
  return lines;
}

type Node = z.infer<typeof studyNode>;
function missingEv(n: Node, en: boolean) {
  if (n.valueStatus === "stored-deferred")
    return en ? "Saved EV has not been read." : "EV 已保存，尚未读取。";
  if (n.valueStatus === "deferred" || n.valueStatus === "equity-ready")
    return en
      ? "This read did not request EV for the fixed strategy."
      : "本次读取未请求固定策略 EV。";
  return en ? "EV unavailable." : "EV 不可用。";
}
export function compareMetrics(raw: unknown, en = false) {
  const { before, after } = z
    .object({ before: studyNode, after: studyNode })
    .parse(raw);
  const a = before.frequencies,
    b = after.frequencies;
  const lines: string[] = [];
  if (a && b)
    for (const [i, name] of before.actions.entries())
      lines.push(
        actionLabel(name, en) +
          " " +
          pct(a[i]) +
          " → " +
          pct(b[i]) +
          (en ? " (" : "（") +
          delta((b[i] - a[i]) * 100) +
          (en ? " pp)" : " pp）"),
      );
  for (const i of [0, 1] as const) {
    const x = before.ev[i],
      y = after.ev[i];
    if (x !== null && y !== null)
      lines.push(
        (i === 0 ? "OOP" : "IP") +
          (en ? " range EV " : " 范围 EV ") +
          value(x) +
          " → " +
          value(y) +
          (en ? " bb (" : " bb（") +
          delta(y - x) +
          (en ? " bb)" : " bb）"),
      );
  }
  if (before.ev.includes(null))
    lines.push((en ? "Original · " : "原档 · ") + missingEv(before, en));
  if (after.ev.includes(null))
    lines.push((en ? "Derived · " : "派生档 · ") + missingEv(after, en));
  return lines;
}
export async function resultReview(
  jobId: string,
  execute: (name: ResearchOperation, input: unknown) => Promise<ResearchReply>,
  en = false,
) {
  async function query(name: ResearchOperation, input: unknown) {
    const r = await execute(name, input);
    if (!r.ok) throw Error(r.message);
    return r.data;
  }
  const receipt = await query("job.get", { jobId });
  const series = z
    .object({
      jobId: z.literal(jobId),
      status: z.literal("succeeded"),
      result: sensitivityEvidence,
    })
    .safeParse(receipt);
  if (series.success && series.data.result.jobId === jobId)
    return sensitivityExplanation(series.data.result, en);
  const paired = z
    .object({
      jobId: z.literal(jobId),
      status: z.literal("succeeded"),
      result: pairedBrief,
    })
    .safeParse(receipt);
  if (paired.success && paired.data.result.jobId === jobId)
    return pairedExplanation(paired.data.result, en);
  const job = resolved.safeParse(receipt);
  if (!job.success || job.data.jobId !== jobId)
    throw Error(en ? "No matching completed result." : "无匹配的已完成结果。");
  const { studyId } = job.data.result;
  const at = { studyId, path: [] };
  const raw = await query("node.inspect", at);
  const node = studyNode.parse(raw);
  const { source, quality, assessment } = actual.parse(raw);
  const assumptions = z
    .object({ assumptions: domainAssumptions.optional() })
    .parse(raw).assumptions;
  const metrics = z
    .object({ metricFacts: nodeMetricFacts.optional() })
    .parse(raw).metricFacts;
  const seat = node.actor === 0 ? "OOP" : "IP";
  const acting =
    node.actor === null
      ? en
        ? "No player to act"
        : "无当前行动方"
      : seat + (en ? " to act" : " 行动");
  const lines = [
    node.board.join(" ") +
      (en ? " · Pot " : " · 底池 ") +
      node.potBb +
      " bb · " +
      acting,
  ];
  const { referenceStudyId, referenceRoot } = source;
  const derived = !!(referenceStudyId && referenceRoot);
  const hero = derived ? undefined : solvedHero(receipt, node.board);
  if (derived) {
    const diff = await query("node.compare", {
      studyId: referenceStudyId,
      path: referenceRoot,
      otherStudyId: studyId,
      otherPath: [],
      requireRelation: "direct-derivation",
      ...(node.valueStatus ? {includeValues: false} : {}),
    });
    lines.push(
      en ? "Original → derived" : "原档 → 派生档",
      ...compareMetrics(diff, en),
    );
  } else {
    if (hero) lines.push(en ? "Acting range" : "行动方范围");
    const frequencies = node.frequencies;
    if (frequencies)
      lines.push(
        node.actions
          .map((n, i) => actionLabel(n, en) + " " + pct(frequencies[i]))
          .join(" · "),
      );
    if (node.absoluteReach === 0)
      lines.push(
        en
          ? "Unreached. Conditional frequencies unavailable."
          : "未到达，条件频率不可用。",
      );
    const evs = node.ev.flatMap((ev, i) =>
      ev === null ? [] : [(i === 0 ? "OOP " : "IP ") + value(ev) + " bb"],
    );
    if (evs.length)
      lines.push((en ? "Range EV · " : "范围 EV · ") + evs.join(" · "));
    if (evs.length < 2) lines.push(missingEv(node, en));
  }
  if (hero) {
    const position = hero.seat === 0 ? "OOP" : "IP";
    lines.push((en ? "Planned hand · " : "求解计划指定手牌 · ") + position + " " + hero.combo);
    if (node.actor === hero.seat) {
      const hand = decision.parse(await query("combo.inspect", { ...at, ...hero, includeValues: false }));
      if (hand.jointMass > 0 && hand.strategy && hand.strategy.length === node.actions.length) {
        const strategy = hand.strategy;
        lines.push(node.actions.map((n, i) => actionLabel(n, en) + " " + pct(strategy[i])).join(" · "));
      } else lines.push(en ? "Hand strategy unavailable." : "单手策略不可用。");
    } else lines.push(en ? "This seat is not acting at the root." : "该席位在根节点不行动。");
  }
  if (quality) lines.push(...lockMetrics(quality, en));
  if (assessment) {
    const cbb = (v: number | null) =>
      v === null ? (en ? "unknown" : "未知") : value(v) + " cbb";
    const status =
      assessment.targetMet === true
        ? en
          ? "Target met"
          : "达到目标"
        : assessment.targetMet === false
          ? en
            ? "Target missed"
            : "未达目标"
          : en
            ? "Target status unknown"
            : "达标情况未知";
    const precision = metrics?.quality;
    const basis =
      precision?.scoreBasis === "training"
        ? en
          ? "Training estimate"
          : "训练估计"
        : precision?.archiveAudited && precision.scoreBasis === "physical"
          ? en
            ? "Audited archive"
            : "已核验存档"
          : en
            ? "Archive quality unverified"
            : "存档质量未核验";
    lines.push(
      basis +
        (en ? " · Half NashConv " : " · 半 NashConv ") +
        cbb(assessment.halfCbb) +
        (en ? ", target " : "，目标 ") +
        cbb(assessment.targetCbb) +
        " · " +
        status,
    );
  } else {
    lines.push(en ? "Convergence unverified." : "收敛情况未核验。");
  }
  const shown = z
    .object({ referenceComparison: z.boolean(), status: z.literal("shown") })
    .parse(await query("view.show", { ...at, panel: "strategy", ...hero }));
  if (derived && !shown.referenceComparison)
    lines.push(
      en
        ? "Comparison retrieved. No comparison panel was displayed."
        : "对照数据已读取，页面未附对照栏。",
    );
  return {
    jobId,
    studyId,
    source: reference.parse(source),
    assumptions: assumptions ?? null,
    metricFacts: metrics,
    referenceComparison: shown.referenceComparison,
    valueStatus: node.valueStatus,
    verified: lines.join("\n"),
  };
}
