import { z } from "zod";
import { storageTargetIntent } from "./solver/storage-target.ts";
import {
  encodeCpuMenu,
  cpuMenuSizeLimit,
  cpuRaiseCapLimit,
  cpuPotPctMax,
} from "./solver/cpu-menu.ts";
const pct = z.number().min(0).max(100);
const amount = z.number().positive().max(100000);
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const combo = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
const openingMenu = z.strictObject({
  oopBetsPct: z
    .array(z.number().positive().max(cpuPotPctMax))
    .max(cpuMenuSizeLimit),
  ipBetsPct: z
    .array(z.number().positive().max(cpuPotPctMax))
    .max(cpuMenuSizeLimit),
  raiseCap: z.number().int().min(0).max(cpuRaiseCapLimit),
});
const raiseTokens = z
  .array(z.string().regex(/^(?:jam|[0-9]+(?:[.][0-9]{1,4})?(?:%|x))$/))
  .max(cpuMenuSizeLimit)
  .describe(
    "Per acting seat: % of pot after calling (increment), x opponent street investment (raise-to), or jam. [] means no raises.",
  );
const sharedMenu = openingMenu.extend({ raises: raiseTokens });
const splitMenu = openingMenu.extend({
  oopRaises: raiseTokens,
  ipRaises: raiseTokens,
});
export type ResearchStreet =
  | z.infer<typeof sharedMenu>
  | z.infer<typeof splitMenu>;
export function seatRaises(
  menu: ResearchStreet,
): readonly [string[], string[]] {
  return "raises" in menu
    ? [menu.raises, menu.raises]
    : [menu.oopRaises, menu.ipRaises];
}
// Keep both alternatives strict: a shared menu must never mask a conflicting seat override.
const menu = z.union([sharedMenu, splitMenu]);
export function researchMenuError(menu: ResearchStreet): string | undefined {
  const raises = seatRaises(menu);
  if (
    !Number.isInteger(menu.raiseCap) ||
    menu.raiseCap < 0 ||
    menu.raiseCap > cpuRaiseCapLimit ||
    menu.raiseCap > 0 !== raises.some((items) => items.length > 0)
  )
    return "请填写加注尺度，或将加注上限设为 0 并清空尺度。";
  if (menu.raiseCap && !menu.oopBetsPct.length && !menu.ipBetsPct.length)
    return "双方都不下注时请关闭加注。";
  for (const [index, bets] of [menu.oopBetsPct, menu.ipBetsPct].entries()) {
    const label = index === 0 ? "OOP" : "IP";
    try {
      encodeCpuMenu(bets.map((n) => n + "%").join(","), false);
    } catch (e) {
      return label + " 下注：" + (e instanceof Error ? e.message : String(e));
    }
    try {
      encodeCpuMenu(raises[index].join(","), true);
    } catch (e) {
      return label + " 加注：" + (e instanceof Error ? e.message : String(e));
    }
  }
}
const explicitRange = z.string().min(1).max(60000);
const hands = z
  .string()
  .min(1)
  .max(8192)
  .regex(/^[^:]+$/);
const label = z.string().trim().min(1).max(32);
const mix = { pct, rivalPct: pct.optional() };
const step = z.strictObject({
  target: label,
  rival: label.optional(),
  ...mix,
  groups: z
    .array(z.strictObject({ hands, ...mix }))
    .max(64)
    .optional(),
});
const lineSeat = z.strictObject({
  base: z.union([explicitRange, z.strictObject({ topPct: pct })]),
  overrides: z.array(z.strictObject({ hands, pct })).max(64).optional(),
  steps: z.array(step).max(8).optional(),
  trace: z.array(combo).max(16).optional(),
});
export type LineSeat = z.infer<typeof lineSeat>;

const topBands = {
  openPct: pct,
  threeBetTopPct: pct,
  threeBetMixPct: pct,
  fourBetTopPct: pct,
  fourBetMixPct: pct,
};
const ranges = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("line"), oop: lineSeat, ip: lineSeat }),
  z.strictObject({
    kind: z.literal("explicit"),
    oop: explicitRange,
    ip: explicitRange,
  }),
  z.strictObject({
    kind: z.literal("threeBet"),
    openPct: pct,
    threeBetTopPct: pct,
    threeBetMixPct: pct,
    callPct: pct,
    callBasis: z.enum(["open", "all"]),
    fourBetTopPct: pct,
    fourBetMixPct: pct,
  }),
  z.strictObject({
    kind: z.literal("threeBetBands"),
    ...topBands,
    continueTopPct: pct.describe(
      "IP 全部跟注及4bet合计的前X%分位，分母1326。逐组合扣除4bet后，余量全部跟注。",
    ),
  }),
]);
export const spot = z.strictObject({
  board: card.array().min(3).max(5),
  ranges,
  hero: z
    .strictObject({
      seat: z.union([z.literal(0), z.literal(1)]),
      combo,
    })
    .optional(),
});
export const solvePlan = spot.extend({
  kind: z.literal("solve"),
  name: z.string().trim().min(1).max(80),
  potBb: amount,
  stackBb: amount,
  streets: z.array(menu).min(1).max(3),
  mode: z.enum(["standard", "compact", "full"]),
  bits: z.union([z.literal(16), z.literal(32)]),
  threads: z.number().int().min(1).max(32),
  rounds: z.number().int().min(1).max(1000),
  maxSeconds: z.number().int().min(1).max(600),
  targetPctPot: z.number().min(0).max(100),
  audit: z.boolean(),
  // Optional ONLY to decode old immutable journal records/checksums.
  targetIntent: storageTargetIntent.optional(),
});
export const policySolvePlan = solvePlan.extend({
  mode:z.literal("compact"),
  audit:z.literal(false),
  targetIntent:z.strictObject({
    profile:z.literal("policy-lossless-1"),
    audit:z.enum(["writer-and-index","independent-full"]),
    qualityAudit:z.literal(false),
  }),
});
export type SolvePlan = z.infer<typeof solvePlan>;
export type Spot = z.infer<typeof spot>;
