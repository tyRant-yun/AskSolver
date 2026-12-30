import { closeReportEv } from "../../../contracts/research-contributions.ts";
import { decimal, percent } from "../../../contracts/research-lesson.ts";
import { handClass, physicalCard } from "../../../contracts/research-harness.ts";
import { studyCombo } from "../../../contracts/solver/offline-study.ts";
import { comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import type { Analysis, Fact, WorkflowPlan } from "./protocol.ts";

// These describe the scope of a reading. They must not become action menu
// entries or a comparison with a different denominator in the lesson model.
const target = (s: string) =>
  s === "range"
    ? "本席整个范围"
    : handClass.safeParse(s).success || studyCombo.safeParse(s).success
      ? s
      : undefined;
const rate = (f?: Fact) =>
  f?.unit === "pct" && typeof f.value === "number" && f.value >= 0 && f.value <= 100
    ? percent(f.value / 100)
    : undefined;
function move(label: string) {
  if (label === "check") return "过牌";
  if (label === "fold") return "弃牌";
  if (label === "call") return "跟注";
  const m = /^(bet|raise)-to:(\d{1,10})$/.exec(label);
  if (m) return (m[1] === "raise" ? "加注到 " : "下注 ") + decimal(Number(m[2]) / 100) + " bb";
}
function lineDetails(facts: Fact[], notes: string[], combo?: string) {
  const line = facts.filter((f) => f.source.op === "range.lineage");
  const sequence: string[] = [];
  for (const f of line) {
    if (f.metric !== "lineStep" || typeof f.value !== "string") continue;
    const index = /^steps\[(\d+)\]\.incoming$/.exec(f.source.path)?.[1];
    if (!index || !f.subject.endsWith("@" + index) || !target(f.subject.split("@")[0])) continue;
    const actor = /^(OOP|IP) (\S+)$/.exec(f.value);
    const action = actor && move(actor[2]);
    if (!actor || !action) {
      if (physicalCard.safeParse(f.value).success) sequence.push("发出 " + f.value);
      continue;
    }
    const incoming = rate(
      line.find(
        (x) =>
          x.metric === "incomingFrequencyPct" &&
          x.subject === f.subject &&
          x.source.ref === f.source.ref &&
          x.source.path === f.source.path + ".selectedJointWeightedFrequency" &&
          x.action === actor[2] &&
          x.denominator === "prior-target-compatible-joint-mass",
      ),
    );
    sequence.push(actor[1] + " " + action + (incoming ? "（该组当时占 " + incoming + "）" : ""));
  }
  if (sequence.length) notes.push("最近的行动线为 " + sequence.join(" → ") + "。");
  const conditional = line.find(
    (f) =>
      f.metric === "actionLineReachPct" &&
      f.source.path === "actionLine.probability" &&
      f.denominator?.startsWith("conditioned-on-board; "),
  );
  const root = line
    .filter((f) => f.metric === "absoluteReachPct" && f.denominator === "study-root-including-chance")
    .at(-1);
  const subject =
    conditional &&
    (combo &&
    studyCombo.safeParse(conditional.subject).success &&
    comboKey(combo) === comboKey(conditional.subject)
      ? combo
      : target(conditional.subject));
  if (subject && rate(conditional))
    notes.push("给定当前公共牌，" + subject + " 沿这条行动线到达这里的概率为 " + rate(conditional) + "。");
  if (conditional?.subject !== "range" && rate(root) && Number(root?.value) >= 1)
    notes.push("从研究根节点算，含发牌在内的节点到达概率为 " + rate(root) + "。");
  const responses = facts.filter(
    (f) =>
      f.source.op === "action.response" &&
      f.metric === "responsePct" &&
      /^actualSelectedBet\.actions\[\d+\]\.shareOfExpectedCompatibleMass$/.test(f.source.path) &&
      !!f.action &&
      move(f.action) &&
      rate(f),
  );
  const item = responses[0],
    bet = item && move(/^actual-selected-(\S+)-compatible-mass=/.exec(item.denominator ?? "")?.[1] ?? "");
  if (
    item &&
    bet &&
    target(item.subject) &&
    responses.every(
      (f) =>
        f.source.ref === item.source.ref &&
        f.subject === item.subject &&
        f.denominator === item.denominator,
    )
  ) {
    notes.push(
      "按 " +
        target(item.subject) +
        " 实际" +
        bet +
        "后的相容权重计算，对手的回应为 " +
        responses
          .slice(0, 8)
          .map((f) => move(f.action!) + " " + rate(f))
          .join("、") +
        "。",
    );
  }
}

export function evidenceNotes(data: Analysis, plan: WorkflowPlan, combo?: string): string {
  const notes: string[] = [];
  if (plan.intent === "line.explain") lineDetails(data.facts, notes, combo);
  if (plan.intent === "chance.compare") {
    const list: string[] = [];
    for (const f of data.facts) {
      if (
        f.metric !== "frequencyPct" ||
        f.source.op !== "chance.report" ||
        !physicalCard.safeParse(f.subject).success ||
        !rate(f) ||
        !/^result\.cards\[\d+\]\.frequencies$/.test(f.source.path) ||
        f.denominator !== "physical-deal-probability; observed child acting range"
      )
        continue;
      const action = f.action === "bet" ? "合计下注" : move(f.action ?? "");
      if (action) list.push("发到 " + f.subject + " 后" + action + " " + rate(f));
    }
    if (list.length)
      notes.push("分别看发牌后行动方的范围，" + list.join("，") + "。这些频率以对应的发牌结果为条件。");
  }
  if (plan.intent === "ev.contributions") {
    const parts: string[] = [];
    for (const f of data.facts) {
      const action = move(f.action ?? "");
      if (
        !action ||
        f.metric !== "actionContributionBb" ||
        f.unit !== "bb" ||
        typeof f.value !== "number" ||
        !(f.source.op === "combo.contributions" || f.source.op === "range.report") ||
        !/^(?:result|contributions)\.parts\[\d+\]\.ev(?: \+ (?:result|contributions)\.parts\[\d+\]\.ev)*$/.test(
          f.source.path,
        )
      )
        continue;
      parts.push(action + " 贡献 " + decimal(f.value, 5) + " bb");
    }
    const total = data.facts.find(
      (f) =>
        f.metric === "totalContributionBb" &&
        f.unit === "bb" &&
        /^((result)|(contributions))\.totalEv$/.test(f.source.path) &&
        (f.source.op === "range.report" || f.source.op === "combo.contributions"),
    );
    if (total && typeof total.value === "number" && total.source.ref) {
      const values = new Map<string, number>();
      const paths = new Set<string>();
      let sum = 0;
      for (const f of data.facts) {
        if (
          f.source.ref !== total.source.ref ||
          f.source.op !== total.source.op ||
          f.subject !== total.subject ||
          f.unit !== "bb" ||
          typeof f.value !== "number" ||
          paths.has(f.source.path) ||
          !/^(?:result|contributions)\.parts\[\d+\]\.ev$/.test(f.source.path)
        )
          continue;
        const outcome = /^contribution\.(opponentFold|fold|showdown)Bb$/.exec(f.metric)?.[1];
        if (!outcome) continue;
        paths.add(f.source.path);
        sum += f.value;
        values.set(outcome, (values.get(outcome) ?? 0) + f.value);
      }
      if (values.size && closeReportEv(sum, total.value)) {
        const list = Array.from(
          values,
          ([type, v]) =>
            (type === "opponentFold" ? "对手弃牌" : type === "fold" ? "自己弃牌" : "摊牌") +
            " " +
            decimal(v, 5) +
            " bb",
        );
        notes.push("按结局拆分，" + list.join("，") + "，贡献合计 " + decimal(total.value, 5) + " bb。");
      }
    }
    if (parts.length)
      notes.push(
        "按存档里的实际分支权重，" +
          parts.slice(0, 8).join("，") +
          "。各项已包含分支概率，不能再乘一次频率。",
      );
  }
  for (const f of data.facts) {
    if (
      f.metric !== "archivedLegal" ||
      f.unit !== "count" ||
      !handClass.safeParse(f.subject).success ||
      typeof f.value !== "number" ||
      !Number.isInteger(f.value) ||
      f.value < 0 ||
      !(
        (f.source.op === "range.analyze" &&
          /^groups\[\d+\]\.coverage\.archivedLegal$/.test(f.source.path)) ||
        (f.source.op === "range.equity" && f.source.path === "coverage.targetArchivedRows")
      )
    )
      continue;
    const total = Number(/^legal=(\d+)$/.exec(f.denominator ?? "")?.[1]);
    if (total > f.value && total <= 16)
      notes.push(
        f.subject +
          " 有 " +
          total +
          " 个合法组合，本档只收录 " +
          f.value +
          " 个。统计只覆盖收录的组合，缺失组合不能按零处理。",
      );
  }
  return [...new Set(notes)].slice(0, 8).join("");
}

const missing: Record<string, string> = {
  RANGE_EVIDENCE_INCOMPLETE: "这份分组回执只覆盖存档中可核验的部分，未覆盖的组合不能按零处理。",
  NO_EXPLICIT_VALUE_PERMISSION: "这次提问没有明确授权读取所需数值。请指定想核对的指标和手牌或范围。",
  REACHED_EQUITY_UNSUPPORTED: "当前档不支持按到达权重计算权益分布，不能从平均值推算分位点。",
  REACHED_EQUITY_NOT_AUTHORIZED: "本轮限制不允许按需计算权益。没有用其他指标代替。",
  PERCENTILES_NOT_REPORTED: "本档没有返回权益分位点，分箱占比不能充当分位点。",
  CHANCE_NODE_REQUIRED: "请先切换到要比较的发牌节点，再指定公共牌。",
  REPORT_IS_RANGE_CONDITIONED: "这里的发牌报告以范围为条件。要查看该报告，请先取消单手限定。",
  TURN_OR_RIVER_REQUIRED: "当前只支持在转牌或河牌节点核对这项构成。",
  AMBIGUOUS_ACTION_SIZE: "可选金额不止一档，请指明要比较的下注或加注金额。",
  ACTION_NOT_IN_MENU: "所选行动不在当前菜单中，请核对位置和金额。",
  ONE_LINE_TARGET_REQUIRED: "行动线一次只能追溯一个组合、牌类或范围，请先指定一个对象。",
  ONE_RANGE_AND_HIGHLIGHT_ONLY: "一张权益曲线只对应一个范围，最多可突出一手牌或一类牌。",
  NOT_ACTING_SEAT: "请先切换到当前行动方，再看它的策略。",
  NEED_ACTING_COMBO_OR_CLASS: "要核对下注后的实际回应，请先选定行动方的一手牌或牌类。",
  NO_ACTUAL_BET_SUPPORT: "该组在这档下注上没有可用的实际权重，不能据此推断对手回应。",
  RESPONSE_COVERAGE_INCOMPLETE: "回应分支覆盖不全，未覆盖的部分没有补成零。",
  NO_VERIFIED_VALUE_CACHE: "这里没有与当前手牌和位置匹配的已核验缓存。本轮只用已有值，没有启动计算。",
  DEAL_PROBABILITIES_ONLY: "这个报告只提供发牌概率，缺少各张牌后续的完整行动分布。",
  CONDITIONAL_ACTION_UNAVAILABLE: "部分发牌后的行动分布不可用，不能用发牌概率代替。",
  REPORT_UNAVAILABLE: "当前存档未能提供这一项的可核验读数。",
  VALUE_REPORT_NOT_AUTHORIZED: "本轮没有获准读取这份数值报告。",
  NO_VERIFIED_GROUP_CACHE: "本轮只用已有值，当前没有核验过的分组读数。",
  NO_DISPLAYED_ACTION_VALUES: "当前手牌没有匹配的已显示行动 EV。这里的常规计算会同时读取权益，本轮未启动。",
  COMBINED_READ_FORBIDDEN: "本轮限制不允许联合读取这些指标。",
  SELECTION_MISMATCH: "所问对象与当前选牌不一致，请核对组合与席位。",
  BOARD_BLOCKED: "这手牌与公共牌冲突，不能按可以到达的组合计算。",
  NO_ARCHIVED_MASS: "本档没有可核验的该组相容权重，无法计算条件读数。",
  ZERO_COMBO_REACH: "这手牌的相容到达权重为零，无法给出条件读数。",
  ZERO_REACH: "该组在这里的相容到达权重为零，无法给出条件读数。",
  POLICY_VALUE_WAIT_EXPIRED: "本轮等待估值已到时，未把尚未返回的值当作结果。",
  INFORMATION_RESTRICTED: "当前读取权限或数值限制不允许取得这一项。",
  DIFFERENT_STREET: "请先切到要比较的街，再按该处的行动菜单提问。",
  LEDGER_UNAVAILABLE: "当前无法核对实际行动和金额，未按猜测还原。",
  EVIDENCE_MISMATCH: "读取的来源与当前位置不一致，未采用这项数据。",
};

export function missingNote(data: Analysis) {
  return [
    ...new Set(
      data.gaps.map((g) => (Object.hasOwn(missing, g.reason) ? missing[g.reason] : "")).filter(Boolean),
    ),
  ]
    .slice(0, 2)
    .join("");
}
