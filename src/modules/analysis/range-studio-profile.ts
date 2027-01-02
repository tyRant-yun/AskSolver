import {
  handClasses,
  handByCombo,
  type RangeWeights,
} from "../study/domain.ts";
import { defaultGenerator, generatorDecision, generatorCurves, priceForNode, generatorVersion } from "./studio-generator.ts";
import { priceResponse, type ResponsePrice } from "./studio-response-price.ts";
import { allocateLocked, type DecisionLocks } from "./studio-decision-locks.ts";
import { checkCondensedTarget, condensedBudget, isFrontHand, remainder, targetCombos } from "./studio-condensed.ts";
export { isFrontHand } from "./studio-condensed.ts";
import { jointCurves, jointModelVersion, jointStage } from "./studio-joint-model.ts";
import { tableSeats, type TableFormat, type TableSeat } from "./preflop-table-context.ts";
import { allocateScoreMass, splitScoredMass, type RingSeat } from "./range-studio-calibration.ts";
import { allocateStudioReaction, studioModelContext, type StudioProfilePreferences } from "./studio-profile-settings.ts";
import { orderedHandClasses, sameMass, weightedCombos } from "./range-builder-model.ts";
import {
  capacity,
  editSlot,
  validateRanges,
  type Ranges,
  type Slot,
} from "./studio-line.ts";
import { transfer, type Pair, type StudioData } from "./studio-session.ts";

export const profileVersion = "range-profile-demo/2";
export type ProfileShape = "linear" | "polar" | "condensed";
export type TargetBasis = "deck" | "parent";
export type HandActivation = { onset: number; width: number };
export type ProfileOverrides = Record<string, HandActivation>;
type Role = "value" | "bluff-candidate" | "middle" | "other";
export type ProfileContext = Pick<StudioData, "sizes"> & {
  pair?: [RingSeat, RingSeat];
  table?: TableFormat;
  coldCaller?: TableSeat;
  price?: ResponsePrice;
  feeResponse?: "ranked/1";
  legacyCurves?: boolean;
  slot: Slot;
};
type Entry = HandActivation & {
  hand: (typeof handClasses)[number];
  role: Role;
};
const rank = new Map(orderedHandClasses.map((h, i) => [h.label, i]));
const strong: Record<string, HandActivation> = {
  AA: { onset: 0, width: 0.3 },
  KK: { onset: 0.2, width: 2.1 },
  QQ: { onset: 0.45, width: 3.3 },
  AKs: { onset: 0.55, width: 2.8 },
  JJ: { onset: 1.2, width: 4.0 },
  TT: { onset: 1.8, width: 5.1 },
  AQs: { onset: 1.75, width: 4.5 },
  AKo: { onset: 1.1, width: 5.0 },
  AJs: { onset: 2.9, width: 5.3 },
  KQs: { onset: 3.0, width: 5.9 },
  KJs: { onset: 4.5, width: 7.3 },
};
// These are independent heuristic seeds, not frequencies from a solved chart.
// Their activation coordinates are latent model units, not percentages.
const condensedPremium: Record<string, HandActivation> = {
  AA: { onset: 12.5, width: 14 },
  KK: { onset: 11.2, width: 12 },
  QQ: { onset: 9.5, width: 9 },
  AKs: { onset: 10.7, width: 12.5 },
  AKo: { onset: 9.7, width: 11.2 },
};
const blocker: Record<string, number> = {
  A5s: 1.3,
  A4s: 2.1,
  A3s: 4.0,
  A2s: 4.8,
  K5s: 5.7,
  K4s: 7.0,
  K3s: 8.2,
  K2s: 8.9,
  "76s": 8.0,
  "65s": 8.7,
  "54s": 9.7,
  "87s": 7.7,
  "98s": 8.9,
  "75s": 10.5,
  "64s": 11.2,
  "53s": 12.6,
};
function ringPosition(pair: ProfileContext["pair"], table?: TableFormat) {
  if (!pair) {
    if (table && table !== "hu") throw Error("range-model-context");
    return undefined;
  }
  if (table === "hu") throw Error("range-model-context");
  const [p] = pair;
  const seats:readonly RingSeat[]=table==="9max"?tableSeats["9max"]:tableSeats["6max"];
  const index=seats.indexOf(p);
  if(index<0||p==="BB") throw Error("range-model-context");
  return index*4/(seats.length-2);
}
const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(x, hi));
const finite = (x: string, fallback: number) =>
  Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : fallback;
const activation = (x: number) => {
  const a = clamp(x, 0, 1);
  return a * a * (3 - 2 * a);
};
function checked(p: HandActivation): HandActivation {
  if (
    !Number.isFinite(p.onset) ||
    p.onset < 0 ||
    p.onset > 200 ||
    !Number.isFinite(p.width) ||
    p.width < 0.05 ||
    p.width > 200
  )
    throw Error("profile-parameters-invalid");
  return { onset: p.onset, width: p.width };
}
export function profileEntries(
  shape: ProfileShape,
  context: ProfileContext | undefined,
  overrides: ProfileOverrides = {},
): Entry[] {
  // With no history, use only the base hand curves. No position or sizing adjustments.
  const earlier = ringPosition(context?.pair, context?.table);
  const responder = context?.pair?.[1];
  const stack = finite(context?.sizes.stack ?? "", 100);
  const open = finite(context?.sizes.open ?? "", 2.5);
  const three = finite(context?.sizes.three ?? "", 10);
  const four = finite(context?.sizes.four ?? "", 24);
  const pressure =
    !context ? 1 : context.slot === "three" || context.slot === "call"
      ? open / 2.5
      : context.slot === "four" || context.slot === "defend"
        ? three / open / 4
        : context.slot === "last"
          ? four / three / 2.4
          : 1;
  const early = earlier === undefined ? 0 : (4 - earlier) / 4;
  const tight = clamp((pressure - 1) * 1.4 + early * 1.2, -0.6, 2);
  return orderedHandClasses.map((hand) => {
    const i = rank.get(hand.label)!;
    const direct = strong[hand.label];
    let onset = direct?.onset ?? 2.5 + (i - 9) * 0.43;
    let width = direct?.width ?? 6.2 + (i % 7) * 0.55 + i * 0.035;
    let role: Role = i < 12 ? "value" : i < 70 ? "middle" : "other";
    if (shape === "polar") {
      if (Object.hasOwn(blocker, hand.label)) {
        role = "bluff-candidate";
        onset =
          blocker[hand.label] + Math.max(0, (100 - stack) / 100) * 3 + tight;
        width = 4.8 + (i % 6) * 0.7;
      } else if (role !== "value") {
        // Deliberately delay hands often suitable for a separate calling range.
        onset += 5 + tight;
      } else if (hand.label !== "AA") onset += Math.max(0, tight * 0.18);
    } else if (shape === "condensed") {
      // A calling candidate curve, not an autonomous claim that every premium
      // must be raised: sibling actions reserve the actual allocated value.
      const held = condensedPremium[hand.label];
      onset = held
        ? held.onset + (responder && responder !== "BB" ? 2 : 0) + tight
        : Math.max(0, onset - 1.8);
      width = held?.width ?? width * 0.9;
    } else if (hand.label !== "AA" && i >= 9) {
      onset = Math.max(
        0,
        onset + tight * (hand.label.endsWith("o") ? 0.8 : 0.3),
      );
    }
    const supplied = overrides[hand.label];
    return {
      hand,
      role,
      ...checked(supplied ?? { onset: Math.max(0, onset), width }),
    };
  });
}
export function basisMass(basis: TargetBasis, parentMass: number) {
  if (basis !== "deck" && basis !== "parent")
    throw Error("profile-target-invalid");
  if (
    !Number.isFinite(parentMass) ||
    parentMass < 0 ||
    parentMass > 1326 + 1e-8
  )
    throw Error("profile-target-invalid");
  return basis === "deck" ? 1326 : parentMass;
}
export function profileAllocation(input: AutomaticTarget & {
  parent?: RangeWeights;
  locks?: DecisionLocks;
  // A terminal flat in a preset has no modelled raise sibling. Its seed can
  // yield at a physical boundary. A user-entered fixed share never yields.
  terminalSeed?: boolean;
  context: ProfileContext | undefined;
  capacity: RangeWeights;
  parentMass: number;
}): {
  weights: RangeWeights;
  target: number;
  achieved: number;
  maximum: number;
} {
  const denom = basisMass(input.basis, input.parentMass);
  if (
    !Number.isFinite(input.percent) ||
    input.percent < 0 ||
    input.percent > 100
  )
    throw Error("profile-target-invalid");
  if (
    input.shape !== "linear" &&
    input.shape !== "polar" &&
    input.shape !== "condensed"
  )
    throw Error("profile-target-invalid");
  for (const key of Object.keys(input.capacity))
    if (!Object.hasOwn(handByCombo, key))
      throw Error("profile-capacity-invalid");
  for (const key of Object.keys(input.overrides ?? {}))
    if (!rank.has(key)) throw Error("profile-parameters-invalid");
  const target = (denom * input.percent) / 100;
  if (input.backCombos !== undefined) {
    if (input.frontPct === undefined) throw Error("profile-parameters-invalid");
    const b = condensedBudget({
      parent: input.parent ?? input.capacity,
      capacity: input.capacity, locks: input.locks,
    }, { frontPct: input.frontPct, frontByHand: input.frontByHand });
    if (!sameMass(input.parentMass, b.budget.parentMass)) throw Error("profile-capacity-invalid");
    const back = checkCondensedTarget(input, b);
    const tail = profileAllocation({
      shape: "condensed", context: input.context, overrides: input.overrides,
      capacity: b.tail, parentMass: b.tailMass, basis: "parent",
      percent: b.tailMass ? Math.min(100, 100 * back / b.tailMass) : 0,
    });
    const weights = { ...b.budget.call, ...b.head, ...tail.weights };
    const achieved = weightedCombos(weights);
    if (!sameMass(achieved, target)) throw Error("profile-mass-invariant");
    return { weights, target, achieved, maximum: b.maximum };
  }
  if (input.frontByHand !== undefined) throw Error("profile-parameters-invalid");
  const seedLast = input.shape === "condensed" && input.context?.slot === "last" &&
    input.terminalSeed && input.frontPct === undefined;
  const fixed = input.shape === "condensed"
    ? (seedLast ? slowplayFor(input.context) : input.frontPct) : undefined;
  if (fixed !== undefined && (!Number.isFinite(fixed) || fixed < 0 || fixed > 100))
    throw Error("profile-parameters-invalid");
  const entries = profileEntries(
    input.shape,
    input.context,
    input.overrides,
  ).map((p) => ({
    ...p,
    mass:
      p.hand.combos.reduce((m, c) => {
        const raw = input.capacity[c] ?? 0;
        if (!Number.isFinite(raw) || raw < 0 || raw > 10000)
          throw Error("profile-capacity-invalid");
        return m + raw;
      }, 0) / 10000,
  }));
  const capacity = entries.reduce((m, p) => m + p.mass, 0);
  if (capacity > input.parentMass && !sameMass(capacity,input.parentMass))
    throw Error("profile-capacity-invalid");
  const isFixed = (p: Entry) => fixed !== undefined && isFrontHand(p.hand.label);
  const head = entries.reduce((sum,p) => sum + (isFixed(p) ? p.mass : 0), 0);
  const preferred = (fixed ?? 0) / 100;
  const share = seedLast && head > 0
    ? clamp(preferred, Math.max(0, (target - (capacity - head)) / head), Math.min(1, target / head))
    : preferred;
  const minimum = head * share;
  const maximum = capacity - head + minimum;
  if (head && ((target < minimum && !sameMass(target, minimum)) ||
      (target > maximum && !sameMass(target, maximum)))) throw Error("profile-front-capacity");
  if (target > maximum && !sameMass(target,maximum)) throw Error("profile-target-capacity");
  if (input.percent === 0) return { weights: {}, target, achieved: 0, maximum };
  if (!denom || !maximum) throw Error("profile-target-capacity");
  // Adding a tiny positive activation to a nonzero onset can erase it.
  const tiny = !head && target < capacity * 1e-6;
  const origin = tiny ? Math.min(...entries.filter(p => p.mass > 0).map(p => p.onset)) : 0;
  const at = (p: Entry, t: number) => isFixed(p) ? share : activation((t - (p.onset - origin)) / p.width);
  const mass = (t: number) =>
    entries.reduce((m, p) => m + p.mass * at(p, t), 0);
  let low = 0;
  let high = Math.max(...entries.map((p) => p.onset + p.width));
  const exhausted = target >= maximum || (input.percent === 100 && sameMass(target, maximum));
  if (!exhausted) {
    for (let round = 0; round < (tiny ? 180 : 60); round++) {
      const mid = (low + high) / 2;
      if (mass(mid) < target) low = mid;
      else high = mid;
    }
  }
  const weights: RangeWeights = {};
  for (const p of entries) {
    const ratio = exhausted && !isFixed(p) ? 1 : at(p, high);
    for (const c of p.hand.combos) {
      const w = (input.capacity[c] ?? 0) * ratio;
      if (w > 0) weights[c] = w;
    }
  }
  const achieved = weightedCombos(weights);
  if (!sameMass(achieved, target, maximum)) throw Error("profile-mass-invariant");
  return { weights, target, achieved, maximum };
}
export type AutomaticTarget = {
  shape: ProfileShape;
  // Legacy total-only targets omit both. Retain free tail mass even when
  // its addition to the fixed front would round back to the same number.
  backCombos?: number;
  frontByHand?: Record<string, number>;
  frontPct?: number;
  basis: TargetBasis;
  percent: number;
  overrides?: ProfileOverrides;
};

/** Order-independent targets share the same physical parent. Compatible
 * requests stand as entered. Where nominations compete, allocate a single
 * continuation range, then price the reraise against the calling alternative. */
export function automaticDecision(
  parent: RangeWeights,
  context: ProfileContext,
  targets: { call: AutomaticTarget; raise: AutomaticTarget },
  preferences: StudioProfilePreferences = {},
  locks?: DecisionLocks,
): ReactionSplit & { method: "direct" | "profile" | typeof jointModelVersion | typeof generatorVersion } {
  if (targets.raise.backCombos !== undefined || targets.raise.frontByHand !== undefined)
    throw Error("profile-parameters-invalid");
  if (targets.call.backCombos !== undefined)
    return independentDecision(parent, context, targets, preferences, locks);
  if (targets.call.frontByHand !== undefined) throw Error("profile-parameters-invalid");
  if (locks && Object.keys(locks).length) {
    return allocateLocked(parent, targets, locks, (free, remaining) =>
      automaticDecision(free, context, remaining, preferences));
  }
  // A linked raise must not undo the user's fixed call mix. Deduct explicit
  // locks first, reserve the front combos, then solve the remaining targets.
  const front = targets.call.shape === "condensed" ? targets.call.frontPct : undefined;
  if (front !== undefined) {
    if (!Number.isFinite(front) || front < 0 || front > 100) throw Error("profile-parameters-invalid");
    const combos = handClasses.filter(h => isFrontHand(h.label))
      .flatMap(h => h.combos).filter(c => parent[c] > 0);
    const mass = combos.reduce((n,c) => n + parent[c], 0) / 10000;
    if (mass > 0) {
      const raise = targets.raise;
      const raiseMass = basisMass(raise.basis, weightedCombos(parent)) * raise.percent / 100;
      const reraise = Math.min(100 - front, 100 * raiseMass / mass);
      const fixed: DecisionLocks = Object.fromEntries(combos.map(c => [c, [front, reraise]]));
      const residual = { ...targets, call: { ...targets.call, frontPct: undefined } };
      try {
        return allocateLocked(parent, residual, fixed, (free, remaining) =>
          automaticDecision(free, context, remaining, preferences));
      } catch (e) {
        if (e instanceof Error && e.message === "range-lock-conflict") throw Error("profile-front-capacity");
        throw e;
      }
    }
  }
  if (preferences.generator) {
    const slots = reactionSlots(context.slot);
    if (!context.price && !slots) throw Error("reaction-node-unsupported");
    const price = context.price ?? priceForNode(
      studioModelContext({ ...context, slot: slots!.call }, targets.raise.percent > 0),
      context,
    );
    return generatorDecision(parent,price,targets,preferences);
  }
  if (context.price) {
    // Cubic rank in the old price profile made almost every weak hand tie
    // at wide targets. Keep the deck percentile continuous through the tail.
    const curves = context.feeResponse === "ranked/1"
      ? generatorCurves(context.price, defaultGenerator(targets.raise.shape === "polar" ? "polar" : "linear"))
      : undefined;
    return priceResponse(parent,context.price,targets,preferences,curves);
  }
  const slots = reactionSlots(context.slot);
  if (!slots) throw Error("reaction-node-unsupported");
  const parentMass = weightedCombos(parent);
  const nominate = (branch: "call" | "raise") => {
    return profileAllocation({
      ...targets[branch],
      capacity: parent,
      parentMass,
      context: { ...context, slot: slots[branch] },
    });
  };
  const call = nominate("call");
  const raise = nominate("raise");
  const total = call.target + raise.target;
  if (total > parentMass && !sameMass(total, parentMass)) throw Error("profile-target-capacity");
  const callContext = { ...context, slot: slots.call };
  const stage =
    call.target && raise.target && !context.coldCaller
      ? jointStage(studioModelContext(callContext, true))
      : undefined;
  const source: RangeWeights = {},
    free: RangeWeights = {};
  let overlap = 0;
  for (const [combo, cap] of Object.entries(parent)) {
    const want = (call.weights[combo] ?? 0) + (raise.weights[combo] ?? 0);
    if (want > 0) source[combo] = Math.min(want, cap);
    if (want < cap) free[combo] = cap - want;
    if (want > cap) overlap += (want - cap) / 10000;
  }
  // Compatible nominations are already valid unless the user has also
  // reserved part of a continuing hand or tuned its reaction directly.
  // A single explicit target stays pure even under a saved split profile.
  const explicitSplit =
    call.target > 0 &&
    raise.target > 0 &&
    (Object.keys(preferences.reactionOverrides ?? {}).length > 0 ||
      handClasses.some(({ label, combos }) => {
        const reserve = slowplayReserve(
          label,
          preferences.premiumSlowplay ?? 0,
          preferences.individualSlowplay,
        );
        return (
          reserve > 0 &&
          combos.some(
            (c) =>
              (call.weights[c] ?? 0) <
              ((source[c] ?? 0) * reserve) / 100,
          )
        );
      }));
  if (!overlap && !explicitSplit)
    return {
      method: "direct",
      source,
      call: call.weights,
      raise: raise.weights,
      sourceMass: total,
      callMass: call.achieved,
      raiseMass: raise.achieved,
      maximumRaise: total,
      target: raise.target,
    };
  const options = {
    basis: "source" as const,
    percent: (100 * raise.target) / total,
    individualSlowplay: preferences.individualSlowplay,
  };
  const slowplay = preferences.premiumSlowplay ?? slowplayFor(context);
  const shape = targets.raise.shape === "polar" ? "polar" : "linear";
  // User-edited activation curves belong to the existing profile scale.
  // Keep them authoritative instead of silently discarding or reinterpreting them.
  const custom =
    [targets.call, targets.raise].some(
      (t) => Object.keys(t.overrides ?? {}).length,
    ) || Object.keys(preferences.reactionOverrides ?? {}).length > 0;
  let split: ReactionSplit, method: "profile" | typeof jointModelVersion;
  if (
    stage &&
    overlap &&
    !custom &&
    targets.call.shape === "condensed" &&
    targets.raise.shape !== "condensed"
  ) {
    const { onward, response } = jointCurves(
      stage,
      shape,
      profileEntries("linear", callContext),
      context.legacyCurves,
    );
    const combined = allocateScoreMass(parent, onward, total, {}, context.legacyCurves);
    split = splitScoredMass({
      ...options,
      legacyCurves: context.legacyCurves,
      source: combined.weights,
      curves: response,
      slowplayPct: slowplay,
    });
    method = jointModelVersion;
  } else {
    const fill = profileAllocation({
      shape: "linear",
      context: callContext,
      capacity: free,
      parentMass,
      basis: "parent",
      percent: (100 * overlap) / parentMass,
    });
    for (const [combo, weight] of Object.entries(fill.weights))
      source[combo] = Math.min(parent[combo], (source[combo] ?? 0) + weight);
    split = allocateStudioReaction({
      ...options,
      source,
      context: callContext,
      shape,
      premiumSlowplayPct: slowplay,
      reactionOverrides: preferences.reactionOverrides,
    });
    method = "profile";
  }
  if (
    !sameMass(split.callMass, call.target, parentMass) ||
    !sameMass(split.raiseMass, raise.target, parentMass)
  )
    throw Error("profile-mass-invariant");
  return { ...split, method };
}

// Anchor the free tail using only the raise mass it must carry even if
// all premiums were raised. Cap the joint part at the call mass so a
// very small flat is never computed by subtracting two large raises.
// This coordinate does not move with the premium share.
function independentDecision(
  parent: RangeWeights, context: ProfileContext,
  targets: { call: AutomaticTarget; raise: AutomaticTarget },
  preferences: StudioProfilePreferences, locks?: DecisionLocks,
) {
  const { call: t, raise: r } = targets;
  if (t.frontPct === undefined) throw Error("profile-parameters-invalid");
  const slots = reactionSlots(context.slot);
  if (!slots) throw Error("reaction-node-unsupported");
  const b = condensedBudget({parent, capacity: parent, locks, linkedRaise: r},
    {frontPct: t.frontPct, frontByHand: t.frontByHand});
  const back = checkCondensedTarget(t, b);
  const baseline = Math.min(back, Math.max(0, b.freeRaise - b.frontReach));
  const pct = (amount: number, mass: number) => mass ? Math.min(100, 100 * amount / mass) : 0;
  const tailCall: AutomaticTarget = {
    shape: "condensed", basis: "parent", percent: pct(back, b.tailMass), overrides: t.overrides,
  };
  const initial = automaticDecision(b.tail, { ...context, slot: slots.call }, {
    call: tailCall, raise: { ...r, basis: "parent", percent: pct(baseline, b.tailMass) },
  }, preferences);
  const call = { ...b.budget.call, ...b.head, ...initial.call };
  const raise = { ...b.budget.raise, ...initial.raise };
  const raisedShare = b.headOpen ? Math.min(1, b.freeRaise / b.headOpen) : 0;
  for (const [c, cap] of Object.entries(b.headRoom)) {
    if (raisedShare) raise[c] = cap * raisedShare;
  }
  const extra = b.needed - baseline;
  if (extra > 0 && !sameMass(b.needed, baseline)) {
    const room: RangeWeights = {};
    for (const [c, cap] of Object.entries(b.tail)) {
      const flat = call[c] ?? 0;
      const reserved = slowplayReserve(handByCombo[c], 0, preferences.individualSlowplay);
      const max = reserved ? Math.min(cap, 100 * flat / reserved) : cap;
      const left = remainder(max, flat) - (raise[c] ?? 0);
      if (left > 0) room[c] = left;
    }
    const available = weightedCombos(room);
    if (extra > available && !sameMass(extra, available, b.tailMass))
      throw Error("range-model-capacity");
    const delta = automaticDecision(room, { ...context, slot: slots.call }, {
      call: { ...tailCall, percent: 0 },
      raise: { ...r, basis: "parent", percent: pct(extra, available) },
    }, preferences);
    for (const [c, w] of Object.entries(delta.raise)) {
      raise[c] = Math.min(remainder(parent[c], call[c] ?? 0), (raise[c] ?? 0) + w);
    }
  }
  const source: RangeWeights = {};
  for (const [c, cap] of Object.entries(parent)) {
    const used = (call[c] ?? 0) + (raise[c] ?? 0);
    if (used > cap) throw Error("profile-mass-invariant");
    if (used > 0) source[c] = used;
  }
  const callMass = weightedCombos(call), raiseMass = weightedCombos(raise);
  if (!sameMass(callMass, targetCombos(t, b.budget.parentMass)) ||
      !sameMass(raiseMass, b.raised, b.budget.parentMass)) throw Error("profile-mass-invariant");
  return {
    method: initial.method, call, raise, source, callMass, raiseMass,
    sourceMass: weightedCombos(source), maximumRaise: b.budget.minimum.raise +
      b.headOpen + b.tailMass - back, target: b.raised,
  };
}

export function emptyLine(): Ranges {
  return { open: {}, call: {}, three: {}, defend: {}, four: {}, last: {} };
}
/** Editable starting points, not equilibrium frequencies. */
export function defaultActionRates({
  pair,
  sizes,
  table,
}: Omit<ProfileContext, "slot">): Record<Slot, number> {
  // Keep the historical HU example reproducible. These editor starting
  // values do not come from any ring position, candidate or comparison table.
  const early = ringPosition(pair, table);
  const openPct =
    early === undefined ? 58 :
    table === "9max" && pair
      ? [11, 13, 15, 17, 21, 30, 46, 58][tableSeats["9max"].indexOf(pair[0])]
      : [16, 21, 30, 46, 58][early];
  const openAmount = finite(sizes.open, 2.5);
  const baseCall = early === undefined ? 37 : (pair?.[1] === "BB" ? 25 : 8) + early * 3;
  const callPct = clamp(baseCall - (openAmount - 2.5) * 3, 6, 100);
  const threePct = early === undefined ? 10.8 : 6 + early * 1.2;
  const threeRatio = finite(sizes.three, 10) / openAmount;
  const fourRatio = finite(sizes.four, 24) / finite(sizes.three, 10);
  const defendPct = clamp(37 - (threeRatio - 4) * 6, 15, 55);
  const fourPct = clamp(14 - (threeRatio - 4) * 2, 9, 20);
  const lastPct = clamp(32 - (fourRatio - 2.4) * 8, 16, 48);
  return {
    open: openPct,
    call: callPct,
    three: threePct,
    defend: defendPct,
    four: fourPct,
    last: lastPct,
  };
}

// All six supported slots, all paths have legal closure, using a clearly
// synthetic reference. Explicit user amounts are retained. A default scenario
// supplies amounts only at the user's own request, never on startup.
export function profileExample(
  pair: Pair | undefined,
  sizes: StudioData["sizes"],
): Ranges {
  let r = emptyLine();
  const {
    open: openPct,
    call: callPct,
    three: threePct,
    defend: defendPct,
    four: fourPct,
    last: lastPct,
  } = defaultActionRates({ pair, sizes });
  r.open = profileAllocation({
    shape: "linear",
    context: { pair, sizes, slot: "open" },
    capacity: capacity(r, "open"),
    parentMass: 1326,
    basis: "deck",
    percent: openPct,
  }).weights;
  for (const [slot, call, raise, basis] of [
    ["call", callPct, threePct, "deck"],
    ["defend", defendPct, fourPct, "parent"],
  ] as const) {
    const split = automaticDecision(
      capacity(r, slot, true),
      { pair, sizes, slot },
      {
        call: { shape: "condensed", basis, percent: call },
        raise: { shape: "polar", basis, percent: raise },
      },
    );
    r = commitReactionSplit(r, slot, split, false);
  }
  r.last = profileAllocation({
    shape: "condensed",
    terminalSeed: true,
    context: { pair, sizes, slot: "last" },
    capacity: r.three,
    parentMass: weightedCombos(r.three),
    basis: "parent",
    percent: lastPct,
  }).weights;
  r = validateRanges(r);
  for (const end of ["call", "defend", "last"] as const)
    transfer({ pair, sizes, ranges: r, anchors: {}, slot: "open" }, end);
  return r;
}

// Optional policy-preserving propagation: retain downstream conditional
// shares on earlier reach support, absent new combos have no inferred policy.
// Existing absolute-weight edit semantics remain the default.
export function editConditional(
  r: Ranges,
  slot: Slot,
  desired: RangeWeights,
  redistribute = false,
): Ranges {
  const next = editSlot(r, slot, desired, redistribute);
  function propagate(parent: Slot, children: Slot[]) {
    for (const child of children) next[child] = {};
    for (const [combo, now] of Object.entries(next[parent])) {
      const oldParent = r[parent][combo] ?? 0;
      if (!oldParent) continue;
      let used = 0;
      for (const child of children) {
        let value = Math.min(
          now * ((r[child][combo] ?? 0) / oldParent),
          Math.max(0, now - used),
        );
        if (used + value > now) value *= 1 - Number.EPSILON;
        if (value > 0) next[child][combo] = value;
        used += value;
      }
    }
  }
  if (slot === "open") propagate("open", ["defend", "four"]);
  if (slot === "three" || (slot === "call" && redistribute))
    propagate("three", ["last"]);
  // Keep unchanged branch identities for the editor's automatic targets.
  validateRanges(next);
  return next;
}

export type ReactionShape = "linear" | "polar";
export type ReactionBasis = "source" | "deck";
export type ReactionSplit = {
  source: RangeWeights;
  call: RangeWeights;
  raise: RangeWeights;
  sourceMass: number;
  callMass: number;
  raiseMass: number;
  maximumRaise: number;
  target: number;
};
// Editable modelling assumptions, never a claim about equilibrium frequencies.
export const defaultSlowplayPct = 5;
export function slowplayFor(context?: Pick<ProfileContext, "slot">) {
  switch (context?.slot) {
    case "defend": case "four": return 12;
    case "last": return 18;
    default: return defaultSlowplayPct;
  }
}
export function condensedFront(
  settings: {shape: string; frontPct?: number; continuing?: boolean},
  context?: ProfileContext,
) {
  if (settings.shape !== "condensed" || settings.continuing) return undefined;
  if (context && !["call", "defend", "last"].includes(context.slot)) return undefined;
  // Independent calls only. A short remaining stack (at most twice the
  // two live contributions after calling) uses the deeper-street seed.
  // Existing saved shares and joint slowplay floors remain authoritative.
  if (context?.slot === "defend" && settings.frontPct === undefined) {
    const stack = Number(context.sizes.stack), paid = Number(context.sizes.three);
    if (paid > 0 && stack > paid && stack - paid <= 4 * paid) return 18;
  }
  return settings.frontPct ?? slowplayFor(context);
}
export function slowplayReserve(
  label: string,
  premiumPct: number,
  individual?: Record<string, number>,
) {
  const reserve = individual?.[label] ?? (isFrontHand(label) ? premiumPct : 0);
  if (!Number.isFinite(reserve) || reserve < 0 || reserve > 100)
    throw Error("reaction-parameters-invalid");
  return reserve;
}
// Earlier/narrower activation means greater preference for a reaction.
// A positive continuous hazard avoids taking one entire hand class at a time.
export function reactionRate(p: HandActivation) {
  return 0.035 + 3 * Math.exp(-(p.onset + p.width * 0.5) / 7);
}
export function reactionAllocation(input: {
  source: RangeWeights;
  context: ProfileContext;
  shape: ReactionShape;
  basis: ReactionBasis;
  percent: number;
  premiumSlowplayPct: number;
  overrides?: ProfileOverrides;
  individualSlowplay?: Record<string, number>;
}): ReactionSplit {
  if (
    (input.shape !== "linear" && input.shape !== "polar") ||
    (input.basis !== "source" && input.basis !== "deck") ||
    !Number.isFinite(input.percent) ||
    input.percent < 0 ||
    input.percent > 100 ||
    !Number.isFinite(input.premiumSlowplayPct) ||
    input.premiumSlowplayPct < 0 ||
    input.premiumSlowplayPct > 100
  )
    throw Error("reaction-target-invalid");
  for (const [key, value] of Object.entries(input.source))
    if (
      !Object.hasOwn(handByCombo, key) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 10000
    )
      throw Error("reaction-source-invalid");
  for (const key of Object.keys(input.overrides ?? {}))
    if (!rank.has(key)) throw Error("reaction-parameters-invalid");
  for (const [key, value] of Object.entries(input.individualSlowplay ?? {}))
    if (!rank.has(key) || !Number.isFinite(value) || value < 0 || value > 100)
      throw Error("reaction-parameters-invalid");
  const sourceMass = weightedCombos(input.source);
  const source = Object.fromEntries(
    Object.entries(input.source).filter(([, w]) => w > 0),
  );
  if (!(sourceMass > 0)) throw Error("reaction-source-empty");
  const target =
    ((input.basis === "source" ? sourceMass : 1326) * input.percent) / 100;
  const entries = profileEntries(
    input.shape,
    input.context,
    input.overrides,
  ).map((p) => ({
    ...p,
    mass: p.hand.combos.reduce((sum, c) => sum + (source[c] ?? 0), 0) / 10000,
    rate: reactionRate(p),
    ceiling:
      1 -
      slowplayReserve(
        p.hand.label,
        input.premiumSlowplayPct,
        input.individualSlowplay,
      ) /
        100,
  }));
  const maximumRaise = entries.reduce((sum, p) => sum + p.mass * p.ceiling, 0);
  if (target > maximumRaise && !sameMass(target,maximumRaise)) throw Error("reaction-target-capacity");
  if (target === 0)
    return {
      source,
      call: { ...source },
      raise: {},
      sourceMass,
      callMass: sourceMass,
      raiseMass: 0,
      maximumRaise,
      target,
    };
  const exhausted = target >= maximumRaise || sameMass(target,maximumRaise);
  const fraction = (p: (typeof entries)[number], t: number) =>
    p.ceiling * -Math.expm1(-t * p.rate);
  const mass = (t: number) =>
    entries.reduce((sum, p) => sum + p.mass * fraction(p, t), 0);
  let low = 0,
    high = 1;
  if (!exhausted) {
    while (mass(high) < target && high < 4096) high *= 2;
    for (let round = 0; round < 64; round++) {
      const mid = (low + high) / 2;
      if (mass(mid) < target) low = mid;
      else high = mid;
    }
  }
  const call: RangeWeights = {},
    raise: RangeWeights = {};
  for (const p of entries) {
    const q = exhausted ? p.ceiling : fraction(p, high);
    for (const c of p.hand.combos) {
      const w = source[c] ?? 0;
      if (!w) continue;
      const raised = Math.min(w, w * q);
      let called = w - raised;
      if (raised + called > w) called *= 1 - Number.EPSILON;
      if (raised > 0) raise[c] = raised;
      if (called > 0) call[c] = called;
    }
  }
  const callMass = weightedCombos(call),
    raiseMass = weightedCombos(raise);
  if (
    !sameMass(raiseMass, target, sourceMass) ||
    !sameMass(callMass + raiseMass, sourceMass)
  )
    throw Error("reaction-mass-invariant");
  return {
    source,
    call,
    raise,
    sourceMass,
    callMass,
    raiseMass,
    maximumRaise,
    target,
  };
}
export function reactionSlots(
  slot: Slot,
): { call: "call" | "defend"; raise: "three" | "four" } | undefined {
  if (slot === "call" || slot === "three")
    return { call: "call", raise: "three" };
  if (slot === "defend" || slot === "four")
    return { call: "defend", raise: "four" };
}
export function continuingRange(
  r: Ranges,
  slot: Slot,
): RangeWeights | undefined {
  const pair = reactionSlots(slot);
  if (!pair) return;
  const result: RangeWeights = {};
  for (const c of new Set([
    ...Object.keys(r[pair.call]),
    ...Object.keys(r[pair.raise]),
  ])) {
    const total = (r[pair.call][c] ?? 0) + (r[pair.raise][c] ?? 0);
    if (total > 0) result[c] = total;
  }
  return result;
}
export function commitReactionSplit(
  r: Ranges,
  slot: Slot,
  split: ReactionSplit,
  keepConditional: boolean,
): Ranges {
  const pair = reactionSlots(slot);
  if (!pair) throw Error("reaction-node-unsupported");
  for (const c of new Set([
    ...Object.keys(split.source),
    ...Object.keys(split.call),
    ...Object.keys(split.raise),
  ])) {
    const source = split.source[c] ?? 0,
      call = split.call[c] ?? 0,
      raise = split.raise[c] ?? 0;
    if (
      !Object.hasOwn(handByCombo, c) ||
      !Number.isFinite(source) ||
      !Number.isFinite(call) ||
      !Number.isFinite(raise) ||
      source < 0 ||
      call < 0 ||
      raise < 0 ||
      source > 10000 ||
      call > source ||
      raise > source ||
      !sameMass(call + raise, source)
    )
      throw Error("reaction-mass-invariant");
  }
  const next = {
    ...r,
    [pair.call]: { ...split.call },
    [pair.raise]: { ...split.raise },
  };
  if (pair.raise === "three") {
    next.last = {};
    for (const [c, prior] of Object.entries(r.last)) {
      const now = next.three[c] ?? 0;
      const old = r.three[c] ?? 0;
      const weight =
        keepConditional && old > 0
          ? Math.min(now, now * (prior / old))
          : Math.min(now, prior);
      if (weight > 0) next.last[c] = weight;
    }
  }
  // Keep unrelated branches intact after validating the entire updated line.
  validateRanges(next);
  return next;
}
