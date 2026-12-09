import type { ReviewInput, ReviewNode } from "./review";
import {
  canonicalCombo,
  type StrategyPack,
} from "../../domain/strategy/pack.ts";
import {
  compatibleOpponentMass,
  derivePreflopRanges,
  pathKey,
} from "../../domain/strategy/preflop-ranges.ts";
export {
  comboSchema,
  strategyActionSchema,
  strategyPackSchema,
  canonicalCombo,
  validateStrategyPack,
  type StrategyPack,
} from "../../domain/strategy/pack.ts";
export {
  derivePreflopRanges,
  pathKey,
} from "../../domain/strategy/preflop-ranges.ts";

export type StrategySummary = {
  hash: string;
  id: string;
  version: string;
  name: string;
  nodes: number;
  status: "candidate" | "accepted";
  source: StrategyPack["source"];
  acceptance?: string;
};

export function publicPath(input: ReviewInput) {
  const s = input.snapshot;
  const positions = s.session?.positions ?? ["BB", "BTN/SB"];
  return s.events
    .filter((e) => e.street === 0)
    .map((a) => ({
      position: positions[a.actor] as "BB" | "BTN/SB",
      kind: a.kind,
      ...(a.kind === "raise" ? { amount: a.amount } : {}),
    }));
}

export function evaluatePreflop(
  pack: StrategyPack,
  hash: string,
  input: ReviewInput,
): Partial<ReviewNode> | undefined {
  const s = input.snapshot;
  if (
    s.players !== 2 ||
    s.street !== 0 ||
    input.root.stacks.some(
      (v, i) => v + input.root.bets[i] !== pack.rules.stackCentibb,
    )
  )
    return;
  const path = publicPath(input);
  const node = pack.nodes.find((n) => pathKey(n.path) === pathKey(path));
  const position = (s.session?.positions ?? ["BB", "BTN/SB"])[s.hero];
  if (!node || node.actor !== position) return;
  if (node.validation && node.validation.status !== "qualified")
    throw Error(
      `参考节点质量不足：${node.validation.status}；不提供频率答案或EV损失`,
    );
  const lineage = derivePreflopRanges(pack, path);
  const combo = canonicalCombo(s.heroCards.join(""));
  const player = position === "BB" ? 0 : 1;
  if (!(lineage.ranges[player][combo] > 0))
    throw Error("Hero组合不在参考路径支持集");
  if (
    !(compatibleOpponentMass(combo, lineage.ranges[player === 0 ? 1 : 0]) > 0)
  )
    throw Error("Hero组合没有兼容的对手组合，参考路径对该手牌不可达");
  const row = node.rows[combo];
  if (!row) throw Error("原组合无参考数据");
  const chosen = {
    position: position as "BB" | "BTN/SB",
    kind: input.chosen.kind,
    ...(input.chosen.kind === "raise" ? { amount: input.chosen.amount } : {}),
  };
  const chosenIndex = node.actions.findIndex(
    (a) => pathKey([a]) === pathKey([chosen]),
  );
  if (chosenIndex < 0) throw Error("原行动不在参考树内，未做尺寸近似");
  if (!row.actionEvBb)
    return {
      status: "facts",
      reason: "来源只有策略频率，没有行动EV；不计算EV损失。",
      reference: { id: pack.id, hash, name: pack.name },
      referenceStrategy: node.actions.map((a, i) => ({
        action: a.kind === "raise" ? `Raise(${a.amount})` : a.kind,
        frequency: row.frequencies[i],
      })),
    };
  const actions = node.actions.map((a, i) => ({
    action: a.kind === "raise" ? `Raise(${a.amount})` : a.kind,
    frequency: row.frequencies[i],
    evBb: row.actionEvBb![i],
  }));
  return {
    status: "completed",
    quality: pack.source.model ? "bounded-model-reference" : "source-declared",
    actions,
    chosenIndex,
    gapBb: Math.max(
      0,
      Math.max(...row.actionEvBb) - row.actionEvBb[chosenIndex],
    ),
    reference: { id: pack.id, hash, name: pack.name },
    coverage: {
      source: "declared-reference",
      actions: "partial",
      continuation: "reference-tree",
      missingActions: ["参考树之外的合法尺寸"],
      evidence: [hash, pack.source.originalSha256],
    },
    reason: `${pack.source.model ? "近似翻后价值模型内参考，非完整扑克GTO。" : ""}使用已核验接纳的固定来源；质量依据：${pack.source.quality}。后续模型：${node.continuation}。仅为参考树内行动EV差。`,
  };
}
