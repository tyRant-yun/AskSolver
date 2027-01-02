import { handByCombo, type RangeWeights } from "../study/domain.ts";
import { sameMass, weightedCombos } from "./range-builder-model.ts";
import { lockBudget, type DecisionLocks } from "./studio-decision-locks.ts";
import type { AutomaticTarget } from "./range-studio-profile.ts";

export const frontLabels = ["AA", "KK", "QQ", "AKs", "AKo"] as const;
export const isFrontHand = (label: string) =>
  frontLabels.some((key) => key === label);
export type FixedFront = {
  frontPct: number;
  frontByHand?: Record<string, number>;
};
export type CondensedSource = {
  parent: RangeWeights;
  capacity: RangeWeights;
  locks?: DecisionLocks;
  // An automatic sibling can move, a manual sibling is already deducted in capacity.
  linkedRaise?: AutomaticTarget;
};

function pct(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 100)
    throw Error("profile-parameters-invalid");
  return value;
}

export function targetCombos(
  t: Pick<AutomaticTarget, "basis" | "percent">,
  mass: number,
) {
  if (t.basis !== "deck" && t.basis !== "parent")
    throw Error("profile-target-invalid");
  return ((t.basis === "deck" ? 1326 : mass) * pct(t.percent)) / 100;
}

export function remainder(cap: number, used: number) {
  const left = cap - used;
  return used + left > cap ? left * (1 - Number.EPSILON) : left;
}

// Every weight here is absolute reach. The fixed percentage always refers to
// that specific suit's original reach, even when another branch uses it.
export function condensedBudget(source: CondensedSource, request: FixedFront) {
  const { parent, capacity, locks = {}, linkedRaise } = source;
  pct(request.frontPct);
  for (const [label, value] of Object.entries(request.frontByHand ?? {})) {
    if (!isFrontHand(label)) throw Error("profile-parameters-invalid");
    pct(value);
  }
  const budget = lockBudget(parent, locks);
  const { free, parentMass } = budget;
  const available = linkedRaise ? parent : capacity;
  for (const [c, value] of Object.entries(available)) {
    if (!Number.isFinite(value) || value < 0 || value > (parent[c] ?? 0))
      throw Error("profile-capacity-invalid");
  }
  const head: RangeWeights = {},
    tail: RangeWeights = {},
    headRoom: RangeWeights = {};
  let frontReach = 0,
    conflict = "",
    lockedFront = 0;
  for (const [c, value] of Object.entries(budget.call)) {
    if (value > (available[c] ?? 0) && !sameMass(value, available[c] ?? 0))
      throw Error("range-lock-conflict");
    if (isFrontHand(handByCombo[c])) lockedFront += value;
  }
  for (const [c, value] of Object.entries(free)) {
    const label = handByCombo[c];
    const cap = available[c] ?? 0;
    if (!isFrontHand(label)) {
      if (cap > 0) tail[c] = cap;
      continue;
    }
    frontReach += value;
    const share = request.frontByHand?.[label] ?? request.frontPct;
    const want = share === 100 ? value : (value * share) / 100;
    if (share > 0 && !want) throw Error("range-lock-precision");
    if (want > cap && !sameMass(want, cap)) conflict ||= c;
    const use = Math.min(want, cap);
    if (use > 0) head[c] = use;
    if (cap > use) headRoom[c] = remainder(cap, use);
  }
  const headMass = weightedCombos(head);
  const minimum = budget.minimum.call + headMass;
  const raised = linkedRaise
    ? targetCombos(linkedRaise, parentMass)
    : budget.minimum.raise;
  const freeRaise = Math.max(0, raised - budget.minimum.raise);
  if (raised < budget.minimum.raise && !sameMass(raised, budget.minimum.raise))
    throw Error("range-lock-conflict");
  const headOpen = weightedCombos(headRoom);
  const tailMass = weightedCombos(tail);
  const needed = Math.max(0, freeRaise - headOpen);
  const maximumBack = Math.max(0, tailMass - needed);
  return {
    budget,
    head,
    headRoom,
    tail,
    minimum,
    maximumBack,
    freeRaise,
    raised,
    tailMass,
    headOpen,
    needed,
    conflict,
    frontReach: frontReach / 10000,
    headMass,
    lockedFront: lockedFront / 10000,
    unassigned: Math.max(0, headOpen - freeRaise),
    maximum: minimum + maximumBack,
  };
}

export type CondensedBudget = ReturnType<typeof condensedBudget>;

export function backFromTotal(total: number, b: CondensedBudget) {
  const back = total - b.minimum;
  if (back < 0 && sameMass(total, b.minimum)) return 0;
  if (back > b.maximumBack && sameMass(total, b.maximum)) return b.maximumBack;
  return back;
}

export function totalPercent(
  back: number,
  b: CondensedBudget,
  denominator: number,
) {
  const result = denominator ? ((back + b.minimum) * 100) / denominator : 0;
  return result > 100 && sameMass(result, 100) ? 100 : result;
}

export function checkCondensedTarget(
  target: AutomaticTarget,
  b: CondensedBudget,
) {
  const back = target.backCombos;
  if (b.conflict) throw Error("profile-front-sibling");
  if (
    target.shape !== "condensed" ||
    target.frontPct === undefined ||
    back === undefined ||
    !Number.isFinite(back) ||
    back < 0 ||
    (back > b.maximumBack && !sameMass(back, b.maximumBack)) ||
    (b.needed > b.tailMass && !sameMass(b.needed, b.tailMass)) ||
    !sameMass(targetCombos(target, b.budget.parentMass), b.minimum + back)
  )
    throw Error("profile-front-capacity");
  return Math.min(back, b.maximumBack);
}
