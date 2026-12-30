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
  if (kinds.has("response"))
    notes.push(
      "所有 response 里的弃牌和跟注都是对手的行动。每手的分母是与这手相容的对手权重，全范围的分母是实际下注后的双方联合权重。权重不是组合个数。若要解释换牌差异，先核对相同下注下两手的分子分母，不凭一手断言具体阻断牌。",
    );
  if (kinds.has("response-contrast"))
    notes.push(
      "按用户关心的对手动作选择一条 response-contrast 直接当 lead，分子与分母的解释用 response-denominator。无需再用口头方向、其他行动或席位提示重复答案。",
    );
  if (kinds.has("paired-policy"))
    notes.push(
      "两个动作的方向和差额已由程序给出。不重述频率方向。换花色时用 distinct 区分两手，共有的牌不能区分它们。",
    );
  if (kinds.has("previous-actions"))
    notes.push(
      "上轮已核实的行动收益见 previous-actions，属于换牌前的手牌。只在玩家询问或解释确实需要时引用。",
    );
  if (kinds.has("physical"))
    notes.push(
      "两次分别对抗相容的对手范围。手牌与牌面一样不保证权益相同。组合在本方的占比不决定该手的条件策略收益。占比已附权重算式，不要复述。讲清为何占比不同不等于每次拿这手的收益不同。",
    );
  if (kinds.has("conditional-payoff"))
    notes.push(
      "贡献同时取决于概率和发生时的平均净收益。比较赚钱来源时同时核对 outcomes 与 conditional-payoff。不要把贡献更大说成每次赚得更多，也不能由结果拆分推断相对另一行动的增益来自哪类牌。",
    );
  if (kinds.has("counterfactual"))
    notes.push(
      "若只问原理，直接解释换了哪些牌、如何比较他们弃牌和继续的结果，或怎样验证。区分固定后续打法与允许重新优化。没有对应数据时不假设方向。纯方法题不用插入原手的策略图。",
    );
  if (kinds.has("conditional-payoff"))
    notes.push(
      "所有净收益均从查看席出发。opponentFold 是对手弃牌，fold 是自己弃牌，showdown 是摊牌。先核对玩家比较的是哪两类结果。若有 compareOutcomes，以对应的一对条件均值作答，不要把第三类结果代入。",
    );
  if (kinds.has("quality"))
    notes.push("局部动作收益与存档选择不一致，不能推断求解目标、误差原因或全局最优。");
  if (kinds.has("blockers")) notes.push("发牌后的行动频率不能解释发牌前的概率。");
  return { labels, notes };
}
