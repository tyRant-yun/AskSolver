import { handClasses, type RangeWeights } from "../study/domain.ts";
import {
  orderedHandClasses,
  sameMass,
  weightedCombos,
} from "./range-builder-model.ts";
import {
  allocateScoreMass,
  handMorphology,
  splitScoredMass,
  type HandCurve,
} from "./range-studio-calibration.ts";
import type { DecisionTargets } from "./studio-decision-locks.ts";
import type { ReactionSplit } from "./range-studio-profile.ts";
import type { StudioProfilePreferences } from "./studio-profile-settings.ts";

export type ResponsePrice = {
  invested: number;
  callTo: number;
  raiseTo?: number;
  stack: number;
  dead: number;
  minimum?: number;
  feeCbb?: number;
  oop: boolean;
};

// No reference observations are applied to these nodes. Rank strength and
// speculative hands against a call at the actor's real remaining price.
const rank = new Map(
  orderedHandClasses.map(({ label }, i) => [label, 1 - i / 168]),
);
export function responseTerms(price: ResponsePrice) {
  const { invested, callTo, raiseTo, dead, stack, oop } = price;
  if (
    ![invested, callTo, dead, stack].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    callTo <= invested ||
    callTo >= stack ||
    (raiseTo !== undefined &&
      (!Number.isSafeInteger(raiseTo) ||
        raiseTo < (price.minimum ?? 2 * callTo - invested) ||
        raiseTo >= stack))
  )
    throw Error("range-scenario-min-raise");
  const called = 2 * callTo + dead - (price.feeCbb ?? 0);
  if (called <= 0) throw Error("range-cost-pot");
  const odds = (callTo - invested) / called;
  const implied = Math.min(1, (stack - callTo) / (5 * called));
  const risk =
    raiseTo === undefined ? 0 : (raiseTo - invested) / (stack - invested);
  return { odds, implied, risk, oop };
}
export function responseCurves(price: ResponsePrice, polar: boolean) {
  const { odds, implied, risk, oop } = responseTerms(price);
  const onward: Record<string, HandCurve> = {},
    response: Record<string, HandCurve> = {};
  for (const { label } of handClasses) {
    const h = handMorphology(label);
    const top = rank.get(label)!;
    const strength = top * top * top;
    const play = h.suitedConnection + 0.55 * h.suited + 0.35 * h.pair;
    const equityRealization = play * (implied + 0.15) * (oop ? 0.78 : 1);
    const blocker = h.wheelAce + 0.28 * h.ace + 0.15 * h.suitedLowKing;
    const bluff = polar ? (1 - risk) * (1 + implied) * blocker : 0;
    const value = 7 * strength + 4 * h.valuePeak + 3 * h.pairRank;
    onward[label] = {
      score:
        (10 + 10 * odds) * strength +
        3 * h.valuePeak +
        equityRealization +
        0.8 * bluff,
      width: 0.7 + 0.55 * (1 - top),
    };
    response[label] = {
      score:
        value * (1 + risk * 0.25) + 2 * bluff - (polar ? 2.2 : 0) * h.midCall,
      width: 0.62 + 0.27 * (1 - top),
    };
  }
  return { onward, response };
}

export function priceResponse(
  parent: RangeWeights,
  price: ResponsePrice,
  targets: DecisionTargets,
  preferences: StudioProfilePreferences,
  curves?: ReturnType<typeof responseCurves>,
): ReactionSplit & { method: "profile" } {
  const mass = weightedCombos(parent);
  const target = (key: "call" | "raise") => {
    const { basis, percent } = targets[key];
    if (
      !["deck", "parent"].includes(basis) ||
      !Number.isFinite(percent) ||
      percent < 0 ||
      percent > 100
    )
      throw Error("profile-target-invalid");
    return ((basis === "parent" ? mass : 1326) * percent) / 100;
  };
  const call = target("call"),
    raise = target("raise"),
    total = call + raise;
  if (total > mass && !sameMass(total, mass))
    throw Error("profile-target-capacity");
  if (raise && !price.raiseTo) throw Error("range-scenario-amount");
  const { onward, response } =
    curves ?? responseCurves(price, targets.raise.shape === "polar");
  const source = allocateScoreMass(
    parent,
    call ? onward : response,
    total,
  ).weights;
  if (!call || !raise)
    return {
      method: "profile",
      call: call ? source : {},
      raise: raise ? source : {},
      source,
      callMass: call,
      raiseMass: raise,
      sourceMass: total,
      target: raise,
      maximumRaise: total,
    };
  const split = splitScoredMass({
    source,
    curves: response,
    basis: "source",
    percent: (100 * raise) / total,
    slowplayPct: preferences.premiumSlowplay ?? 20,
    individualSlowplay: preferences.individualSlowplay,
    overrides: preferences.reactionOverrides,
  });
  if (
    !sameMass(call, split.callMass, mass) ||
    !sameMass(raise, split.raiseMass, mass)
  )
    throw Error("profile-mass-invariant");
  return { ...split, method: "profile" };
}
