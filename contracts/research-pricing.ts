import { z } from "zod";

// Prices are supplied locally per million tokens. The UI never infers a
// provider tariff from a model name or transmits these settings to it.
const currency = z.enum(["CNY", "USD", "EUR"]);
const rate = z.number().finite().nonnegative().max(1e7);
export const tokenPrices = z.strictObject({
  currency,
  input: rate.positive(),
  cached: rate.optional(),
  output: rate.positive(),
});
export type TokenPrices = z.infer<typeof tokenPrices>;
export const estimatedCost = z
  .strictObject({
    currency,
    low: z.number().nonnegative(),
    high: z.number().nonnegative(),
  })
  .refine((v) => v.high >= v.low);
export type EstimatedCost = z.infer<typeof estimatedCost>;

export interface ReportedUsage {
  input: number | null;
  completion: number | null;
  reasoning: number | null;
  cacheHit?: number | null;
  cacheMiss?: number | null;
}

// Input includes cached prompt tokens. Completion already includes reasoning.
// Count each token once. A malformed cache split never changes the total.
export function cacheBreakdown(usage?: ReportedUsage) {
  if (usage?.input == null) return;
  const { input, cacheHit, cacheMiss } = usage;
  if (cacheHit == null && cacheMiss == null) return;
  const hit = cacheHit ?? input - cacheMiss!;
  const miss = cacheMiss ?? input - hit;
  if (
    !Number.isSafeInteger(hit) ||
    !Number.isSafeInteger(miss) ||
    hit < 0 ||
    miss < 0 ||
    hit + miss !== input
  )
    return;
  return { hit, miss };
}

export function meteredUsage(
  log: readonly (ReportedUsage | undefined)[],
  prices?: TokenPrices,
) {
  let hit = 0,
    miss = 0,
    unknown = 0,
    output = 0,
    reported = 0;
  let complete = log.length > 0;
  for (const u of log) {
    const cache = cacheBreakdown(u);
    if (cache) {
      hit += cache.hit;
      miss += cache.miss;
    } else {
      complete = false;
      unknown += u?.input ?? 0;
    }
    if (u?.input == null || u.completion == null) continue;
    output += u.completion;
    reported++;
  }
  let cost: EstimatedCost | null = null;
  if (prices && reported > 0 && reported === log.length) {
    const {
      input: normal,
      cached = normal,
      output: generated,
      currency,
    } = prices;
    const fixed = hit * cached + miss * normal + output * generated;
    const bound = (price: number) =>
      Number(((fixed + unknown * price) / 1e6).toPrecision(13));
    cost = {
      currency,
      low: bound(Math.min(cached, normal)),
      high: bound(Math.max(cached, normal)),
    };
  }
  return {
    usageReports: reported,
    cacheHitTokens: complete ? hit : null,
    cacheMissTokens: complete ? miss : null,
    ...(prices ? { estimatedCost: cost } : {}),
  };
}
