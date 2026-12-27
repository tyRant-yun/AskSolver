import { actionLabel as practiceLabel } from "../play/practice-evidence.ts";
import { actionLabel } from "./action-label.ts";
import type { SourcePreview } from "./coach-source.ts";

const fmt = (x: number) => Number(x.toPrecision(9));
type Review = Extract<SourcePreview["packet"], { kind: "practice" }>["review"];
// Optional fields are supplied only by versions of the shared Practice
// validator which accept them. No grade or action is recomputed here.
export type ReviewInfo = Review & {
  offline?: {
    kind: "finished-hand/1";
    players: number;
    oop: number;
    ip: number;
    sbCbb: number;
    earlier: (Omit<Review["actual"], "actor"> & { actor: number })[];
  };
  nodeReach?: number;
  valueIssue?: string;
  experiment?: {
    version: string;
    actor: 0 | 1;
    scenario?: number;
    scale?: number;
  };
  deviation?: { kind: string; beforeBb?: number[]; afterBb?: number[] };
};
function assessmentText(r: ReviewInfo, en: boolean) {
  const t = (a: string, b: string) => (en ? b : a);
  const quality = r.quality;
  const facts: string[] = [];
  if (r.offline)
    facts.push(
      t(
        "离桌牌谱，未绑定策略档。只复盘当时的信息。",
        "Imported hand without a linked policy. Discuss only what was known at this decision.",
      ),
    );
  if (r.coverage === "exact")
    facts.push(t("同档同树匹配", "Exact study and tree match"));
  if (r.nodeReach != null || r.reach !== null || r.share !== null)
    facts.push(
      [
        r.nodeReach == null
          ? null
          : t("节点到达 ", "Node reach ") + percent(r.nodeReach),
        r.reach === null
          ? null
          : t("到达权重 ", "Reach weight ") + fmt(r.reach),
        r.share === null
          ? null
          : t("组合占比 ", "Combo share ") + percent(r.share),
      ]
        .filter(Boolean)
        .join(" · "),
    );
  if (quality.state !== "unknown") {
    facts.push(
      (quality.basis === "training"
        ? t("训练误差 ", "Training error ")
        : t("物理校验误差 ", "Physical error ")) +
        fmt(quality.actualPct) +
        "%" +
        t(" / 目标 ", " / target ") +
        fmt(quality.targetPct) +
        "% · " +
        (quality.state === "met" ? t("已达标", "Met") : t("未达标", "Unmet")),
    );
  }
  if (!r.experiment)
    facts.push(
      r.gapBb === null
        ? t("缺少可比 EV", "No comparable EV")
        : t("单步 EV 差 ", "Step EV gap ") + fmt(r.gapBb) + " bb",
    );
  if (r.terminalProof) {
    const x = r.terminalProof;
    facts.push(
      t("河牌全下，扣除阻断后原范围有 ", "River all-in. After blockers, ") +
        x.compatible +
        t(" 个相容组合，", " compatible combos in the original range. ") +
        (x.outcome === "lose"
          ? t("全部击败这手牌。", "All beat this hand.")
          : t("本手牌全部胜出。", "This hand beats all of them.")),
    );
  }
  const issues: Record<string, string> = {
    deferred: t("估值尚未就绪。", "Values pending."),
    "resource-limit": t(
      "估值受资源限制。",
      "Value computation hit a resource limit.",
    ),
    timeout: t("估值超时。", "Value computation timed out."),
    busy: t("估值服务繁忙。", "Value service busy."),
    cancelled: t("估值已取消。", "Value computation cancelled."),
    unavailable: t("估值暂不可用。", "Values unavailable."),
    verification: t("估值未通过校验。", "Value verification failed."),
  };
  if (r.valueIssue && issues[r.valueIssue]) facts.push(issues[r.valueIssue]);
  const reason: Record<Review["reason"] | "experiment", string> = {
    experiment: t(
      "偏差对练只比较假设，不计成绩。",
      "Opponent comparisons are hypothetical and ungraded.",
    ),
    "off-tree": t(
      "实际行动离树，不套用相近尺度。",
      "Off-tree action. No nearby size is substituted.",
    ),
    unreachable: t(
      "原策略无法正权重到达这一步或这手牌。",
      "Zero reach for this line or combo.",
    ),
    unavailable: t(
      "无法读取原档，请恢复原档后复核。",
      "Study unavailable. Restore it before checking again.",
    ),
    mismatch: t("原档、价格或行动不一致。", "Study, price or action mismatch."),
    approximate: t("未绑定可核实的同档策略。", "No matching verified policy."),
    "no-values": t("缺少本步行动 EV。", "Action EVs are missing."),
    "quality-unknown": t(
      "原档缺少收敛证明，差值只作参考。",
      "Convergence unknown. The gap is for reference only.",
    ),
    unconverged: t(
      "原解未达目标，差值只作参考。",
      "Convergence target missed. The gap is for reference only.",
    ),
    "target-too-loose": t(
      "原档误差超过评分上限。",
      "Study error exceeds the grading limit.",
    ),
    "low-reach": t(
      "节点或手牌到达、占比不足。",
      "Line or hand is too rare to grade.",
    ),
    guided: t("提示下重练不计成绩。", "Guided replays are ungraded."),
    residual: t(
      "混合权重与 EV 尚不一致。",
      "Mixed frequencies and EVs disagree.",
    ),
    resolved: t("已核实。", "Verified."),
  };
  const verdict: Record<Review["verdict"], string> = {
    best: t("所选动作达到最高 EV。", "Chosen action has the highest EV."),
    close: t("近等值，不判错。", "Close EVs. No mistake assigned."),
    "in-mix": t(
      "动作在混合策略内，不判错。",
      "Action is in the mix. No mistake assigned.",
    ),
    unrated: t("未评分。", "Ungraded. ") + (r.offline ? "" : reason[r.reason]),
    loss:
      r.lossBb === null
        ? t("缺少可计差额。", "Loss unavailable.")
        : t("本步明确损失 ", "Confirmed loss here ") +
          fmt(r.lossBb) +
          t(" bb，不能跨步相加。", " bb. Do not add losses across decisions."),
  };
  facts.push(verdict[r.verdict]);
  return facts;
}
const percent = (x: number) =>
  x < 1 && fmt(x * 100) === 100 ? ">99.999999%" : fmt(x * 100) + "%";
export function priorDecisions(r: ReviewInfo, en: boolean) {
  const earlier = r.offline?.earlier ?? [];
  const streets = en
    ? ["Preflop", "Flop", "Turn", "River"]
    : ["翻前", "翻牌", "转牌", "河牌"];
  return [...earlier, ...r.prefix].map((a, i) => {
    const seat =
      i < earlier.length
        ? (en ? "Seat " : "座位 ") + (a.actor + 1)
        : a.actor
          ? "IP"
          : "OOP";
    const verb = translateAction(practiceLabel(a), en);
    return [
      i + 1,
      streets[a.street],
      seat,
      verb,
      a.kind === "call" ? a.addedCbb / 100 + " bb" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  });
}
function translateAction(name: string, en: boolean) {
  const [kind, value] = name.split(":");
  const verb = kind.charAt(0).toUpperCase() + kind.slice(1).replace("-to", "");
  return actionLabel(
    value ? verb + "(" + value + ")" : verb,
    undefined,
    en ? "en" : "zh-CN",
  );
}
// The play module verifies a completed decision, seat, action order, and EV
// provenance. Only expose a hero comparison. This view never reads the job or
// offers the other player's frequency vector to a teaching request.
export function teachingComparison(r: ReviewInfo) {
  const x = r.experiment;
  if (!x) return;
  const d = r.deviation;
  const scenario =
    x.version === "asksolver.experiment-plan/1" &&
    x.scenario !== undefined &&
    x.scale !== undefined
      ? { scenario: x.scenario + 1, scale: x.scale }
      : undefined;
  const reached =
    d?.kind === "response" &&
    d.beforeBb?.length === r.actions.length &&
    d.afterBb?.length === r.actions.length &&
    r.seat === r.hero &&
    x.actor !== r.hero;
  return {
    experiment: { version: x.version, actor: x.actor, ...scenario },
    deviation: reached
      ? {
          kind: "response" as const,
          beforeBb: d!.beforeBb!,
          afterBb: d!.afterBb!,
          basis: "opening-pot-split-best-response-bb",
        }
      : {
          kind:
            d?.kind === "unreachable"
              ? ("unreachable" as const)
              : d?.kind === "deferred"
                ? ("deferred" as const)
                : ("unavailable" as const),
        },
  };
}
function practiceActions(
  r: ReviewInfo,
  en: boolean,
  label: (name: string) => string,
) {
  const info = teachingComparison(r);
  if (!info)
    return r.actions.map(
      (a) =>
        label(a.label) +
        " · " +
        percent(a.frequency) +
        " · EV " +
        (a.evBb === null
          ? en
            ? "unavailable"
            : "不可用"
          : fmt(a.evBb) + " bb"),
    );
  const { experiment: x, deviation: d } = info;
  const title =
    x.scenario !== undefined && x.scale !== undefined
      ? (en ? "Scenario " : "情景 ") +
        x.scenario +
        (en ? " · Strength " : " · 强度 ") +
        percent(x.scale)
      : en
        ? "Opponent experiment"
        : "偏差实验";
  const basis =
    d.kind === "response"
      ? en
        ? "Net EV vs original → changed opponent, best-response continuations. Based on an even split of the opening pot."
        : "原对手 → 偏差对手的净 EV，行动后继续最佳回应，以开局底池均摊为基准。"
      : d.kind === "unreachable"
        ? en
          ? "At least one response did not reach this hand."
          : "至少一侧最佳回应未到达这手牌，无法比较。"
        : d.kind === "deferred"
          ? en
            ? "Comparison pending."
            : "对照尚未读取。"
          : en
            ? "No verified comparison for this decision."
            : "这一步没有可验证的对照。";
  return [
    title + " · " + basis,
    ...r.actions.map(
      (a, i) =>
        label(a.label) +
        (en ? " · Study " : " · 原档 ") +
        percent(a.frequency) +
        (d.kind === "response"
          ? " · " + fmt(d.beforeBb[i]) + " → " + fmt(d.afterBb[i]) + " bb"
          : ""),
    ),
  ];
}
export function sourceSummary(p: SourcePreview["packet"], en: boolean) {
  const t = (zh: string, eng: string) => (en ? eng : zh);
  if (p.kind === "range") {
    const side = (name: "oop" | "ip") => {
      const s = p[name];
      return [
        name.toUpperCase() + " " + p.seats[name],
        t("组合 ", "Combos ") + s.inputCount + " → " + s.effectiveCount,
        t("加权 ", "Weighted ") +
          fmt(s.inputWeight) +
          " → " +
          fmt(s.effectiveWeight),
      ].join(" · ");
    };
    return [
      "Range Studio · " + p.table + " · " + p.line + " · " + p.board.join(" "),
      t("底池 ", "Pot ") +
        p.potCbb / 100 +
        t(" bb · 有效后手 ", " bb · Effective stack ") +
        p.stackCbb / 100 +
        t(" bb · 无前注及抽水", " bb · No ante or rake"),
      side("oop"),
      side("ip"),
      t("兼容组合对 ", "Compatible pairs ") +
        p.compatiblePairs +
        t(" · 联合权重 ", " · Joint weight ") +
        fmt(p.jointMass),
      t(
        "已排除公共牌和双方手牌冲突。输入范围尚未求解，不能据此判断行动 EV。",
        "Excludes board and hand conflicts. These input ranges have no solved action EV.",
      ),
    ].join("\n");
  }
  const r = p.review,
    l = r.actual;
  const label = (name: string) => translateAction(name, en);
  return [
    ("offline" in r
      ? t("离桌牌谱 · 第 ", "Imported hand · Decision ")
      : t("完局练习 · 第 ", "Completed hand · Decision ")) +
      (r.decision + 1) +
      t(" 个决定 · ", " · ") +
      (r.hero ? "IP" : "OOP") +
      " " +
      r.combo +
      " · " +
      r.board.join(" "),
    t("可争夺底池 ", "Contestable pot ") +
      l.contestablePotCbb / 100 +
      t(" bb · 待跟 ", " bb · To call ") +
      l.callCbb / 100 +
      t(" bb · 实际 ", " bb · Played ") +
      label(practiceLabel(l)) +
      t(" · 本次投入 ", " · Added ") +
      l.addedCbb / 100 +
      " bb",
    ...(l.uncallableCbb
      ? [t("不可跟注 ", "Uncallable ") + l.uncallableCbb / 100 + " bb"]
      : []),
    ...practiceActions(r, en, label),
    ...assessmentText(r, en),
    ...(r.study
      ? [
          t("研究 ", "Study ") +
            r.study.studyId.slice(0, 12) +
            (r.path ? t(" · 路径 ", " · Path ") + JSON.stringify(r.path) : ""),
        ]
      : []),
  ].join("\n");
}
