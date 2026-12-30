import { heldPct } from "../../deal-claims.ts";
import {
  effectiveZeroMassCap,
  effectiveZeroShare,
} from "../../../../src/modules/analysis/effective-reach.ts";
import { decimal, readingCombo } from "../../../../contracts/research-lesson.ts";
import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import type { Position } from "../../small-model-position.ts";
import type { Fact, Analysis } from "../protocol.ts";
import { missingNote } from "../observations.ts";
import { geometry } from "../lesson-evidence.ts";
import { physical } from "./targets.ts";
import { currentMade, removalComparison } from "./response.ts";
import type { Anchor } from "./context.ts";
import type { Batch } from "./plan.ts";
import { WorkflowError } from "../model.ts";

const pct = (n: number) => decimal(n) + "%";
const sameReading = (x: number, y: number) => Math.abs(x - y) <= Math.max(0.00001, 1e-5 * Math.abs(y));
// Facts from several tools are allowed only when they agree at the same
// grain. Never pool different denominators, sub-line steps, or action sheets.
export function reconciled(data: Analysis) {
  const seen = new Map<string, number>();
  const facts: Fact[] = [];
  const byReceipt = new Map(
    data.facts
      .filter(
        (f) => f.source.op === "action.response" && f.metric === "responseBet" && f.action && f.source.ref,
      )
      .map((f) => [f.source.ref!, f.action!]),
  );
  for (const f of data.facts) {
    // Several holding-specific requests can contain the very same public
    // child. Its range is independent of the inspected holding. Require
    // agreement before retaining one copy per bet and child action.
    if (
      f.source.op === "action.response" &&
      (f.metric === "childResponsePct" || f.metric === "responseJointMass") &&
      f.source.ref &&
      byReceipt.has(f.source.ref)
    ) {
      const key = JSON.stringify(["child", byReceipt.get(f.source.ref), f.metric, f.action, f.unit]);
      if (typeof f.value !== "number" || f.subject !== "range") throw new WorkflowError("read");
      const prev = seen.get(key);
      if (prev != null) {
        if (!sameReading(prev, f.value)) throw new WorkflowError("stale");
        continue;
      }
      seen.set(key, f.value);
    }
    if (
      typeof f.value !== "number" ||
      !["evBb", "eqPct", "frequencyPct", "actionEvBb", "actionSizePct", "actionToBb", "sharePct"].includes(
        f.metric,
      ) ||
      f.source.op === "chance.report" ||
      f.source.op === "action.response" ||
      f.source.op === "range.lineage"
    ) {
      facts.push(f);
      continue;
    }
    const key = JSON.stringify([
      f.metric,
      physical(f.subject) ? comboKey(f.subject) : f.subject,
      f.action,
      f.unit,
    ]);
    const other = seen.get(key);
    if (other != null) {
      if (!sameReading(other, f.value)) throw new WorkflowError("stale");
      continue;
    }
    seen.set(key, f.value);
    facts.push(f);
  }
  return { ...data, facts };
}
const chips = (n: number) => decimal(n) + " bb";
const seat = (n: number) => (n === 0 ? "OOP" : "IP");
const who = (s: string) => (s === "range" ? "全范围" : readingCombo(s));
const value = (f?: Fact) => (typeof f?.value === "number" ? f.value : undefined);
const first = (a: Fact[], metric: string, action?: string) =>
  value(a.find((x) => x.metric === metric && (!action || x.action === action)));
function subjectFacts(facts: Fact[], name: string) {
  return facts.filter(
    (f) =>
      f.subject === name || (physical(name) && physical(f.subject) && comboKey(name) === comboKey(f.subject)),
  );
}

// Only compare masses belonging to the same physical hand and group
// receipt. A share alone cannot identify which part of a ratio changed.
function weightBasis(facts: Fact[]) {
  const part = facts.find(
    (f) =>
      f.metric === "sharePct" &&
      (f.source.op === "range.analyze" ||
        (f.source.op === "view.current" && f.source.path === "facts.selectedShare")) &&
      f.source.ref,
  );
  if (!part || typeof part.value !== "number") return;
  const value = facts.find(
    (f) =>
      f.metric === "jointMass" &&
      f.unit === "weight" &&
      f.source.op === part.source.op &&
      f.source.ref === part.source.ref &&
      f.subject === part.subject,
  )?.value;
  const prefix = "observed-range-joint-mass=";
  if (typeof value !== "number" || !part.denominator?.startsWith(prefix)) return;
  const total = Number(part.denominator.slice(prefix.length));
  if (
    !(
      total > 0 &&
      Number.isFinite(total) &&
      value > 0 &&
      value <= total &&
      Math.abs((100 * value) / total - part.value) < 1e-7
    )
  )
    return;
  return { value, total };
}

function move(a: string, facts: Fact[]) {
  const basic: Record<string, string> = {
    check: "过牌",
    call: "跟注",
    fold: "弃牌",
    bet: "下注",
    raise: "加注",
  };
  if (Object.hasOwn(basic, a)) return basic[a];
  const to = first(facts, "actionToBb", a),
    size = first(facts, "actionSizePct", a);
  const jam = facts.some(
    (f) => f.subject === "node" && f.metric === "actionAllIn" && f.action === a && f.value === true,
  );
  const label = jam ? "全下" : a.startsWith("raise") ? "加注" : "下注";
  return (
    label +
    (size != null ? " " + pct(size) + (a.startsWith("raise") ? "（跟注后底池）" : " 底池") : "") +
    (to != null
      ? "（到 " + chips(to) + "）"
      : a.includes("-to:")
        ? "到 " + chips(Number(a.split(":")[1]) / 100)
        : "")
  );
}

export type Observation = { id: string; text: string; required: boolean; kind: string };
export function observations(data: Analysis, p: Position, batch: Batch, old?: Anchor) {
  const rows: Observation[] = [];
  const include = (kind: string, text: string, required = true) => {
    if (text && !rows.some((r) => r.text === text))
      rows.push({ id: "r" + (rows.length + 1), text, required, kind });
  };
  const { facts } = data;
  const selected = p.focus?.combo && comboKey(p.focus.combo);
  const match = (n: string) => batch.passes.some((s) => s.plan.intent === n);
  const board = p.id.board;
  const contributions = match("ev.contributions");
  const actors = seat(p.id.seat);
  const wants = (metric: string, name?: string) =>
    batch.passes.some((s) => (!name || s.plan.subjects?.includes(name)) && s.plan.metrics?.includes(metric));
  if (match("counterfactual.preview"))
    include("counterfactual", "本轮只核对了原策略，未计算改变打法后的收益。");
  if (batch.passes.length && batch.passes.every((p) => p.plan.intent === "counterfactual.preview"))
    return rows;
  if (batch.previous && !old) include("previous-gap", "没有可匹配的上轮读数，以下只用当前位置。");
  const primary = [
    ...new Set(
      facts
        .filter(
          (f) =>
            ["evBb", "frequencyPct", "eqPct", "sharePct", "actionEvBb"].includes(f.metric) &&
            f.source.op !== "chance.report" &&
            !f.subject.includes("@") &&
            f.source.op !== "action.response",
        )
        .map((f) => f.subject),
    ),
  ];
  const compared: { name: string; ev: number }[] = [];
  // When two physical hands have a binary menu, let the host say both
  // directions and sizes once, directly from the unrounded strategy rows.
  const pair = primary.filter(physical);
  let paired = false;
  if (
    pair.length === 2 &&
    p.id.actions.length === 2 &&
    (match("strategy.compare") || match("values.compare"))
  ) {
    const original = pair.find((h) => comboKey(h) === selected);
    // Two named alternatives can both differ from the current selection.
    // Use their read order and never describe an alternative as the original.
    const same = original ?? pair[0];
    const other = pair.find((h) => comboKey(h) !== comboKey(same));
    const choices = [...p.id.actions].sort(
      (a, b) => Number(/^(?:check|fold)$/.test(a)) - Number(/^(?:check|fold)$/.test(b)),
    );
    if (other) {
      const a = subjectFacts(facts, same),
        b = subjectFacts(facts, other);
      const changes = choices.flatMap((act) => {
        const old = first(a, "frequencyPct", act),
          next = first(b, "frequencyPct", act);
        if (old == null || next == null) return [];
        const difference = next - old;
        return [
          move(act, facts) +
            "从 " +
            pct(old) +
            " 到 " +
            pct(next) +
            (Math.abs(difference) < 1e-7
              ? "（不变）"
              : "（" + (difference > 0 ? "多" : "少") + " " + decimal(Math.abs(difference)) + " 个百分点）"),
        ];
      });
      if (changes.length === choices.length) {
        paired = true;
        include(
          "paired-policy",
          (original ? "从原手 " : "从 ") +
            who(same) +
            " 换成 " +
            who(other) +
            "，" +
            changes.join("，") +
            "。",
        );
      }
    }
  }
  if (match("chance.compare") && p.id.kind === "chance") {
    const deals = facts.filter((f) => f.metric === "dealProbabilityPct");
    if (deals.length) {
      include(
        "deal",
        board.join(" ") +
          " 后等待发" +
          (board.length === 3 ? "转牌" : "河牌") +
          "，底池 " +
          chips(p.view.potBb) +
          "。此时没有行动方，双方栏位的空值不代表零胜率。按当前行动线的相容范围，" +
          deals.map((f) => f.subject + " 的发牌概率为 " + pct(Number(f.value))).join("，") +
          "。",
      );
      const count = first(facts, "legalDeals");
      if (count != null && deals.length >= 2) {
        const held = deals.map((f) => heldPct(board.length, count, Number(f.value)));
        if (held.every((n) => n != null)) {
          include(
            "blockers",
            "固定双方手牌后，牌堆里还有 " +
              (count - 4) +
              " 张可发。由发牌概率反推，" +
              deals.map((f, i) => f.subject + " 被任一方手牌占用的概率约为 " + pct(held[i]!)).join("，") +
              "。只要一方持有这张牌，它就不可能再发出。",
            false,
          );
        }
      }
      const rates = deals.flatMap((d) =>
        facts.filter(
          (f) => f.subject === d.subject && f.source.op === "chance.report" && f.metric === "frequencyPct",
        ),
      );
      if (rates.length)
        include(
          "conditional",
          rates
            .map(
              (f) => f.subject + " 发出后，行动方范围" + move(f.action!, facts) + " " + pct(Number(f.value)),
            )
            .join("；") + "。",
          false,
        );
    }
  }
  if (contributions) {
    for (const name of primary) {
      const fs = subjectFacts(facts, name);
      if (first(fs, "totalContributionBb") == null) continue;
      const buckets = ["opponentFold", "showdown", "fold"].map((k, i) => {
        const sum = (metric: string) =>
          fs.filter((f) => f.metric === metric).reduce((n, f) => n + Number(f.value), 0);
        return {
          key: k,
          name: ["对手弃牌", "摊牌", "自己弃牌"][i],
          ev: sum("contribution." + k + "Bb"),
          rate: sum("outcome." + k + "Pct"),
        };
      });
      const ev = first(fs, "totalContributionBb")!;
      if (
        Math.abs(buckets.reduce((n, b) => n + b.ev, 0) - ev) > 0.0001 ||
        Math.abs(buckets.reduce((n, b) => n + b.rate, 0) - 100) > 0.01
      )
        throw new WorkflowError("read");
      const sorted = buckets.filter((b) => b.rate > 0).sort((a, b) => b.ev - a.ev);
      include(
        "outcomes",
        who(name) +
          " 的策略 EV 是 " +
          chips(ev) +
          "。" +
          sorted
            .map(
              (b) =>
                b.name +
                "占 " +
                (b.rate >= 99.9995 && sorted.length > 1 ? "约 " : "") +
                pct(b.rate) +
                "，贡献 " +
                chips(b.ev),
            )
            .join("；") +
          "。" +
          (sorted.some((b) => b.rate < 0.001) ? "图上舍入为零或满频时，仍有极小概率分支。" : ""),
      );
      // Each outcome amount is already weighted. Dividing the original
      // amount, not the displayed rounding, by the probability yields a
      // conditional mean; it is neither an action EV nor a policy change.
      const requested = batch.outcomes;
      const conditional = sorted
        .filter((b) => b.rate >= 0.001 && Number.isFinite((b.ev * 100) / b.rate))
        .map((b) => ({ ...b, mean: (b.ev * 100) / b.rate }))
        .sort((a, b) => b.mean - a.mean);
      const selectedOutcomes = requested
        ? requested.flatMap((key) => conditional.filter((b) => b.key === key))
        : conditional;
      const explicit = wants("conditionalNet", name) || !!requested;
      if (requested && selectedOutcomes.length !== requested.length) {
        include(
          "conditional-unavailable",
          who(name) + " 有一类指定结果未发生或权重过小，无法可靠比较两项条件均值。",
        );
      } else if (selectedOutcomes.length > 1 || (explicit && selectedOutcomes.length)) {
        const [a, b] = selectedOutcomes;
        const lead = primary.length > 1 ? who(name) + "，" : "";
        const difference = requested && b ? Math.abs(a.mean - b.mean) : undefined;
        const high = b && b.mean > a.mean ? b : a,
          low = high === a ? b : a;
        const contrast =
          difference === undefined
            ? ""
            : difference < 1e-8
              ? "两项条件均值相同。"
              : high.name + "比" + low.name + "平均多赚 " + chips(difference) + "。";
        include(
          "conditional-payoff",
          lead +
            "结果发生时的本方平均净收益为 " +
            selectedOutcomes.map((b) => b.name + " " + chips(b.mean)).join("，") +
            "。" +
            contrast +
            "各项贡献等于发生概率乘该类平均净收益。",
          explicit,
        );
      }
      if (sorted.length > 1)
        include(
          "net",
          "各项已按发生概率加权。" + sorted[0].name + "贡献最高，" + sorted.at(-1)!.name + "贡献最低。",
          false,
        );
    }
  }
  const changed =
    !!old &&
    (old.seat !== p.id.seat ||
      JSON.stringify(old.path) !== JSON.stringify(p.id.path) ||
      comboKey(old.combo ?? "") !== comboKey(selected ?? ""));
  for (const name of primary) {
    const local = subjectFacts(facts, name);
    const group = local.filter((f) => f.source.op !== "action.response");
    if (!group.some((f) => ["frequencyPct", "eqPct", "evBb", "actionEvBb", "sharePct"].includes(f.metric)))
      continue;
    const combo = physical(name);
    const current = combo && comboKey(name) === selected;
    const shape = combo ? geometry(name, board) : undefined;
    const v = first(group, "evBb"),
      eq = first(group, "eqPct"),
      share = first(group, "sharePct");
    const label = actors + " " + who(name);
    const action = p.id.actions.filter((a) => first(group, "frequencyPct", a) != null);
    const rates = action.map((a) => move(a, facts) + " " + pct(first(group, "frequencyPct", a)!));
    const actionEV = action
      .map((a) => ({ a, ev: first(group, "actionEvBb", a) }))
      .filter((m): m is { a: string; ev: number } => m.ev != null);
    const showFrequency = match("strategy.compare") || match("values.compare");
    const tiny = combo && share != null && share > 0 && share / 100 < effectiveZeroShare;
    const details = [
      shape && [shape.made, ...shape.flush].join("，"),
      eq != null ? "权益 " + pct(eq) : null,
      v != null && first(group, "totalContributionBb") == null ? "策略 EV " + chips(v) : null,
      share != null && !tiny && name !== "range" ? "在本方范围中占 " + pct(share) : null,
    ].filter(Boolean);
    if (combo && v != null) compared.push({ name, ev: v });
    if (details.length && (!tiny || eq != null || v != null))
      include(
        "hand",
        label + "，" + details.join("，") + "。",
        (!old || !changed || !current) && (!contributions || eq != null),
      );
    if (tiny) {
      // Even a full HU grid has no more than 1326 combos. The UI applies the
      // cumulative cap in ascending mass order, so only assert a definite
      // mute if every possible earlier row would fit.
      const muted = (share / 100) * 1326 <= effectiveZeroMassCap;
      const ready =
        (current && p.selectedValuesDisplayed) ||
        ["fixed-policy-ready", "archived-ready"].includes(p.id.valueAvailability) ||
        v != null;
      include(
        "low-mass",
        label +
          " 在本方的相容权重占比为 " +
          pct(share) +
          "，极低但非零。" +
          (muted ? "工作台默认隐藏这类近零读数。" : "这类组合可能被工作台淡化。") +
          (ready ? "当前估值已就绪。" : "这类横杠来自显示保护，不能据此判断要再算一遍。") +
          "“显示近零原值”只切换显示，不改变策略或范围，原值不宜直接作实战建议。",
      );
    }
    if (rates.length && showFrequency && !(paired && combo)) {
      const context = name === "range" && batch.contextualRange;
      // Keep the range comparator next to the selected hand only if the
      // distributions visibly differ. Otherwise it remains an optional tab.
      const same = p.view.combo?.strategyPct;
      const differs =
        !!same && action.some((a, i) => Math.abs(same[i] - first(group, "frequencyPct", a)!) >= 10);
      include(
        "policy",
        label + (p.id.actions.length === 1 ? " 只有一个可选动作，" : " 的策略为 ") + rates.join("、") + "。",
        context
          ? differs
          : name !== "range"
            ? !contributions || !!batch.contextualRange
            : match("strategy.compare"),
      );
    }
    if (actionEV.length > 1) {
      const call = p.view.callBb,
        price = actionEV.find((e) => e.a === "call")?.ev;
      if (combo && call != null && call > 0 && p.view.potBb > 0 && price != null) {
        const total = p.view.potBb + call,
          threshold = (100 * call) / total;
        const showdown =
          board.length === 5 && eq != null && Math.abs((total * eq) / 100 - call - price) < 0.001;
        if (showdown) {
          include(
            "price",
            "底池已有 " +
              chips(p.view.potBb) +
              "，补 " +
              chips(call) +
              " 后共 " +
              chips(total) +
              "。河牌跟注的回本权益是 " +
              decimal(call) +
              " ÷ " +
              decimal(total) +
              " = " +
              pct(threshold) +
              "。用这手的权益复核，跟注 EV ≈ " +
              decimal(total) +
              " × " +
              pct(eq!) +
              " − " +
              decimal(call) +
              " = " +
              chips(price) +
              "。",
          );
        } else
          include(
            "price",
            "底池已有 " +
              chips(p.view.potBb) +
              "，还需跟 " +
              chips(call) +
              "。只计当前价格的回本线是 " +
              pct(threshold) +
              "，不能据此跳过后续行动或费用。",
            wants("price"),
          );
      }
      const ordered = [...actionEV].sort((a, b) => b.ev - a.ev);
      const best = ordered[0],
        worst = ordered.at(-1)!;
      const diff = best.ev - worst.ev;
      const spread =
        diff > 1e-8
          ? move(best.a, facts) + "比" + move(worst.a, facts) + "高 " + chips(diff)
          : "两端读数相同";
      include(
        "actions",
        label +
          " 在固定后续策略下，" +
          actionEV.map(({ a, ev }) => move(a, facts) + " EV " + chips(ev)).join("，") +
          "。" +
          spread +
          "。",
        wants("actionEv", name) || wants("price", name) || (!contributions && !changed && !compared.length),
      );
      const mixed = actionEV.filter((x) => (first(group, "frequencyPct", x.a) ?? 0) > 1e-7);
      if (combo && v != null && mixed.length > 1 && action.length === actionEV.length) {
        const total = mixed.reduce((sum, x) => sum + (x.ev * first(group, "frequencyPct", x.a)!) / 100, 0);
        if (sameReading(v, total))
          include(
            "mixture",
            "按策略混合，" +
              mixed
                .map((x) => pct(first(group, "frequencyPct", x.a)!) + " × (" + decimal(x.ev) + ")")
                .join(" + ") +
              " ≈ " +
              chips(v) +
              "。" +
              (diff > 0.01 ? "动作之间仍有可见差距，混合频率本身不能证明无差异。" : ""),
            wants("actionEv", name),
          );
      }
      const pure = ordered.find(({ a }) => (first(group, "frequencyPct", a) ?? 0) >= 99.999);
      if (pure && best.ev - pure.ev > 0.0001)
        include(
          "quality",
          "存档选用的动作与固定策略下收益最高的动作不一致。由此无法判定收敛情况或偏差原因。",
        );
    }
    if (current && old?.combo && changed) {
      const previous = subjectFacts(old.facts, old.combo);
      const oldName = seat(old.seat) + " " + who(old.combo);
      const oldShape = geometry(old.combo, old.board);
      const before: string[] = [];
      for (const [metric, label, format] of [
        ["eqPct", "权益", pct],
        ["evBb", "策略 EV", chips],
        ["sharePct", "范围占比", pct],
      ] as const) {
        const x = first(previous, metric),
          y = first(group, metric);
        if (x == null || y == null) continue;
        before.push(
          label + "从 " + format(x) + " 到 " + format(y) + (Math.abs(x - y) < 1e-6 ? "（不变）" : ""),
        );
      }
      if (before.length)
        include(
          "previous",
          "从 " +
            oldName +
            (oldShape ? "（" + oldShape.made + "）" : "") +
            " 到 " +
            label +
            (shape ? "（" + [shape.made, ...shape.flush].join("，") + "）" : "") +
            "，" +
            before.join("，") +
            "。",
        );
      if (old.seat !== p.id.seat && comboKey(old.combo) === comboKey(name)) {
        const beforeWeight = weightBasis(previous);
        const afterWeight = weightBasis(group);
        if (beforeWeight && afterWeight) {
          const show = (n: number) => Number(n.toPrecision(7)).toString();
          const ratio = (w: typeof beforeWeight) => show(w.value) + " ÷ " + show(w.total);
          const equal =
            Math.abs(beforeWeight.total - afterWeight.total) <=
            1e-12 * Math.max(beforeWeight.total, afterWeight.total);
          include(
            "weight-basis",
            "范围占比按本手相容权重除以全范围相容总权重计算。" +
              seat(old.seat) +
              " " +
              ratio(beforeWeight) +
              "，" +
              actors +
              " " +
              ratio(afterWeight) +
              "。" +
              (equal && show(beforeWeight.value) !== show(afterWeight.value)
                ? "这两次分母相同，变化来自这手牌的相容权重。"
                : ""),
          );
        }
        include(
          "physical",
          "这两次分别假定同一手牌在其中一席，相同实体牌不能同时发给两人。换席后要按新的相容对手范围计算权益。",
        );
      }
      if (old.seat === p.id.seat && JSON.stringify(old.path) === JSON.stringify(p.id.path)) {
        // Publish the old numeric sheet as an optional quotation, never as
        // values for this turn's hand. Sharing an action label across two
        // different boards or decision menus is insufficient.
        if (
          JSON.stringify(old.board) === JSON.stringify(p.id.board) &&
          JSON.stringify(old.actions) === JSON.stringify(action) &&
          action.length &&
          action.every((a) => first(previous, "actionEvBb", a) != null)
        ) {
          include(
            "previous-actions",
            "换牌前 " +
              who(old.combo) +
              " 在相同节点的固定行动 EV 为 " +
              action.map((a) => move(a, facts) + " " + chips(first(previous, "actionEvBb", a)!)).join("、") +
              "。",
            false,
          );
        }
        const shared = action.filter((a) => first(previous, "frequencyPct", a) != null);
        if (shared.length)
          include(
            "previous-policy",
            "换牌前 " +
              who(old.combo) +
              " 的策略为 " +
              shared.map((a) => move(a, facts) + " " + pct(first(previous, "frequencyPct", a)!)).join("、") +
              "。",
          );
      }
    }
  }
  if (compared.length === 2) {
    const [x, y] = compared.slice(0, 2).sort((a, b) => b.ev - a.ev);
    include(
      "difference",
      x.ev === y.ev
        ? "两手策略 EV 相同。"
        : who(x.name) + " 的策略 EV 比 " + who(y.name) + " 高 " + chips(x.ev - y.ev) + "。",
    );
  }
  const points = facts.filter((f) => f.metric === "equityPercentilePct");
  if (points.length)
    include(
      "curve",
      "把有权重的组合按权益从低到高排列，按相容到达权重累加。" +
        points.map((f) => f.action!.toUpperCase() + " 为 " + pct(Number(f.value))).join("，") +
        "。" +
        (new Set(points.map((f) => f.value)).size < points.length
          ? "相同分位读数可能来自同一权益值上集中的权重。"
          : ""),
    );
  const bins = facts
    .filter((f) => f.metric === "equityBinSharePct" && Number(f.value) > 0)
    .sort((a, b) => Number(b.value) - Number(a.value));
  if (bins.length)
    include(
      "bins",
      "按权重最大的几个权益区间看，" +
        bins
          .slice(0, 3)
          .map((f) => f.action + " 占 " + pct(Number(f.value)))
          .join("、") +
        "。",
      false,
    );
  const deal = facts.filter((f) => f.metric === "absoluteReachPct").at(-1);
  const lines = facts.filter((f) => f.metric === "actionLineReachPct");
  if (deal) include("line", "自研究根节点到此处的绝对到达率为 " + pct(Number(deal.value)) + "（含发牌）。");
  for (const line of lines)
    include(
      "line",
      "固定已知公共牌后，" + who(line.subject) + " 的行动线到达率为 " + pct(Number(line.value)) + "。",
    );
  for (const bet of facts.filter((f) => f.metric === "responseBet" && f.action)) {
    const group = facts.filter((f) => f.metric === "childResponsePct" && f.source.ref === bet.source.ref);
    if (group.length && !group.some((f) => f.action?.startsWith("raise-to:")))
      include(
        "response-menu",
        "这个下注后的行动菜单不含加注。这里没有加注分支，和有加注选项但频率为零含义不同。",
      );
    if (group.length)
      include(
        "range-response",
        "面对全范围的实际" +
          move(bet.action!, facts) +
          "，对手整体选择" +
          group.map((f) => move(f.action!, []) + " " + pct(Number(f.value))).join("、") +
          "。",
      );
  }
  const responses = facts.filter((f) => f.metric === "responsePct");
  const choices = facts.filter((f) => f.metric === "responseCoveragePct" && f.action);
  // Offer one verified comparison per response. The teacher selects a
  // comparison by id. No language matching determines the target action.
  const publicBets = facts.filter((f) => f.metric === "responseBet" && f.action);
  const bet = choices[0]?.action;
  if (
    bet &&
    choices.length <= 2 &&
    choices.every((c) => c.action === bet && Number(c.value) >= 99.99999) &&
    publicBets.length &&
    publicBets.every((p) => p.action === bet) &&
    !data.gaps.length
  ) {
    const changes = removalComparison(facts, choices, (a) => move(a, []));
    if (changes) include("response-removal", changes, false);
    const range = facts.filter((f) => f.metric === "childResponsePct" && f.action);
    for (const moveRow of range) {
      const points = choices.flatMap((choice) => {
        const found = responses.find(
          (f) =>
            f.subject === choice.subject && f.source.ref === choice.source.ref && f.action === moveRow.action,
        );
        return found ? [{ name: who(choice.subject), value: Number(found.value), response: found }] : [];
      });
      if (!points.length || points.length !== choices.length) continue;
      // Evaluate each conditional distribution against its own response
      // receipt. A range aggregate is never a substitute for a missing hand.
      if (
        choices.length === 2 &&
        choices.every((c) => physical(c.subject)) &&
        comboKey(choices[0].subject) !== comboKey(choices[1].subject)
      ) {
        const [left, right] = points.map(({ response }) => currentMade(facts, response));
        if (left && right) {
          const difference = left.better - right.better;
          const compared =
            Math.abs(difference) < 1e-7
              ? "两手相同"
              : "拿" +
                points[difference > 0 ? 0 : 1].name +
                "时我方当前落后的比例高 " +
                decimal(Math.abs(difference)) +
                " 个百分点";
          include(
            "response-strength-contrast",
            "我方" +
              move(bet, facts) +
              "后，只看对手" +
              move(moveRow.action!, []) +
              "的部分。按当前成牌比较，我方拿" +
              points[0].name +
              "时对手领先 " +
              pct(left.better) +
              "，拿" +
              points[1].name +
              "时对手领先 " +
              pct(right.better) +
              "。" +
              compared +
              "。",
            false,
          );
        }
      }
      const whole = { name: "整个下注范围", value: Number(moveRow.value) };
      const [a, b = whole] = points;
      const diff = Math.abs(a.value - b.value);
      const high = a.value > b.value ? a : b;
      const low = high === a ? b : a;
      const delta =
        diff < 1e-7
          ? "两者相同"
          : "面对" + high.name + "时比面对" + low.name + "时高 " + decimal(diff) + " 个百分点";
      include(
        "response-contrast",
        "我方" +
          move(bet, facts) +
          "后，对手" +
          move(moveRow.action!, []) +
          "率为" +
          [...points, whole].map((entry) => entry.name + " " + pct(entry.value)).join("、") +
          "。" +
          delta +
          "。",
        false,
      );
    }
  }
  for (const bet of choices) {
    const group = responses.filter((r) => r.subject === bet.subject && r.source.ref === bet.source.ref);
    if (!group.length) continue;
    const mass = facts.find(
      (f) =>
        f.metric === "responseOpponentMass" &&
        f.source.op === "action.response" &&
        f.subject === bet.subject &&
        f.source.ref === bet.source.ref,
    );
    if (mass && Number(mass.value) > 0 && Number(bet.value) >= 99.99999) {
      for (const response of group) {
        const rank = currentMade(facts, response);
        if (!rank) continue;
        include(
          "response-strength",
          who(bet.subject) +
            " " +
            move(bet.action!, facts) +
            " 后，在对手" +
            move(response.action!, []) +
            "的权重中，按当前成牌比较，对手落后 " +
            pct(rank.worse) +
            "、打平 " +
            pct(rank.tie) +
            "、领先 " +
            pct(rank.better) +
            "。",
          false,
        );
      }
      const d = Number(mass.value);
      include(
        "response-denominator",
        who(bet.subject) +
          " 下注时，相容对手总权重为 " +
          decimal(d, 5) +
          "，其中" +
          group
            .map((f) => move(f.action!, []) + "权重 " + decimal(d * (Number(f.value) / 100), 5))
            .join("、") +
          "。对手各行动概率按这些权重占比计算。",
        false,
      );
    }
    include(
      "response",
      who(bet.subject) +
        " 实际" +
        move(bet.action!, facts) +
        "时，在与其相容的对手范围内，" +
        group.map((f) => move(f.action!, []) + " " + pct(Number(f.value))).join("、") +
        "（覆盖 " +
        pct(Number(bet.value)) +
        "）。",
    );
  }
  // A verified absence is a constraint on the answer, not on what the
  // player meant. Let the model explain a method or request a different
  // permitted read. Never use this path for stale, invalid or denied data.
  if (
    !rows.length &&
    data.gaps.length &&
    data.gaps.every((g) =>
      [
        "NO_VERIFIED_VALUE_CACHE",
        "NO_VERIFIED_GROUP_CACHE",
        "NO_DISPLAYED_ACTION_VALUES",
        "COMBINED_READ_FORBIDDEN",
        "REPORT_UNAVAILABLE",
        "PAIRED_SOLUTION_REQUIRED",
      ].includes(g.reason),
    )
  )
    include("availability", missingNote(data));
  return rows;
}
