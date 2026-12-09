import { z } from "zod";
import { pathKey } from "./preflop-ranges.ts";

const card = "[2-9TJQKA][cdhs]";
export const comboSchema = z.string().regex(new RegExp(`^(?:${card}){2}$`));
export const strategyActionSchema = z
  .object({
    position: z.enum(["BB", "BTN/SB"]),
    kind: z.enum(["fold", "check", "call", "raise"]),
    amount: z.number().int().positive().max(10000).optional(),
  })
  .strict()
  .refine(
    (a) => (a.kind === "raise") === (a.amount !== undefined),
    "只有raise-to动作需要精确金额",
  );
const weights = z.record(comboSchema, z.number().finite().min(0).max(1));
const nodeSchema = z
  .object({
    path: z.array(strategyActionSchema).max(30),
    actor: z.enum(["BB", "BTN/SB"]),
    actions: z.array(strategyActionSchema).min(1).max(12),
    rows: z.record(
      comboSchema,
      z
        .object({
          frequencies: z
            .array(z.number().finite().min(0).max(1))
            .min(1)
            .max(12),
          actionEvBb: z.array(z.number().finite()).min(1).max(12).optional(),
        })
        .strict(),
    ),
    continuation: z.string().min(1).max(1000),
    validation: z
      .object({
        status: z.enum([
          "qualified",
          "low-reach",
          "not-converged",
          "unavailable",
        ]),
        branchProbability: z.number().finite().min(0).max(1),
        minHistoryFrequency: z.number().finite().min(0).max(1),
      })
      .strict()
      .optional(),
  })
  .strict();
export const strategyPackSchema = z
  .object({
    schema: z.enum([
      "riverline-strategy/1",
      "riverline-strategy/2",
      "riverline-strategy/3",
    ]),
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    version: z.string().min(1).max(100),
    name: z.string().min(1).max(160),
    source: z
      .object({
        kind: z.enum(["solver-export", "published-data", "synthetic-test"]),
        url: z.string().url(),
        originalSha256: z.string().regex(/^[a-f0-9]{64}$/),
        producer: z.string().min(1).max(300),
        settings: z.string().min(1).max(4000),
        quality: z.string().min(1).max(2000),
        credit: z.string().min(1).max(500),
        localUseBasis: z.string().min(1).max(2000),
        model: z
          .object({
            kind: z.literal("approximate-leafnet-class-model"),
            solverCommit: z.string().regex(/^[a-f0-9]{40}$/),
            modelSha256: z.string().regex(/^[a-f0-9]{64}$/),
            equitySha256: z.string().regex(/^[a-f0-9]{64}$/),
            exporterSha256: z.string().regex(/^[a-f0-9]{64}$/),
            realizationSha256: z.string().regex(/^[a-f0-9]{64}$/),
            iterations: z.number().int().positive(),
            bestResponseGapBb: z.number().finite().nonnegative(),
            targetGapBb: z.number().finite().positive(),
            leafDriftPotFraction: z.number().finite().nonnegative(),
            maxLeafDriftPotFraction: z.number().finite().positive(),
            leafTotalPin: z.literal("exact-dealt"),
            zeroSumResidualBb: z.number().finite().nonnegative(),
            maxZeroSumResidualBb: z.number().finite().positive(),
          })
          .strict()
          .optional(),
      })
      .strict(),
    rules: z
      .object({
        players: z.literal(2),
        stackCentibb: z.union([
          z.literal(10000),
          z.literal(5000),
          z.literal(3000),
          z.literal(2000),
        ]),
        smallBlind: z.literal(50),
        bigBlind: z.literal(100),
        ante: z.literal(0),
        rake: z.literal("none"),
        objective: z.literal("chipEV"),
      })
      .strict(),
    metric: z
      .object({
        unit: z.literal("bb"),
        origin: z.literal("current-node"),
        invested: z.literal("sunk"),
      })
      .strict(),
    rootRanges: z.tuple([weights, weights]), // BB, BTN/SB; joint mass conditioned on card compatibility.
    nodes: z.array(nodeSchema).min(1).max(500),
  })
  .strict()
  .superRefine((pack, context) => {
    if (pack.schema === "riverline-strategy/3") {
      if (!pack.source.model || pack.nodes.some((n) => !n.validation))
        context.addIssue({
          code: "custom",
          message: "v3策略包必须记录模型和逐节点质量",
        });
      for (const node of pack.nodes) {
        if (
          node.validation?.status === "qualified" &&
          (node.validation.branchProbability < 1e-4 ||
            node.validation.minHistoryFrequency < 0.001)
        )
          context.addIssue({
            code: "custom",
            message: "罕见路径不能标为质量合格",
          });
      }
    }
    if (
      pack.schema === "riverline-strategy/1" &&
      pack.rules.stackCentibb !== 10000
    )
      context.addIssue({
        code: "custom",
        path: ["rules", "stackCentibb"],
        message: "v1策略包保持100BB原义",
      });
  });
export type StrategyPack = z.infer<typeof strategyPackSchema>;
export function canonicalCombo(combo: string) {
  const cards = [combo.slice(0, 2), combo.slice(2)];
  if (cards[0] === cards[1]) throw Error("重复私牌");
  return cards.sort().join("");
}
export function validateStrategyPack(raw: unknown): StrategyPack {
  const pack = strategyPackSchema.parse(raw);
  const normalize = <T>(rows: Record<string, T>) => {
    const out: Record<string, T> = {};
    if (Object.keys(rows).length > 1326) throw Error("组合超过1326");
    for (const [c, row] of Object.entries(rows)) {
      const key = canonicalCombo(c);
      if (key in out) throw Error("正反序重复组合");
      out[key] = row;
    }
    return out;
  };
  pack.rootRanges = pack.rootRanges.map(
    normalize,
  ) as StrategyPack["rootRanges"];
  for (const r of pack.rootRanges)
    if (!Object.values(r).some((w) => w > 0)) throw Error("根范围为空");
  const seen = new Set<string>();
  for (const node of pack.nodes) {
    if (
      [...node.path, ...node.actions].some(
        (a) => a.amount !== undefined && a.amount > pack.rules.stackCentibb,
      )
    )
      throw Error("raise-to金额超过策略包起始筹码");
    const key = pathKey(node.path);
    if (seen.has(key)) throw Error("重复节点路径");
    seen.add(key);
    if (node.actions.some((a) => a.position !== node.actor))
      throw Error("行动者不匹配");
    if (
      new Set(node.actions.map((a) => pathKey([a]))).size !==
      node.actions.length
    )
      throw Error("重复候选行动");
    node.rows = normalize(node.rows);
    for (const row of Object.values(node.rows)) {
      if (
        row.frequencies.length !== node.actions.length ||
        Math.abs(row.frequencies.reduce((a, b) => a + b, 0) - 1) > 1e-6
      )
        throw Error("行动频率维度或概率和错误");
      if (row.actionEvBb && row.actionEvBb.length !== node.actions.length)
        throw Error("行动EV维度错误");
      const fold = node.actions.findIndex((a) => a.kind === "fold");
      if (row.actionEvBb && fold >= 0 && Math.abs(row.actionEvBb[fold]) > 1e-6)
        throw Error("当前节点沉没成本原点的弃牌EV应为0，请核对原始数据口径");
    }
  }
  return pack;
}
