import type { RangeDistributionRow } from "./range-distribution";

/** Equity buckets weight original reaching combos, not raw combo counts. */
export function equityStrategyBuckets(
  rows: RangeDistributionRow[],
  count: number,
) {
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw new RangeError("invalid equity bucket count");
  const groups = Array.from(
    { length: count },
    () => [] as RangeDistributionRow[],
  );
  let total = 0;
  let known = 0;
  let missingWeight = false;
  for (const row of rows) {
    const weight = row.conditionalProbability;
    if (weight === null || !Number.isFinite(weight) || weight < 0) {
      missingWeight = true;
      continue;
    }
    if (!weight) continue;
    total += weight;
    if (
      row.equity === null ||
      !Number.isFinite(row.equity) ||
      row.equity < 0 ||
      row.equity > 1
    )
      continue;
    known += weight;
    groups[Math.min(count - 1, Math.floor(count * row.equity))].push(row);
  }
  return { groups, total: missingWeight ? null : total, known };
}
