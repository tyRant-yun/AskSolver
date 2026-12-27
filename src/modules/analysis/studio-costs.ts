import { z } from "zod";
import { tableSeats, type TableFormat } from "./preflop-table-context.ts";
import { centibb } from "./river-tree-draft.ts";
import type { Spot } from "./studio-scenario.ts";

const amount = z.string().max(20);
export const costSchema = z.discriminatedUnion("rake", [
  z.strictObject({ ante: amount, rake: z.literal("none") }),
  z.strictObject({
    ante: amount,
    rake: z.literal("percent"),
    rate: amount,
    cap: amount,
    threshold: amount,
  }),
  z.strictObject({
    ante: amount,
    rake: z.literal("fixed"),
    fixed: amount,
    threshold: amount,
  }),
]);
export type CostForm = z.infer<typeof costSchema>;
export type Charges = {
  anteCbb: number;
  totalAnteCbb: number;
  rateBps: number;
  capCbb: number;
  fixedCbb: number;
  thresholdCbb: number;
};
export type CostReport = Charges & {
  checkdownFeeCbb: number;
  netCbb: number;
};

function value(raw: string, min = 0, max = 1_000_000) {
  try {
    const x = centibb(raw.startsWith(".") ? "0" + raw : raw);
    if (x >= min && x <= max) return x;
  } catch {
    /* translate invalid amounts at the boundary */
  }
  throw Error("range-cost-input");
}

export function charges(
  table: TableFormat,
  costs?: CostForm,
): Charges | undefined {
  if (!costs) return;
  if (!costSchema.safeParse(costs).success) throw Error("range-cost-input");
  const anteCbb = value(costs.ante);
  if (!anteCbb && costs.rake === "none") return;
  return {
    anteCbb,
    totalAnteCbb: anteCbb * tableSeats[table].length,
    rateBps: costs.rake === "percent" ? value(costs.rate, 1, 10_000) : 0,
    capCbb: costs.rake === "percent" ? value(costs.cap, 1) : 0,
    fixedCbb: costs.rake === "fixed" ? value(costs.fixed, 1) : 0,
    thresholdCbb: costs.rake === "none" ? 0 : value(costs.threshold),
  };
}

/** No flop, no drop. Pay once from a contested final pot. Floor the
 * percentage to a whole cbb before applying the cap. Never deduct from
 * the gross starting pot used for later bet sizes. */
export function checkdownFee(costs: Charges | undefined, gross: number) {
  if (!costs || gross < costs.thresholdCbb) return 0;
  const fee =
    costs.fixedCbb ||
    Math.min(costs.capCbb, Math.floor((gross * costs.rateBps) / 10_000));
  if (fee >= gross) throw Error("range-cost-pot");
  return fee;
}

export function addCosts(
  raw: Spot,
  costs?: Charges,
): { spot: Spot; costs?: CostReport } {
  if (!costs) return { spot: raw };
  const potCbb = raw.potCbb + costs.totalAnteCbb;
  const stackCbb = raw.stackCbb - costs.anteCbb;
  if (stackCbb <= 0) throw Error("range-scenario-all-in");
  if (potCbb > 1_000_000) throw Error("range-scenario-pot");
  const checkdownFeeCbb = checkdownFee(costs, potCbb);
  return {
    spot: { ...raw, potCbb, stackCbb },
    costs: { ...costs, checkdownFeeCbb, netCbb: potCbb - checkdownFeeCbb },
  };
}

export function projectionLabel(spot: Spot, costs: Charges) {
  const rake = costs.fixedCbb
    ? "fixed " + costs.fixedCbb / 100
    : costs.rateBps
      ? costs.rateBps / 100 + "% cap " + costs.capCbb / 100
      : "none";
  return (
    "Unraked copy · " +
    spot.line +
    " · ante " +
    costs.anteCbb / 100 +
    " each · rake " +
    rake +
    (costs.thresholdCbb ? " from " + costs.thresholdCbb / 100 : "") +
    " bb"
  );
}
