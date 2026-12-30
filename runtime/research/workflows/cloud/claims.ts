import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import type { Fact } from "../protocol.ts";
import type { Observation } from "./report.ts";
import { pair, physical } from "./targets.ts";

// Give the model the relationship between verified entities directly.
// Do not reconstruct hands from rendered copy, or judge natural language
// by matching a collection of prohibited phrases.
export function explanationScope(rows: Observation[], facts: Fact[], prior?: string) {
  const kinds = new Set(rows.map((r) => r.kind));
  const verified = facts.map((f) => f.subject).filter(physical);
  if (prior && kinds.has("previous") && physical(prior)) verified.unshift(prior);
  const hands = [...new Set(verified.map(comboKey))];
  const labels = hands.map((hand) => {
    const cards = pair(hand);
    const distinct = cards.filter((c) => !hands.some((other) => other !== hand && pair(other).includes(c)));
    return { hand, cards, ...(hands.length === 2 && distinct.length === 1 ? { distinct: distinct[0] } : {}) };
  });
  const notes = [];
  if (kinds.has("paired-policy"))
    notes.push(
      "两个动作的方向和差额已由程序给出。不重述频率方向。换花色时用 distinct 区分两手，共有的牌不能区分它们。",
    );
  if (kinds.has("physical"))
    notes.push(
      "两次分别对抗相容的对手范围。手牌与牌面一样不保证权益相同。组合在本方的占比不决定该手的条件策略收益。占比已附权重算式，不要复述。讲清为何占比不同不等于每次拿这手的收益不同。",
    );
  if (kinds.has("quality"))
    notes.push("局部动作收益与存档选择不一致，不能推断求解目标、误差原因或全局最优。");
  if (kinds.has("blockers")) notes.push("发牌后的行动频率不能解释发牌前的概率。");
  return { labels, notes };
}
