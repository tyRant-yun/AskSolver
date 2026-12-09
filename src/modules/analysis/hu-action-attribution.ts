import type { HuAttribution } from "./HuAttributionView";
import type { ResultRow } from "./ResultViews";
import { comboKey } from "./workbench-data";

export function attributeFixedAction({
  rootRows,
  action,
  actionIndex,
  p,
  solution,
  limit,
  child,
  terminal,
  committedBb,
}: {
  rootRows: ResultRow[];
  action: string;
  actionIndex: number;
  p: 0 | 1;
  solution: HuAttribution["solution"];
  limit: number;
  child?: HuAttribution;
  terminal: boolean;
  committedBb: number;
}): HuAttribution {
  if (
    !Number.isFinite(committedBb) ||
    committedBb < 0 ||
    (!terminal && !child) ||
    (child &&
      (child.solution.contentHash !== solution.contentHash ||
        child.player !== p))
  )
    throw Error("行动分支与固定解身份不一致");
  const exact = new Map(child?.rows.map((row) => [comboKey(row.combo), row]));
  const reachByCombo: Record<string, number> = {};
  const rows: HuAttribution["rows"] = [];
  const fold = /^fold$/i.test(action);
  const passive = /^call$/i.test(action);
  const aggressive = /^(bet|raise|all-?in)\(/i.test(action);
  for (const row of rootRows) {
    const reach = row.conditionalProbability;
    if (reach === null || reach <= 0) continue;
    const allocation = row.allocation?.[actionIndex];
    if (allocation === undefined || !Number.isFinite(allocation))
      throw Error("行动分配不完整，不能验证条件 EV");
    if (allocation <= 0) continue;
    const nodeEv = row.actionEvBb?.[actionIndex];
    const key = comboKey(row.combo);
    if (nodeEv === null || nodeEv === undefined || !Number.isFinite(nodeEv))
      throw Error("固定解缺少该组合的行动 EV");
    reachByCombo[key] = reach * allocation;
    const probabilities = Array<number>(6).fill(0),
      contributions = Array<number>(6).fill(0);
    if (terminal) {
      const category = fold ? 0 : aggressive ? 5 : passive ? 4 : 3;
      probabilities[category] = 1;
      contributions[category] = nodeEv;
    } else {
      const native = exact.get(key);
      if (!native || native.coverage !== "available")
        throw Error("所选行动的子节点缺少可验证组合");
      for (let i = 0; i < native.probabilities.length; i++) {
        const bucket = i >= 3 && aggressive ? 5 : i === 3 && passive ? 4 : i;
        const probability = native.probabilities[i];
        probabilities[bucket] += probability;
        contributions[bucket] +=
          native.contributions[i] - probability * committedBb;
      }
    }
    const totalEv = contributions.reduce((sum, amount) => sum + amount, 0);
    if (
      Math.abs(totalEv - nodeEv) > 0.001 + 0.00001 * Math.abs(nodeEv) ||
      Math.abs(probabilities.reduce((sum, x) => sum + x, 0) - 1) > 0.0001
    )
      throw Error("条件归因与固定解的行动 EV 未通过守恒校验");
    rows.push({
      combo: row.combo,
      coverage: "available",
      probabilities,
      contributions,
      totalEv,
      nodeEv,
    });
  }
  if (!rows.length) throw Error("当前固定策略没有采用这个行动的手牌");
  return {
    solution,
    player: p,
    visitedNodes: child?.visitedNodes ?? 1,
    limit,
    unit: "bb",
    rows,
    conditional: { action, reachByCombo },
  };
}
