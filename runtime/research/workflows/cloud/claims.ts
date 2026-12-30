import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import { readingCombo } from "../../../../contracts/research-lesson.ts";
import type { Fact } from "../protocol.ts";
import type { Observation } from "./report.ts";
import { pair, physical } from "./targets.ts";

const suitNames: Record<string, string> = { c: "梅花", d: "方块", h: "红桃", s: "黑桃" };
const spoken = (card: string) => suitNames[card[1]] + card[0];
export type HandLabel = {
  id: string;
  hand: string;
  display: string;
  cards: string[];
  name: string;
  distinct?: string;
  distinctName?: string;
};

// Give the model the relationship between verified entities directly.
// Do not reconstruct hands from rendered copy, or judge natural language
// by matching a collection of prohibited phrases.
export function explanationScope(rows: Observation[], facts: Fact[], prior?: string) {
  const kinds = new Set(rows.map((r) => r.kind));
  const verified = facts.map((f) => f.subject).filter(physical);
  if (prior && kinds.has("previous") && physical(prior)) verified.unshift(prior);
  const hands = [...new Set(verified.map(comboKey))];
  const labels: HandLabel[] = hands.map((hand, index) => {
    const display = readingCombo(hand);
    const cards = pair(display);
    const distinct = cards.filter((c) => !hands.some((other) => other !== hand && pair(other).includes(c)));
    return {
      id: "h" + (index + 1),
      hand,
      display,
      cards,
      name: cards.map(spoken).join(" "),
      ...(hands.length === 2 && distinct.length === 1
        ? { distinct: distinct[0], distinctName: spoken(distinct[0]) }
        : {}),
    };
  });
  const notes = [];
  if (labels.length)
    notes.push(
      'verifiedHands 是这次核实的实体牌。提到具体牌时，lead 或 explain 用片段数组，如 ["看",{"hand":"h1"},"的阻断作用。"]。只说两手不同的那张时用 {"distinct":"h1"}，仅在该项有 distinct 时可用。把绑定对象直接放进片段数组，应用会填入牌名。自由文字请写成最终可读的句子，可说原手、换牌后，不要插入占位符、模板标记或编辑提示。核对玩家复述是否和实体一致，别假定他记对了。',
    );
  if (labels.length === 2 && labels.every((h) => h.distinct) && kinds.has("previous"))
    notes.push(
      '上一手和当前手的牌名已显示在 previous 行。引用换掉的两张牌时，可将 explain 写为 ["从",{"distinct":"' +
        labels[0].id +
        '"},"换成",{"distinct":"' +
        labels[1].id +
        '"},"后，相容的对手组合可能改变。"]。按问题给出具体解释。直接说换牌前后也可以。',
    );
  if (kinds.has("response"))
    notes.push(
      "所有 response 里的弃牌和跟注都是对手的行动。每手的分母是与这手相容的对手权重，全范围的分母是实际下注后的双方联合权重。权重不是组合个数。若要解释换牌差异，先核对相同下注下两手的分子分母，不凭一手断言具体阻断牌。",
    );
  if (kinds.has("response-strength"))
    notes.push(
      "response-strength 已在对手选定动作的权重内比较当前成牌，含踢脚。从对手视角读落后、打平、领先。它不是发完后续公共牌的权益。问当前谁领先时可选这行作 lead。",
    );
  if (kinds.has("response-removal"))
    notes.push(
      "response-removal 计算了换牌后对手范围新增和移除的实体组合，包含名称、组合数和权重。解释阻断时请直接引用该行，以它和 response-denominator 为准。改变的是相容性，不是对手改变策略。",
    );
  if (kinds.has("response-contrast"))
    notes.push(
      "若问的是对手某一动作多常发生，选择对应的 response-contrast 直接当 lead，分子与分母的解释用 response-denominator。无需再用口头方向、其他行动或席位提示重复答案。",
    );
  if (kinds.has("paired-policy"))
    notes.push(
      "两个动作的方向和差额由 paired-policy 给出。多了听牌可能同时改善过牌和下注，不能推断下注更频繁或更合适。讲花色先看共用牌与 distinct，再分清实际混合频率、策略 EV 与两动作的 EV 差。",
    );
  if (kinds.has("low-mass"))
    notes.push(
      "low-mass 解释工作台的近零保护。先讲权重、显示开关与估值状态。quality 和 coverage 指策略的求解精度，不是估值是否已就绪；后者看 valuation 和 low-mass。显示开关不改变原策略、求解和整个范围的频率。区分单个组合在本节点的占比、其条件行动概率、整条线的到达概率。",
    );
  if (kinds.has("previous-actions"))
    notes.push(
      "上轮已核实的行动收益见 previous-actions，属于换牌前的手牌。只在玩家询问或解释确实需要时引用。",
    );
  if (kinds.has("physical"))
    notes.push(
      "两次分别对抗相容的对手范围。手牌与牌面一样不保证权益相同。组合在本方的占比不决定该手的条件策略收益。占比已附权重算式，不要复述。讲清为何占比不同不等于每次拿这手的收益不同。",
    );
  if (kinds.has("outcomes") && facts.some((f) => f.metric === "eqPct"))
    notes.push(
      "当前权益是对当前相容范围按剩余发牌计算的预期底池份额，不以双方最后真的摊牌为条件。摊牌率是按策略走到摊牌的概率。两者的样本和分母不同。",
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
