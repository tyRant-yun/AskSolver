import { projectEnv } from "../project-env.ts";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import type {
  PreflopStudyHandoff,
  PreflopStudyNode,
  PreflopStudyQuery,
} from "../../src/modules/analysis/preflop-study.ts";
import { comboHand } from "../../src/modules/analysis/workbench-data.ts";

const card = /^[2-9TJQKA][cdhs]$/;
const cards = [..."23456789TJQKA"].flatMap((r) =>
  [..."cdhs"].map((s) => r + s),
);
const combos = cards.flatMap((a, i) =>
  cards.slice(0, i).map((b) => [a, b].sort().join("")),
);
const allowedCombos = new Set(combos);
const weights = z.record(
  z.string().refine((v) => allowedCombos.has(v)),
  z.number().int().min(1).max(10000),
);
const actionSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["check", "call", "raise", "all-in", "fold"]),
    raiseToBb: z.number().positive().nullable().optional(),
    next: z.string().min(1).optional(),
    outcome: z.enum(["flop", "all-in-runout", "fold"]).optional(),
    weights,
  })
  .strict();
const nodeSchema = z
  .object({
    player: z.enum(["SB", "BB"]),
    parentActorWeights: weights,
    actions: z.array(actionSchema).min(2).max(12),
  })
  .strict();
const dataSchema = z
  .object({
    status: z.literal("reference-only-not-certified"),
    sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
    root: z.literal("root"),
    nodes: z.record(z.string(), nodeSchema),
  })
  .strict();
type Range = z.infer<typeof weights>;
const universe = Object.fromEntries(combos.map((k) => [k, 10000]));
const i = (p: "SB" | "BB"): 0 | 1 => (p === "BB" ? 0 : 1);
const enc = (a: z.infer<typeof actionSchema>) =>
  a.id === "limp"
    ? "Limp"
    : a.kind === "all-in"
      ? "AllIn"
      : a.kind === "raise"
        ? "Raise(" + Math.round(a.raiseToBb! * 100) + ")"
        : a.kind[0].toUpperCase() + a.kind.slice(1);
const human = (a: z.infer<typeof actionSchema>) =>
  a.id === "limp"
    ? "Limp"
    : a.kind === "all-in"
      ? "全下"
      : a.kind === "raise"
        ? "加注至 " + a.raiseToBb + " bb"
        : a.kind === "check"
          ? "过牌"
          : a.kind === "call"
            ? "跟注"
            : "弃牌";
const classes = [...new Set(combos.map(comboHand))];
const sourceFiles = {
  "hu-v1": {
    file: "./data/hu-preflop-v1.json",
    nodes: 11,
    name: "HU 翻前参考 V1",
  },
  "hu-open-fold": {
    file: "./data/hu-preflop-open-fold.json",
    nodes: 5,
    name: "HU Open/Fold（无 Limp）",
  },
} as const;
type CandidateId = keyof typeof sourceFiles;
function candidateId(id: PreflopStudyQuery["dataset"]): CandidateId {
  if (id !== "hu-v1" && id !== "hu-open-fold") throw Error("未知 HU 候选来源");
  return id;
}
function sourceLocation(id: CandidateId) {
  const directory = projectEnv("LOCAL_HU_DATA");
  return directory
    ? resolve(directory, sourceFiles[id].file.split("/").at(-1)!)
    : new URL(sourceFiles[id].file, import.meta.url);
}

export function defaultLocalHuSource(): CandidateId | null {
  if (existsSync(sourceLocation("hu-v1"))) return "hu-v1";
  if (existsSync(sourceLocation("hu-open-fold"))) return "hu-open-fold";
  return null;
}
const refs = new Map<
  CandidateId,
  {
    revision: string;
    data: z.infer<typeof dataSchema>;
    identity: PreflopStudyNode["source"];
  }
>();
function load(id: CandidateId) {
  const cached = refs.get(id);
  const source = sourceFiles[id];
  let bytes: Buffer, revision: string;
  try {
    const file = sourceLocation(id);
    const s = statSync(file, { bigint: true });
    if (s.size > 16 * 1024 * 1024) throw Error("HU 参考文件过大");
    revision = [file, s.size, s.ino, s.mtimeNs, s.ctimeNs].join("/");
    if (cached?.revision === revision) return cached;
    bytes = readFileSync(file);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw Error(
        `${source.name} 尚未安装本地数据；可切换到其他来源或进入独立翻后研究。`,
      );
    }
    throw error;
  }
  const data = dataSchema.parse(JSON.parse(bytes.toString("utf8")));
  const expected =
    id === "hu-v1" ? ["Limp", "Raise(250)", "Fold"] : ["Raise(250)", "Fold"];
  if (
    JSON.stringify(data.nodes.root?.actions.map(enc)) !==
    JSON.stringify(expected)
  )
    throw Error("HU 候选根行动与所选树不符");
  const seen = new Set<string>();
  function walk(
    key: string,
    ranges: [Range, Range],
    actor: 0 | 1,
    previous?: z.infer<typeof actionSchema>,
    currentCbb = 100,
    incrementCbb = 100,
  ) {
    const n = data.nodes[key];
    if (
      !Object.hasOwn(data.nodes, key) ||
      !n ||
      seen.has(key) ||
      i(n.player) !== actor
    )
      throw Error("HU V1 行动树结构不一致");
    seen.add(key);
    const facingJam = previous?.kind === "all-in";
    if (
      new Set(n.actions.map((a) => a.id)).size !== n.actions.length ||
      new Set(n.actions.map(enc)).size !== n.actions.length
    )
      throw Error("HU V1 行动重复");
    if (
      facingJam &&
      (n.actions.length !== 2 ||
        !n.actions.some(
          (a) => a.kind === "call" && a.outcome === "all-in-runout",
        ) ||
        !n.actions.some((a) => a.kind === "fold"))
    )
      throw Error("HU V1 全下后只允许跟注或弃牌");
    for (const k of combos) {
      const w = ranges[actor][k] ?? 0;
      if (
        (n.parentActorWeights[k] ?? 0) !== w ||
        n.actions.reduce((s, a) => s + (a.weights[k] ?? 0), 0) !== w
      )
        throw Error("HU V1 到达权重不守恒");
    }
    for (const a of n.actions) {
      const limp = a.id === "limp";
      const freeCheck = previous?.id === "limp";
      const to =
        a.raiseToBb == null ? undefined : Math.round(a.raiseToBb * 100);
      // A big blind is 100 centibb regardless of stack. Only an explicit
      // all-in may be short. Its amount is unknown in this source.
      if (
        Boolean(a.next) === Boolean(a.outcome) ||
        (limp && (previous || a.kind !== "call" || !a.next)) ||
        (a.kind !== "raise" && a.raiseToBb != null) ||
        (a.kind === "raise" &&
          (!a.next ||
            to === undefined ||
            !Number.isSafeInteger(to) ||
            to / 100 !== a.raiseToBb ||
            to < currentCbb + incrementCbb)) ||
        (a.kind === "check" && (!freeCheck || a.outcome !== "flop")) ||
        (a.kind === "call" &&
          !limp &&
          (freeCheck ||
            a.outcome !== (facingJam ? "all-in-runout" : "flop"))) ||
        (a.kind === "all-in" && (a.raiseToBb != null || !a.next)) ||
        (a.kind === "fold" && (freeCheck || a.outcome !== "fold"))
      )
        throw Error("HU V1 行动与终点不一致");
      if (a.next) {
        const next = [...ranges] as [Range, Range];
        next[actor] = a.weights;
        walk(
          a.next,
          next,
          actor === 0 ? 1 : 0,
          a,
          to ?? currentCbb,
          to === undefined ? incrementCbb : to - currentCbb,
        );
      }
    }
  }
  walk(data.root, [universe, universe], 1);
  if (
    seen.size !== source.nodes ||
    Object.keys(data.nodes).length !== seen.size
  )
    throw Error("HU V1 节点清单不一致");
  const ref = {
    revision,
    data,
    identity: {
      id,
      name: source.name,
      sourceHash: data.sourceSha256,
      blueprintHash: createHash("sha256").update(bytes).digest("hex"),
      quality: "candidate" as const,
    },
  };
  refs.set(id, ref);
  return ref;
}
function locate(path: number[], id: CandidateId) {
  const { data, identity } = load(id);
  let node = data.nodes[data.root],
    status: PreflopStudyNode["status"] = "decision";
  const labels: string[] = [],
    ranges: [Range, Range] = [universe, universe];
  for (const index of path) {
    if (status !== "decision") throw Error("翻前路径已结束，不能继续行动");
    const a = node.actions[index];
    if (!a) throw Error("行动不在 HU V1 参考树中");
    labels.push(node.player + " " + human(a));
    ranges[i(node.player)] = a.weights;
    if (a.next) node = data.nodes[a.next];
    else
      status =
        a.outcome === "fold"
          ? "fold"
          : a.outcome === "flop"
            ? "flop"
            : "all-in";
  }
  return { node, status, labels, ranges, identity };
}
/** Card removal via inclusion/exclusion. Each factor remains separate for handoff. */
function marginal(own: Range, opp: Range) {
  let total = 0;
  const cardTotals = new Map<string, number>();
  for (const [k, w] of Object.entries(opp)) {
    total += w;
    for (const c of [k.slice(0, 2), k.slice(2)])
      cardTotals.set(c, (cardTotals.get(c) ?? 0) + w);
  }
  return combos.map((combo) => ({
    combo,
    own: own[combo] ?? 0,
    mass:
      (own[combo] ?? 0) *
      (total -
        (cardTotals.get(combo.slice(0, 2)) ?? 0) -
        (cardTotals.get(combo.slice(2)) ?? 0) +
        (opp[combo] ?? 0)),
  }));
}
const nodeCache = new Map<string, PreflopStudyNode>();
export function queryHuV1(a: PreflopStudyQuery): PreflopStudyNode {
  const id = candidateId(a.dataset);
  if (a.scenario || a.board)
    throw Error("翻前查询只使用原树参数，牌面及手填参数仅用于翻牌交接");
  const key = JSON.stringify([
    id,
    load(id).identity.blueprintHash,
    a.path,
    a.player,
  ]);
  const cached = nodeCache.get(key);
  const page = (n: PreflopStudyNode) =>
    structuredClone({
      ...n,
      items: n.items.slice(a.offset, a.offset + a.limit),
      nextOffset: a.offset + a.limit < n.total ? a.offset + a.limit : null,
    });
  if (cached) return page(cached);
  const c = locate(a.path, id),
    actor = c.status === "decision" ? i(c.node.player) : null,
    player = a.player ?? actor ?? 0;
  const actions = c.status === "decision" ? c.node.actions.map(enc) : [];
  const masses = marginal(c.ranges[player], c.ranges[1 - player]),
    denominator = masses.reduce((s, v) => s + v.mass, 0);
  const rows = masses.map((v) => ({
    combo: v.combo,
    hand: comboHand(v.combo),
    conditionalProbability: denominator ? v.mass / denominator : null,
    allocation:
      actor === player && v.mass > 0
        ? c.node.actions.map((action) => (action.weights[v.combo] ?? 0) / v.own)
        : null,
    equity: null,
    evBb: null,
    actionEvBb: null,
    availability:
      v.own === 0
        ? "outside-input-range"
        : v.mass === 0
          ? "unreachable"
          : "available",
  }));
  const classMass = new Map<string, number>();
  for (const r of rows)
    classMass.set(
      r.hand,
      (classMass.get(r.hand) ?? 0) + (r.conditionalProbability ?? 0),
    );
  const result: PreflopStudyNode = {
    source: c.identity,
    path: [...a.path],
    labels: c.labels,
    actor,
    player,
    status: c.status,
    potBb: null,
    stackBb: null,
    investedBb: [],
    actions,
    frequencies: actions.map((action, j) => ({
      action,
      frequency:
        actor === player && denominator
          ? rows.reduce(
              (s, r) =>
                s + (r.conditionalProbability ?? 0) * (r.allocation?.[j] ?? 0),
              0,
            )
          : null,
    })),
    classes: classes.map((hand) => ({
      hand,
      probability: denominator ? (classMass.get(hand) ?? 0) : null,
    })),
    items: rows,
    total: rows.length,
    nextOffset: null,
    rangeMass: c.ranges.map(
      (range) => Object.values(range).reduce((s, v) => s + v, 0) / 10000,
    ) as [number, number],
  };
  if (nodeCache.size >= 24) nodeCache.delete(nodeCache.keys().next().value!);
  nodeCache.set(key, result);
  return page(result);
}
export function handoffHuV1(a: PreflopStudyQuery): PreflopStudyHandoff {
  const c = locate(a.path, candidateId(a.dataset));
  if (c.status !== "flop")
    throw Error("只有普通翻牌入口可交接；弃牌或全下不创建翻后研究");
  if (
    !a.board ||
    a.board.length !== 3 ||
    new Set(a.board).size !== 3 ||
    a.board.some((b) => !card.test(b))
  )
    throw Error("请选择三张不同的公开牌");
  if (!a.scenario)
    throw Error("来源未提供盲注及筹码配置，请自行填写翻牌底池和有效后手");
  const dead = new Set(a.board);
  const ranges = c.ranges.map((r) =>
    Object.fromEntries(
      Object.entries(r).filter(
        ([k]) => !dead.has(k.slice(0, 2)) && !dead.has(k.slice(2)),
      ),
    ),
  ) as [Range, Range];
  if (!marginal(...ranges).some((v) => v.mass > 0))
    throw Error("选定牌面下没有双方兼容范围");
  return {
    name: c.identity.name + " → " + a.board.join(" "),
    board: a.board,
    pot: Math.round(a.scenario.potBb * 100),
    stack: Math.round(a.scenario.stackBb * 100),
    ranges,
    source: { ...c.identity },
    path: [...a.path],
    note:
      c.identity.name +
      "：整理候选范围；底池和有效后手由用户填写，源配置未核验。翻后使用双方范围独立求解。",
  };
}
