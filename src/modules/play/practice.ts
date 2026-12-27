import { z } from "zod";
import { menuBudget } from "./river-menu.ts";
import { raiseBudget } from "./river-targets.ts";
import {
  experimentKey,
  frozenExperiment,
  type ExperimentRef,
  type ExperimentImpact,
} from "./practice-experiment.ts";
import { historySchemas, historyTools } from "./history-record.ts";
import { drillSchemas, drillTools } from "./practice-drills.ts";
import { baseInput } from "../analysis/domain.ts";
import type { WorkbenchQuality } from "../../../contracts/study-quality.ts";

const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const combo = z
  .string()
  .regex(/^(?:[2-9TJQKA][cdhs]){2}$/)
  .refine((c) => c.slice(0, 2) !== c.slice(2), "同一张牌不能重复");
const range = z
  .record(combo, z.number().finite().min(0).max(1))
  .refine((r) => Object.keys(r).length <= 1326, "范围组合超过 1326");
const seat = z.union([z.literal(0), z.literal(1)]);
const chips = z.number().int().positive().max(20000);
const fraction = z.number().min(0.1).max(2);
const snapshot = z
  .string()
  .min(1)
  .max(512 * 1024);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const seed = z.string().trim().min(1).max(80);
const decision = z.number().int().min(0).max(299);
const write = baseInput.required({ requestId: true, expectedRevision: true });
const handId = z.string().uuid();

export const practiceBoard = z
  .array(card)
  .min(3)
  .max(5)
  .refine((v) => new Set(v).size === v.length, "公共牌重复");
const boardChoice = z.union([practiceBoard, z.literal("random")]);
export const practiceRanges = z.strictObject({
  board: practiceBoard,
  potCbb: z.number().int().positive().max(2_000_000),
  stacksCbb: z.tuple([chips, chips]),
  ranges: z.tuple([range, range]),
  betPotFractions: z.tuple([fraction, fraction, fraction]).optional(),
});
export const practiceStudy = z.strictObject({
  studyId: digest,
  gameId: digest,
  contextId: digest,
  policySha256: digest,
  sourceKind: z.enum(["cpu-physical-average/2", "resident-policy/1"]),
  inputSha256: digest.optional(),
  rounds: z.number().int().nonnegative().optional(),
});
export const practiceRoot = practiceRanges.extend({
  minBetCbb: chips,
  randomFlop: z.literal(true).optional(),
  study: practiceStudy.optional(),
  rangeSnapshot: snapshot.optional(),
});
const opponent = z.enum([
  "balanced",
  "tight",
  "loose",
  "aggressive",
  "custom",
  "pool",
  "teacher",
  "policy",
]);
const pct = z.number().min(0).max(100);
export const practiceTuning = z.discriminatedUnion("kind", [
  z
    .strictObject({
      kind: z.literal("balanced"),
      search: z.boolean(),
      raises: z.literal(true).optional(),
      menu: z
        .strictObject({
          extraBetBps: z.int().min(1000).max(20000),
          raiseBps: z.int().min(1000).max(20000),
          regularRaises: z.int().min(0).max(3),
        })
        .optional(),
    })
    .refine((v) => !(v.raises && v.menu), "请只选择一套河牌菜单")
    .refine((v) => (!v.raises && !v.menu) || v.search, "请先启用河牌搜索"),
  z
    .strictObject({
      kind: z.literal("custom"),
      betPct: pct,
      foldPct: pct,
      raisePct: pct,
    })
    .refine(
      (x) => x.foldPct + x.raisePct <= 100,
      "弃牌与加注频率之和不能超过 100%",
    ),
  z.strictObject({
    kind: z.literal("teacher"),
    street: z.int().min(1).max(3),
    target: z.enum(["pressure", "raise"]),
  }),
  z.strictObject({ kind: z.literal("pool"), reductionPct: pct }),
]);
export type PracticeTuning = z.infer<typeof practiceTuning>;
export const practiceSearch = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("used"),
    priceCbb: chips,
    rounds: z.int().positive().max(1024).multipleOf(16),
  }),
  z.strictObject({
    status: z.literal("raises"),
    targetsCbb: z
      .array(chips)
      .min(2)
      .max(raiseBudget.maxPrices)
      .refine((a) => a.every((v, i) => i === 0 || v > a[i - 1])),
    fraction,
    rounds: z.int().positive().max(raiseBudget.maxRounds).multipleOf(16),
  }),
  z.strictObject({
    status: z.literal("menu"),
    fraction,
    effectiveCbb: chips,
    targetsCbb: z
      .array(chips)
      .max(3)
      .refine((a) => a.every((v, i) => i === 0 || v > a[i - 1])),
    added: z
      .array(
        z.strictObject({
          step: z
            .int()
            .nonnegative()
            .max(menuBudget.maxPrefix - 1),
          toCbb: chips,
          effectiveCbb: chips,
        }),
      )
      .max(menuBudget.maxPrefix),
    nodeCount: z.int().positive().max(menuBudget.maxNodes),
    rounds: z.int().positive().max(menuBudget.maxRounds).multipleOf(8),
  }),
  z.strictObject({
    status: z.literal("v2"),
    reason: z.enum(["price", "deeper", "menu", "stacks", "depth"]),
  }),
]);
export type PracticeSearch = z.infer<typeof practiceSearch>;
export const practiceMethod = z.enum([
  "sweep",
  "fixed",
  "river",
  "local",
  "equity",
  "showdown",
  "style",
  "drill",
  "archive",
  "experiment",
]);
export type PracticeMethod = z.infer<typeof practiceMethod>;
export function matchesOpponent(
  opponent: PracticeOpponent,
  tuning?: PracticeTuning,
) {
  return tuning ? tuning.kind === opponent : opponent !== "custom";
}
export function matchesMethod(
  p: {
    opponent: PracticeOpponent;
    tuning?: PracticeTuning;
    switchedAt?: number;
    experiment?: unknown;
  },
  d: {
    sequence: number;
    requested: string;
    executed: string;
    method?: PracticeMethod;
    search?: PracticeSearch;
  },
  street?: number,
) {
  const style =
    p.switchedAt !== undefined && d.sequence >= p.switchedAt
      ? "balanced"
      : p.experiment
        ? "experiment"
        : p.opponent;
  const prefix = "hu-practice/" + style + "/";
  if (d.requested !== d.executed) return false;
  if (
    style === "balanced" &&
    p.tuning?.kind === "balanced" &&
    p.tuning.search
  ) {
    const { menu, raises: multi } = p.tuning;
    if (d.requested !== prefix + (menu ? "5" : multi ? "4" : "3") || !d.method)
      return false;
    if (street !== 3) return d.search === undefined && d.method === "equity";
    if (!d.search || !practiceSearch.safeParse(d.search).success) return false;
    if (d.search.status === "menu") return !!menu && d.method === "sweep";
    if (menu)
      return (
        d.search.status === "v2" &&
        ["depth", "menu"].includes(d.search.reason) &&
        ["river", "local", "equity", "showdown"].includes(d.method)
      );
    if (d.search.status === "raises") return !!multi && d.method === "sweep";
    if (d.search.status === "used") return d.method === "sweep";
    if (
      multi
        ? d.search.reason === "deeper"
        : ["stacks", "depth"].includes(d.search.reason)
    )
      return false;
    return ["river", "local", "equity", "showdown"].includes(d.method);
  }
  if (d.search !== undefined) return false;
  if (d.requested === prefix + "1")
    return (
      d.method === undefined &&
      ["policy", "balanced", "tight", "aggressive"].includes(style)
    );
  if (d.requested !== prefix + "2" || !d.method) return false;
  if (style === "balanced")
    return ["river", "local", "equity", "showdown"].includes(d.method);
  if (style === "policy") return d.method === "archive";
  if (style === "experiment")
    return d.method === "archive" || d.method === "experiment";
  if (style === "custom") return d.method === "fixed";
  if (style === "teacher") return d.method === "drill";
  return d.method === "style";
}

export const practiceStart = write
  .extend({
    source: z.discriminatedUnion("kind", [
      practiceRanges.extend({ kind: z.literal("ranges"), board: boardChoice }),
      z.strictObject({
        kind: z.literal("snapshot"),
        board: boardChoice,
        snapshot,
        betPotFractions: practiceRanges.shape.betPotFractions,
      }),
      z.strictObject({
        kind: z.literal("study"),
        studyId: digest,
        experiment: experimentKey.optional(),
      }),
    ]),
    hero: z.union([seat, z.literal("random")]).default("random"),
    heroCombo: combo.optional(),
    seed: seed.optional(),
    opponent: opponent.optional(),
    tuning: practiceTuning.optional(),
  })
  .strict();
const review = baseInput
  .extend({ handId, decision, cancellationId: z.string().uuid().optional() })
  .strict();
export const practiceSchemas = {
  ...historySchemas,
  ...drillSchemas,
  game_practice_studies: baseInput
    .extend({
      offset: z.number().int().nonnegative().default(0),
      limit: z.number().int().min(1).max(100).default(25),
    })
    .strict(),
  game_practice_preview: baseInput
    .extend({ studyId: digest, experimentJobId: z.string().uuid().optional() })
    .strict(),
  game_practice_snapshot: baseInput.extend({ handId }).strict(),
  game_practice_repeat: write
    .extend({
      handId,
      mode: z.enum(["decision", "fresh", "swap"]),
      decision: decision.optional(),
    })
    .strict()
    .refine(
      (input) => (input.mode === "decision") === (input.decision !== undefined),
      "从本人决定开始时必须指定序号，随机发牌时不指定序号",
    ),
  game_practice_progress: baseInput.strict(),
  game_practice_profile: baseInput.strict(),
  game_practice_grade: review.required({
    requestId: true,
    expectedRevision: true,
  }),
  game_practice_reset: write
    .extend({ confirmation: z.literal("reset-practice-progress/1") })
    .strict(),
  game_practice_review: review.extend({
    includeValues: z.boolean().optional(),
  }),
  game_practice_teaching: review,
  game_practice_cancel: baseInput
    .extend({
      handId,
      cancellationId: z.string().uuid(),
      actionRevision: z.int().nonnegative().optional(),
    })
    .strict(),
  game_practice_start: practiceStart,
  game_practice_control: write
    .extend({
      handId,
      handRevision: z.number().int().nonnegative(),
      operation: z.enum(["stop", "resume", "restore", "approximate"]),
    })
    .strict(),
};
export const practiceTools: Record<keyof typeof practiceSchemas, string> = {
  ...historyTools,
  ...drillTools,
  game_practice_studies:
    "分页查看本地已有研究。候选仍须逐档预检，作答中拒绝读取",
  game_practice_preview:
    "只读核对双席范围、筹码、原档与质量。可用 experimentJobId 核对已完成的固定对手实验，禁止代填缺失条件",
  game_practice_snapshot:
    "读取已完局的 practice-snapshot/1，含双席物理组合、逐步价格与结算，不导出牌堆或种子",
  game_practice_repeat:
    "从本人某步带提示重练同手，或同范围随机发牌，可换边，原手只读保留",
  game_practice_profile:
    "读取本地 player-profile/1，观察、评分、频率偏差与样本覆盖分列，作答期间不可用",
  game_practice_progress:
    "查看本机本人可核对决策的样本与练习重点，仅完局后可用",
  game_practice_grade:
    "按原记录复盘本人的一步，合格且未重复的本地决定计入学习进度。不可指定评分",
  game_practice_reset:
    "经用户明确确认后清除本工作区全部练习进度，保留牌局、研究和复盘能力",
  game_practice_review:
    "完局后查看 practice-review/1 的物理行动、策略频率与 EV。includeValues=false 只查策略，不发起估值",
  game_practice_teaching:
    "仅按明确选择讲解本人已完成的决定，不返回其他人底牌或未来牌",
  game_practice_cancel:
    "取消同一手牌和令牌的按需复盘。若带 actionRevision，cancellationId 必须是该版本进行中的无档练习 game_act 的 UUID requestId，取消成功不提交双方行动，重试须新 requestId",
  game_practice_start:
    "按双席范围或研究 SHA 创建翻后单挑，0=OOP、1=IP，100 cbb=1 bb。无档 balanced 可显式传 tuning={kind:balanced,search:true} 开启单价全下河牌搜索，加 raises:true 可选同后手单一尺度至多四次加注，或加 menu:{extraBetBps:3300,raiseBps:7500,regularRaises:1} 多价搜索，支持不等后手与本街实价重算，超出菜单能力显式回到 v2。仅指定研究可选已核实 experiment 的 jobId、evidenceSha256，固定对席，不评分",
  game_practice_control:
    "结束并保留原记录，重试同档、明确恢复本手原档或明确切换为近似对手",
};

export const practiceSession = z.strictObject({
  version: z.literal("practice-hand/1"),
  root: practiceRoot,
  rootHash: digest,
  hero: seat,
  heroCombo: combo.optional(),
  opponent,
  tuning: practiceTuning.optional(),
  experiment: frozenExperiment.optional(),
  seed,
  profileHash: digest,
  pause: z
    .enum(["off-tree", "unavailable", "unreachable", "mismatch"])
    .optional(),
  switchedAt: decision.optional(),
  sizesCbb: z.array(chips).max(128).optional(),
  repeat: z.strictObject({ handId, from: decision }).optional(),
});

export type PracticeSeat = z.infer<typeof seat>;
export type PracticeRoot = z.infer<typeof practiceRoot>;
export type PracticeSession = z.infer<typeof practiceSession>;
export type PracticeStart = z.infer<typeof practiceStart>;
export type PracticeOpponent = z.infer<typeof opponent>;
export type PracticeStudy = z.infer<typeof practiceStudy>;
export type PracticeSource = PracticeStart["source"];
export type PracticeQuality = WorkbenchQuality;
export type PracticeStudyPage = {
  offset: number;
  total: number;
  entries: {
    studyId: string;
    title: string;
    board: string[];
    gameId: string;
    supported: boolean;
  }[];
};
export type PracticeStudyPreview = {
  root: PracticeRoot;
  rootHash: string;
  quality: PracticeQuality;
  experiments?: true;
  models?: true;
  experiment?: ExperimentRef;
  changes?: ExperimentImpact[];
};
export type PracticeResult = {
  basis: "preflop" | "split";
  netCbb: [number, number];
  deadCbb: number | null;
  awardedCbb: number;
};
export type PracticeView = {
  result?: PracticeResult;
  experiment?: true;
  origin: "study" | "ranges" | "snapshot";
  opponent: PracticeOpponent;
  hero: PracticeSeat;
  randomFlop?: true;
  rootStreet: number;
  potCbb: number;
  stacksCbb: [number, number];
  minBetCbb: number;
  pause?: PracticeSession["pause"];
  canRestore?: boolean;
  switchedAt?: number;
  sizesCbb?: number[];
  riverChoicesCbb?: number[];
  repeatFrom?: number;
};
