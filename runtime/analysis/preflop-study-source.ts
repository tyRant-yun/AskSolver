import { queryHuV1, handoffHuV1 } from "./hu-preflop-v1.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { studyPreflopPackage } from "../strategy-library/installed-catalog.ts";
import type { StrategyPack } from "../../src/domain/strategy/pack.ts";
import {
  derivePreflopRanges,
  buildFlopRangeHandoff,
  compatibleOpponentMass,
} from "../../src/domain/strategy/preflop-ranges.ts";
import { comboHand } from "../../src/modules/analysis/workbench-data.ts";
import type {
  PreflopStudyQuery,
  PreflopStudyNode,
  PreflopStudyHandoff,
} from "../../src/modules/analysis/preflop-study.ts";

const action = z
  .object({
    kind: z.enum(["fold", "check", "call", "raise"]),
    raiseTo: z.number().int().positive().optional(),
  })
  .strict();
const step = action.extend({ actor: z.enum(["BB", "SB"]) });
const blueprint = z
  .object({
    contract: z.literal("riverline-hu-blueprint/1"),
    id: z.literal("new-no-rake"),
    classOrder: z.array(z.string()).length(169),
    comboOrder: z
      .array(z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/))
      .length(1326),
    rootRanges: z.tuple([
      z.array(z.number().min(0).max(1)).length(1326),
      z.array(z.number().min(0).max(1)).length(1326),
    ]),
    nodes: z.array(
      z
        .object({
          actor: z.enum(["BB", "SB"]),
          path: z.array(step),
          actions: z.array(action),
          policy: z
            .object({
              rows: z.array(z.array(z.number().min(0).max(1))).length(169),
              status: z.literal("candidate"),
            })
            .passthrough(),
        })
        .passthrough(),
    ),
    treeHash: z.string(),
    source: z.object({ sha256: z.string() }).passthrough(),
    rules: z
      .object({
        effectiveStack: z.literal(10000),
        smallBlind: z.literal(50),
        bigBlind: z.literal(100),
        ante: z.literal(0),
        rake: z.literal("zero-assumed"),
      })
      .passthrough(),
  })
  .passthrough();
type Pack = Pick<StrategyPack, "rootRanges" | "nodes"> & {
  source: { originalSha256: string };
};
let loaded:
  | {
      raw: z.infer<typeof blueprint>;
      pack: Pack;
      identity: PreflopStudyNode["source"];
    }
  | undefined;
function load() {
  if (loaded) return loaded;
  const { directory } = studyPreflopPackage();
  let raw: z.infer<typeof blueprint>;
  try {
    raw = blueprint.parse(
      JSON.parse(readFileSync(resolve(directory, "blueprint.json"), "utf8")),
    );
  } catch (e) {
    throw Error(
      `翻前参考不可用，需要 new-no-rake/base/blueprint.json：${String(e)}`,
    );
  }
  const manifest = z
    .object({
      blueprint: z.object({
        id: z.literal("new-no-rake"),
        sha256: z.string(),
        treeHash: z.string(),
        sourceSha256: z.string(),
      }),
    })
    .passthrough()
    .parse(
      JSON.parse(readFileSync(resolve(directory, "manifest.json"), "utf8")),
    );
  if (
    raw.treeHash !== manifest.blueprint.treeHash ||
    raw.source.sha256 !== manifest.blueprint.sourceSha256
  )
    throw Error("翻前参考与既有来源身份不匹配");
  const classIndex = new Map(raw.classOrder.map((hand, i) => [hand, i]));
  const convert = (
    a: z.infer<typeof action>,
    actor: "BB" | "SB",
  ): StrategyPack["nodes"][number]["actions"][number] => ({
    position: actor === "BB" ? "BB" : "BTN/SB",
    kind: a.kind,
    ...(a.raiseTo === undefined ? {} : { amount: a.raiseTo }),
  });
  const range = (values: number[]) =>
    Object.fromEntries(raw.comboOrder.map((c, i) => [c, values[i]]));
  const pack: Pack = {
    source: { originalSha256: raw.source.sha256 },
    rootRanges: [range(raw.rootRanges[0]), range(raw.rootRanges[1])],
    nodes: raw.nodes.map((n) => ({
      actor: n.actor === "BB" ? "BB" : "BTN/SB",
      path: n.path.map((a) => convert(a, a.actor)),
      actions: n.actions.map((a) => convert(a, n.actor)),
      continuation: "candidate-preflop-only",
      rows: Object.fromEntries(
        raw.comboOrder.map((c) => {
          const index = classIndex.get(comboHand(c));
          if (index === undefined) throw Error("翻前来源缺少牌类");
          const frequencies = n.policy.rows[index];
          if (frequencies.length !== n.actions.length)
            throw Error("翻前来源行动向量不完整");
          return [c, { frequencies }];
        }),
      ),
    })),
  };
  loaded = {
    raw,
    pack,
    identity: {
      id: raw.id,
      name: "HU 100BB · 多尺寸翻前参考",
      sourceHash: raw.source.sha256,
      blueprintHash: manifest.blueprint.sha256,
      quality: "candidate",
    },
  };
  return loaded;
}
function atPath(indices: number[]) {
  const { raw, pack, identity } = load();
  let nodeIndex = 0;
  const path: Pack["nodes"][number]["path"] = [],
    labels: string[] = [];
  const paid = [100, 50];
  let status: PreflopStudyNode["status"] = "decision";
  for (const index of indices) {
    if (status !== "decision") throw Error("翻前路径已结束，不能继续行动");
    const n = pack.nodes[nodeIndex],
      a = n.actions[index];
    if (!a) throw Error("翻前行动不在来源树中");
    const player = n.actor === "BB" ? 0 : 1;
    path.push(a);
    labels.push(
      `${player === 0 ? "BB" : "SB"} ${a.kind === "raise" ? `加注至 ${a.amount! / 100}bb` : a.kind === "check" ? "过牌" : a.kind === "call" ? "跟注" : "弃牌"}`,
    );
    if (a.kind === "raise") paid[player] = a.amount!;
    if (a.kind === "call") paid[player] = Math.max(...paid);
    const next = pack.nodes.findIndex(
      (v) => JSON.stringify(v.path) === JSON.stringify(path),
    );
    if (next >= 0) nodeIndex = next;
    else if (a.kind === "fold") status = "fold";
    else if (paid[0] === 10000 && paid[1] === 10000) status = "all-in";
    else if (paid[0] === paid[1] && (a.kind === "call" || a.kind === "check"))
      status = "flop";
    else throw Error("来源叶子没有可用的终局分类");
  }
  return {
    raw,
    pack,
    identity,
    node: pack.nodes[nodeIndex],
    path,
    labels,
    paid,
    status,
  };
}
const nodeCache = new Map<string, PreflopStudyNode>();
export function queryPreflopStudy(a: PreflopStudyQuery): PreflopStudyNode {
  if (a.dataset === "hu-v1" || a.dataset === "hu-open-fold")
    return queryHuV1(a);
  const key = JSON.stringify([a.path, a.player]);
  const page = (value: PreflopStudyNode) => ({
    ...value,
    items: value.items.slice(a.offset, a.offset + a.limit),
    nextOffset: a.offset + a.limit < value.total ? a.offset + a.limit : null,
  });
  const cached = nodeCache.get(key);
  if (cached) return page(cached);
  const c = atPath(a.path);
  const derived = derivePreflopRanges(c.pack, c.path);
  const actor =
    c.status === "decision" ? (c.node.actor === "BB" ? 0 : 1) : null;
  const player = a.player ?? actor ?? 0;
  const actions =
    c.status === "decision"
      ? c.node.actions.map((v) =>
          v.kind === "raise"
            ? `Raise(${v.amount})`
            : v.kind === "check"
              ? "Check"
              : v.kind === "fold"
                ? "Fold"
                : "Call",
        )
      : [];
  // Compatible marginal mass is for display only; handoff keeps the original two factors.
  const masses = Object.entries(derived.ranges[player]).map(([combo, own]) => ({
    combo,
    own,
    mass: own * compatibleOpponentMass(combo, derived.ranges[1 - player]),
  }));
  const denominator = masses.reduce((n, r) => n + r.mass, 0);
  const rows = masses.map((r) => ({
    combo: r.combo,
    hand: comboHand(r.combo),
    conditionalProbability: denominator > 0 ? r.mass / denominator : null,
    allocation:
      actor === player && r.own > 0 ? c.node.rows[r.combo].frequencies : null,
    equity: null,
    evBb: null,
    actionEvBb: null,
    availability:
      r.own === 0
        ? "outside-input-range"
        : r.mass === 0
          ? "unreachable"
          : "available",
  }));
  const result: PreflopStudyNode = {
    source: c.identity,
    path: a.path,
    labels: c.labels,
    actor,
    player,
    status: c.status,
    potBb: (c.paid[0] + c.paid[1]) / 100,
    stackBb: (10000 - Math.max(...c.paid)) / 100,
    investedBb: c.paid.map((v) => v / 100),
    actions,
    frequencies: actions.map((action, i) => ({
      action,
      frequency:
        actor === player && denominator > 0
          ? rows.reduce(
              (n, r) =>
                n + (r.conditionalProbability ?? 0) * (r.allocation?.[i] ?? 0),
              0,
            )
          : null,
    })),
    classes: c.raw.classOrder.map((hand) => ({
      hand,
      probability:
        denominator > 0
          ? rows
              .filter((r) => r.hand === hand)
              .reduce((n, r) => n + (r.conditionalProbability ?? 0), 0)
          : null,
    })),
    items: rows,
    total: rows.length,
    nextOffset: null,
    rangeMass: [
      Object.values(derived.ranges[0]).reduce((n, v) => n + v, 0),
      Object.values(derived.ranges[1]).reduce((n, v) => n + v, 0),
    ],
  };
  if (nodeCache.size >= 8) nodeCache.delete(nodeCache.keys().next().value!);
  nodeCache.set(key, result);
  return page(result);
}
export function handoffPreflopStudy(a: PreflopStudyQuery): PreflopStudyHandoff {
  if (a.dataset === "hu-v1" || a.dataset === "hu-open-fold")
    return handoffHuV1(a);
  const c = atPath(a.path);
  if (c.status !== "flop")
    throw Error(
      "只有闭合翻前下注的普通翻牌入口可交接；弃牌/全下不是普通翻牌局面",
    );
  if (!a.board) throw Error("请选择三张翻牌");
  buildFlopRangeHandoff(c.pack, c.identity.blueprintHash, c.path, a.board);
  const rawRanges = derivePreflopRanges(c.pack, c.path).ranges;
  return {
    name: `${c.identity.name} → ${a.board.join(" ")}`,
    board: a.board,
    pot: c.paid[0] + c.paid[1],
    stack: 10000 - Math.max(...c.paid),
    ranges: [
      Object.fromEntries(
        Object.entries(rawRanges[0])
          .filter(([, v]) => v > 0)
          .map(([c, v]) => [c, v * 10000]),
      ),
      Object.fromEntries(
        Object.entries(rawRanges[1])
          .filter(([, v]) => v > 0)
          .map(([c, v]) => [c, v * 10000]),
      ),
    ],
    source: c.identity,
    path: a.path,
    note: "翻前来源候选条件范围；翻后为给定范围独立局部求解，非原CFR完整后续策略。无抽水假设。",
  };
}
