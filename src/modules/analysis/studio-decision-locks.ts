import { z } from "zod";
import { handByCombo, type RangeWeights } from "../study/domain.ts";
import { sameMass, weightedCombos } from "./range-builder-model.ts";
import { validateWeights } from "./range-studio-calibration.ts";
import type { AutomaticTarget, ReactionSplit } from "./range-studio-profile.ts";

const percentage = z.number().min(0).max(100);
// Conditional percentages in [call, raise] order. An explicit [0,0] is a locked fold.
export const decisionLocksSchema = z.record(
  z.string().refine((c) => Object.hasOwn(handByCombo, c)),
  z.tuple([percentage, percentage]).refine(([c, r]) => c + r <= 100),
);
export type DecisionLocks = z.infer<typeof decisionLocksSchema>;
export const lineLocksSchema = z.strictObject({
  call: decisionLocksSchema.optional(),
  defend: decisionLocksSchema.optional(),
  last: decisionLocksSchema.optional(),
});
export type DecisionTargets = { call: AutomaticTarget; raise: AutomaticTarget };
type Masses = { call: number; raise: number };

export function lockBudget(parent: RangeWeights, locks: DecisionLocks) {
  validateWeights(parent);
  if (!decisionLocksSchema.safeParse(locks).success)
    throw Error("range-lock-invalid");
  const free = { ...parent },
    call: RangeWeights = {},
    raise: RangeWeights = {},
    source: RangeWeights = {};
  for (const [combo, [flat, aggressive]] of Object.entries(locks)) {
    const cap = parent[combo];
    if (!(cap > 0)) throw Error("range-lock-parent");
    delete free[combo];
    let c = (cap * flat) / 100,
      r = (cap * aggressive) / 100;
    // Compute the smaller share directly. Round the larger one inwards if
    // independent products would exceed a fractional parent by one ulp.
    if (flat + aggressive === 100 || c + r > cap) {
      if (flat < aggressive) r = cap - c;
      else c = cap - r;
      if (c + r > cap) {
        if (c < r) r *= 1 - Number.EPSILON;
        else c *= 1 - Number.EPSILON;
      }
    }
    if ((flat && !c) || (aggressive && !r) || c + r > cap)
      throw Error("range-lock-precision");
    if (c) call[combo] = c;
    if (r) raise[combo] = r;
    if (c + r) source[combo] = c + r;
  }
  return {
    free,
    call,
    raise,
    source,
    freeMass: weightedCombos(free),
    parentMass: weightedCombos(parent),
    minimum: { call: weightedCombos(call), raise: weightedCombos(raise) },
  };
}

export function lockLimits(
  budget: ReturnType<typeof lockBudget>,
  requested: Masses,
) {
  const { minimum, freeMass } = budget;
  return {
    call: [
      minimum.call,
      minimum.call +
        Math.max(0, freeMass - Math.max(0, requested.raise - minimum.raise)),
    ],
    raise: [
      minimum.raise,
      minimum.raise +
        Math.max(0, freeMass - Math.max(0, requested.call - minimum.call)),
    ],
  } as const;
}

export function allocateLocked<M extends string>(
  parent: RangeWeights,
  targets: DecisionTargets,
  locks: DecisionLocks,
  allocate: (
    free: RangeWeights,
    remaining: DecisionTargets,
  ) => ReactionSplit & { method: M },
): ReactionSplit & { method: M } {
  const budget = lockBudget(parent, locks);
  const { free, freeMass, parentMass, minimum } = budget;
  const desired = (t: AutomaticTarget) => {
    if (
      !["deck", "parent"].includes(t.basis) ||
      !Number.isFinite(t.percent) ||
      t.percent < 0 ||
      t.percent > 100
    )
      throw Error("profile-target-invalid");
    return ((t.basis === "deck" ? 1326 : parentMass) * t.percent) / 100;
  };
  const requested = {
    call: desired(targets.call),
    raise: desired(targets.raise),
  };
  const limits = lockLimits(budget, requested);
  const remaining = (key: keyof Masses): AutomaticTarget => {
    const [min, max] = limits[key];
    const amount = requested[key];
    if (
      (amount < min && !sameMass(amount, min)) ||
      (amount > max && !sameMass(amount, max, parentMass))
    )
      throw Error("range-lock-conflict");
    const residual = amount - minimum[key];
    // A nearly cancelled residual can only be zero if it is within
    // rounding error of a positive, already locked allocation.
    const percent =
      freeMass > 0 && residual > 0
        ? Math.min(100, (residual * 100) / freeMass)
        : 0;
    return { ...targets[key], basis: "parent", percent };
  };
  const left = { call: remaining("call"), raise: remaining("raise") };
  const split = allocate(free, left);
  const call = { ...split.call, ...budget.call };
  const raise = { ...split.raise, ...budget.raise };
  const source = { ...split.source, ...budget.source };
  const callMass = weightedCombos(call),
    raiseMass = weightedCombos(raise),
    sourceMass = weightedCombos(source);
  if (
    !sameMass(callMass, requested.call, parentMass) ||
    !sameMass(raiseMass, requested.raise, parentMass) ||
    !sameMass(callMass + raiseMass, sourceMass)
  )
    throw Error("profile-mass-invariant");
  return {
    ...split,
    call,
    raise,
    source,
    callMass,
    raiseMass,
    sourceMass,
    target: requested.raise,
    maximumRaise: split.maximumRaise + minimum.raise,
  };
}
