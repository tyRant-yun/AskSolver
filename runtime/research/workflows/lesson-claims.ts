import { z } from "zod";
import { nodeMetricFacts } from "../../../contracts/research-metric-facts.ts";
import { physicalPath, sha } from "../../../contracts/research-harness.ts";
import {
  actionText,
  decimal,
  geometry,
  object,
  percent,
  same,
  type Position,
  type Reading,
} from "./lesson-evidence.ts";
import type { WorkflowPlan } from "./protocol.ts";

type Kind =
  | "观测"
  | "读牌"
  | "对照"
  | "机制假说"
  | "验证方法"
  | "阅读口径"
  | "重解记录";
export type Claim = { id: string; kind: Kind; phrase: string; ids: string[] };
function difference(a: number, b: number, pp: boolean) {
  if (a === b) return "在这份记录里读数相同";
  const gap = Math.abs(a - b) * (pp ? 100 : 1);
  return (
    (a > b ? "高 " : "低 ") +
    decimal(gap, pp ? 4 : 6) +
    (pp ? " 个百分点" : " bb")
  );
}
function compare(p: Position, a: Reading, b: Reading) {
  const sameAction = a.action === b.action;
  const sameSubject = a.subject === b.subject;
  if (a.measure !== b.measure || (sameAction && sameSubject)) return;
  if (a.measure === "frequency") {
    if (!sameAction && !sameSubject) return;
    if (sameAction && a.subject === "范围") [a, b] = [b, a];
    const left = a.subject === "范围" ? "当前范围" : a.subject;
    const right = b.subject === "范围" ? "当前范围" : b.subject;
    const move = actionText(p, a.action!);
    const vs = sameSubject ? actionText(p, b.action!) : right;
    return (
      left +
      " " +
      move +
      "占 " +
      a.display +
      "，" +
      vs +
      "占 " +
      b.display +
      "，前者" +
      difference(a.value, b.value, true)
    );
  }
  if (a.measure === "actionEv" && sameSubject) {
    return (
      a.subject +
      " " +
      actionText(p, a.action!) +
      "的 EV 是 " +
      a.display +
      "，" +
      actionText(p, b.action!) +
      "是 " +
      b.display +
      "，前者" +
      difference(a.value, b.value, false)
    );
  }
  if (a.measure === "deal")
    return (
      "发到 " +
      a.subject +
      " 的概率是 " +
      a.display +
      "，发到 " +
      b.subject +
      " 是 " +
      b.display +
      "，前者" +
      difference(a.value, b.value, true)
    );
  if (a.measure === "ev" && !sameSubject && a.source.op === b.source.op)
    return (
      a.label +
      " 为 " +
      a.display +
      "，" +
      b.label +
      " 为 " +
      b.display +
      "，前者" +
      difference(a.value, b.value, false)
    );
  if (a.measure === "equity" && a.source.op === b.source.op)
    return (
      a.label +
      "为 " +
      a.display +
      "，" +
      b.label +
      "为 " +
      b.display +
      "，前者" +
      difference(a.value, b.value, true)
    );
}

const derivation = z.object({
  referenceStudyId: sha,
  referenceRoot: physicalPath,
});
function lockRecord(view: unknown, p: Position, rows: Reading[]) {
  // Only a host-decoded derived archive with a matching achieved aggregate
  // can support a historical result. A preview, relation or target is insufficient.
  const node = object(object(view).node);
  const facts = nodeMetricFacts.safeParse(node.metricFacts).data;
  const from = derivation.safeParse(node.source).data;
  const lock = facts?.quality.lock;
  if (
    !from ||
    from.referenceStudyId === p.focus.studyId ||
    !lock ||
    lock.targetCount !== 1 ||
    lock.targets.length !== 1 ||
    !p.identity ||
    facts?.quality.mode !== "response" ||
    node.mode !== "response" ||
    facts.quality.scope !== p.identity.scope ||
    !same(node.actions, p.actions) ||
    !Array.isArray(p.rates)
  )
    return;
  const t = lock.targets[0];
  const row = rows.find(
    (r) =>
      r.subject === "范围" &&
      r.measure === "frequency" &&
      r.action === t.action,
  );
  const idx = p.actions.indexOf(t.action);
  if (
    !row ||
    idx < 0 ||
    t.kind !== "aggregate" ||
    !same(t.path, p.focus.path) ||
    t.achieved === null ||
    ![t.target, t.reference, t.achieved].every((n) => n >= 0 && n <= 1) ||
    Math.abs(t.targetDeltaPp - (t.target - t.reference) * 100) > 1e-6 ||
    t.actualDeltaPp === null ||
    Math.abs(t.actualDeltaPp - (t.achieved - t.reference) * 100) > 1e-6 ||
    Math.abs(row.value - t.achieved) > 1e-7 ||
    Math.abs(p.rates[idx] - t.achieved) > 1e-7 ||
    facts.actions[idx]?.action !== t.action ||
    facts.actions[idx]?.rangeFrequency !== row.value
  )
    return;
  return {
    row,
    phrase:
      "已有的 Node Lock 派生档里，" +
      actionText(p, t.action) +
      "的范围频率原为 " +
      percent(t.reference) +
      "，锁定目标 " +
      percent(t.target) +
      "，重解记录为 " +
      percent(t.achieved) +
      "。这只描述该档的约束和实测结果",
  };
}

export function claimsFor(
  plan: WorkflowPlan,
  p: Position,
  rows: Reading[],
  view: unknown,
) {
  const claims: Claim[] = [];
  function add(kind: Kind, phrase: string, ...support: Reading[]) {
    if (!claims.some((c) => c.phrase === phrase))
      claims.push({
        id: "s" + (claims.length + 1),
        kind,
        phrase,
        ids: support.map((r) => r.id),
      });
  }
  const priority = (r: Reading) =>
    (r.subject === p.focus.combo ? 4 : 0) +
    (plan.subjects?.includes(r.subject) ? 4 : 0) +
    (plan.action && r.action === plan.action ? 3 : 0) +
    ((plan.intent === "values.compare" && r.measure === "actionEv") ||
    (plan.intent === "strategy.compare" && r.measure === "frequency") ||
    (plan.intent === "equity.distribution" && r.measure === "quantile") ||
    (plan.intent === "chance.compare" && r.source.op === "chance.report") ||
    (plan.intent === "ev.contributions" && r.measure === "contribution")
      ? 9
      : 0);
  const sorted = [...rows]
    .sort(
      (a, b) =>
        priority(b) - priority(a) ||
        (a.measure === "contribution" && b.measure === "contribution"
          ? Math.abs(b.value) - Math.abs(a.value)
          : 0),
    )
    .slice(0, 24);
  const lock = lockRecord(view, p, rows);
  if (lock) add("重解记录", lock.phrase, lock.row);
  if (plan.intent === "equity.distribution") {
    const at = (x: number) =>
      sorted.find((r) => r.measure === "quantile" && r.percentile === x);
    const low = at(10),
      middle = at(50),
      high = at(90);
    if (middle) {
      const sameCurve =
        low &&
        high &&
        low.source.ref === middle.source.ref &&
        high.source.ref === middle.source.ref &&
        !!middle.source.ref;
      if (sameCurve)
        add(
          "观测",
          "按相容到达权重排序，当前范围的权益中位数为 " +
            middle.display +
            "，第 10 和第 90 百分位分别为 " +
            low.display +
            " 和 " +
            high.display,
          middle,
          low,
          high,
        );
      else add("观测", "当前范围的权益中位数为 " + middle.display, middle);
    }
  }
  if (plan.intent === "strategy.compare") {
    const first = sorted.find((r) => r.measure === "frequency");
    if (first) {
      const group = [
        ...new Map(
          sorted
            .filter(
              (r) => r.measure === "frequency" && r.action === first.action,
            )
            .map((r) => [r.subject, r]),
        ).values(),
      ];
      if (group.length >= 3 && group.length <= 6)
        add(
          "对照",
          "同一节点的" +
            actionText(p, first.action!) +
            "频率为 " +
            group
              .map(
                (r) =>
                  (r.subject === "范围" ? "当前范围" : r.subject) +
                  " " +
                  r.display,
              )
              .join("、"),
          ...group,
        );
    }
  }
  let pairs = 0;
  const pairKeys = new Set<string>();
  for (const [i, a] of sorted.entries()) {
    const partners = sorted.slice(i + 1);
    if (a.measure === "frequency")
      partners.sort(
        (x, y) => Number(y.action === a.action) - Number(x.action === a.action),
      );
    for (const b of partners) {
      const family =
        a.measure + "|" + (a.action === b.action ? a.action : a.subject);
      if (pairs === 7 || pairKeys.has(family)) continue;
      const sentence = compare(p, a, b);
      if (sentence) {
        add("对照", sentence, a, b);
        pairs++;
        pairKeys.add(family);
      }
    }
  }
  const checkBet =
    p.actor === p.focus.seat &&
    p.actions.includes("check") &&
    p.actions.some((a) => a.startsWith("bet-to:"));
  const facingRaise =
    p.actor === p.focus.seat &&
    p.actions.includes("call") &&
    p.actions.some((a) => a.startsWith("raise-to:"));
  const subjects = new Set<string>();
  for (const r of sorted.slice(0, 14)) {
    add("观测", r.label + "是 " + r.display, r);
    if (subjects.has(r.subject)) continue;
    subjects.add(r.subject);
    const h = geometry(r.subject, p.board);
    if (!h) continue;
    add("读牌", h.description, r);
    if (p.policy.frequencyOnly) continue;
    if (!checkBet) {
      if (
        facingRaise &&
        ["顶对", "口袋超对", "中对", "底对"].includes(h.made)
      ) {
        add(
          "机制假说",
          r.subject +
            " 有摊牌价值。跟注可能保留对手的诈唬，加注则要看还有哪些较弱的牌愿意继续",
          r,
        );
      }
      continue;
    }
    if (h.flush.some((x) => x.startsWith("后门"))) {
      add(
        "机制假说",
        r.subject +
          " 要连来两张相应花色才可能靠这条后门成花。多一些能继续施压的转牌，可能让翻牌下注更有吸引力",
        r,
      );
      add(
        "验证方法",
        "把点数相同、后门花色不同的组合摆在一起，先比同一档下注，再查哪些转牌还能继续。换花色也会改阻断，不能只归因于后门",
        r,
      );
    } else if (h.flush.length && p.board.length < 5) {
      add(
        "机制假说",
        "听花保留了被跟注后改善的机会。要判断 " +
          r.subject +
          " 是否适合半诈唬，还得看能逼走哪些更强的牌",
        r,
      );
    }
    if (["顶对", "口袋超对", "中对", "底对"].includes(h.made)) {
      add(
        "机制假说",
        r.subject +
          " 有摊牌价值。若更弱的牌愿意跟，下注能拿价值。若对手主要用更强的牌继续，过牌就更值得考虑",
        r,
      );
    }
  }
  for (const r of sorted) {
    if (r.measure !== "frequency") continue;
    const siblings = rows.filter(
      (s) => s.subject === r.subject && s.measure === "frequency",
    );
    if (
      siblings.length !== p.actions.length ||
      new Set(siblings.map((s) => s.action)).size !== p.actions.length
    )
      continue;
    const shown = r.subject === "范围" ? "当前范围" : r.subject;
    const support = siblings.filter((s) => s.value > 0);
    if (
      support.length === 1 &&
      r.value === 1 &&
      r.subject !== "范围" &&
      geometry(r.subject, p.board)
    ) {
      add(
        "观测",
        shown +
          " 在这份存档中只走" +
          actionText(p, r.action!) +
          "，其余行动的记录频率都是零",
        ...siblings,
      );
    } else if (
      support.length > 1 &&
      r.subject !== "范围" &&
      geometry(r.subject, p.board)
    ) {
      add(
        "观测",
        shown + " 在这份记录里有多条非零分支，读作混合策略",
        ...siblings,
      );
    }
  }
  const find = (measure: Reading["measure"]) =>
    sorted.find((r) => r.measure === measure);
  const freq = find("frequency"),
    ev = find("actionEv"),
    q = find("quantile"),
    part = find("contribution"),
    deal = find("deal"),
    share = find("share");
  if (freq) {
    add(
      "阅读口径",
      "范围频率把到达这里的各手牌按权重合在一起。读一手牌时，要拿同一个行动去比",
      freq,
    );
    if (!p.policy.frequencyOnly) {
      if (
        p.board.length < 5 &&
        p.actions.some((a) => a.startsWith("bet-to:"))
      ) {
        add(
          "机制假说",
          "下注有两笔可能的收益。较弱的牌跟注会付钱，有机会反超的牌弃掉则放弃了看下一张牌的机会",
          freq,
        );
        add(
          "验证方法",
          "先挑出对手跟注的弱牌，再看哪些有反超机会的牌会弃。这样才能分清价值和保护各有多少支持",
          freq,
        );
      }
      if (p.board.length === 5 && checkBet)
        add(
          "机制假说",
          "河牌已没有下一张牌。判断薄价值，要数清更差的跟注和更好的跟注各占多少",
          freq,
        );
      if (facingRaise)
        add(
          "验证方法",
          "把跟注和加注分开看。加注后哪些更差的牌肯继续，又有哪些更好的牌会弃掉",
          freq,
        );
    }
  }
  if (ev) {
    add(
      "阅读口径",
      "行动 EV 把后面的打法固定，只换眼前这一步。频率回答走得多不多，EV 回答换一步值多少",
      ev,
    );
    add(
      "验证方法",
      "先用同一手牌比较各条线。若要知道对手重新适应后的结果，需要另做受控重解",
      ev,
    );
  }
  if (q)
    add(
      "阅读口径",
      "从低权益往高权益排，横向看累计权重，纵向看该位置的权益。中位数描述中间位置，平均值还会受两端影响",
      q,
    );
  if (part)
    add(
      "阅读口径",
      "一条分支的贡献同时含出现机会和盈亏。不能把这笔贡献当成每次走到摊牌的收益",
      part,
    );
  if (deal)
    add(
      "阅读口径",
      "先看哪些牌更常发到，再分开看发到以后怎么打。不同子节点要按实际行动金额对齐",
      deal,
    );
  if (share)
    add(
      "阅读口径",
      "沿这条线走到这里，前面每次行动都会改变剩余牌的相对权重。当前占比不能倒推原始输入",
      share,
    );
  return { claims, lock: lock?.phrase };
}
