import { allCombos, type RangeWeights } from "../study/domain.ts";
import { weightedCombos } from "./range-builder-model.ts";
import {
  automaticDecision,
  profileAllocation,
  reactionSlots,
} from "./range-studio-profile.ts";
import { lockBudget } from "./studio-decision-locks.ts";
import { capacity, type Ranges } from "./studio-line.ts";
import type { StudioData } from "./studio-session.ts";
import type { SavedTargets } from "./studio-profile-settings.ts";

export type RangeRevision = Pick<
  StudioData,
  "ranges" | "automatic" | "reference"
>;

export function rangeRevision({
  ranges,
  automatic,
  reference,
}: StudioData): RangeRevision {
  return { ranges, automatic, reference };
}

function signature({ pair, sizes }: StudioData) {
  return JSON.stringify([
    pair,
    sizes.stack,
    sizes.open,
    sizes.three,
    sizes.four,
  ]);
}

function lockedOnly(
  data: StudioData,
  group: "call" | "defend",
  ranges: Ranges,
  locks = data.automatic?.[group]?.locks,
) {
  if (!locks || !Object.keys(locks).length) return;
  const pair = reactionSlots(group)!;
  try {
    const checked = lockBudget(capacity(ranges, group, true), locks);
    for (const c of Object.keys(locks)) {
      if (
        (ranges[group][c] ?? 0) !== (checked.call[c] ?? 0) ||
        (ranges[pair.raise][c] ?? 0) !== (checked.raise[c] ?? 0)
      )
        throw Error("range-lock-protected");
    }
    return { scenario: signature(data), locks };
  } catch {
    throw Error("range-lock-protected");
  }
}

// Prices change an algorithm's ranking, not an explicit user's choice.
export function resizeLine(
  data: StudioData,
  sizes: StudioData["sizes"],
): StudioData {
  const next = { ...data, sizes };
  const call = lockedOnly(next, "call", data.ranges);
  const defend = lockedOnly(next, "defend", data.ranges);
  return { ...next, automatic: call || defend ? { call, defend } : undefined };
}

// A manual change, including confirming an already displayed value, takes
// ownership of this node. An edited opener also changes the next own budget.
export function rememberTargets(
  data: StudioData,
  ranges: Ranges,
  targets?: Omit<SavedTargets, "scenario">,
): StudioData {
  const group = reactionSlots(data.slot);
  const automatic = { ...data.automatic };
  if (group) {
    const retained = lockedOnly(data, group.call, ranges, targets?.locks);
    if (targets)
      automatic[group.call] = {
        ...targets,
        scenario: signature(data),
        ...retained,
      };
    else if (retained) automatic[group.call] = retained;
    else delete automatic[group.call];
  }
  if (ranges.open !== data.ranges.open && group?.call !== "defend") {
    const retained = lockedOnly(data, "defend", ranges);
    if (retained) automatic.defend = retained;
    else delete automatic.defend;
  }
  return {
    ...data,
    ranges,
    automatic: Object.keys(automatic).length ? automatic : undefined,
  };
}

function identical(a: RangeWeights, b: RangeWeights) {
  return allCombos.every((c) => (a[c] ?? 0) === (b[c] ?? 0));
}

// Re-evaluate once on restore. A saved intent never grants permission to alter
// a manual/imported range if the current algorithm cannot reproduce every weight.
export function restoreTargets(data: StudioData): StudioData {
  if (!data.automatic) return data;
  const automatic: NonNullable<StudioData["automatic"]> = {};
  const { ranges } = data;
  for (const callSlot of ["call", "defend"] as const) {
    const saved: SavedTargets | undefined = data.automatic[callSlot];
    if (!saved || saved.scenario !== signature(data)) continue;
    const { call, raise, preferences }: SavedTargets = saved;
    const slots = reactionSlots(callSlot)!;
    const parent = capacity(ranges, callSlot, true);
    try {
      const pinned = lockedOnly(data, callSlot, ranges);
      if (pinned) automatic[callSlot] = pinned;
      if (call && raise) {
        const split = automaticDecision(
          parent,
          { ...data, slot: callSlot, legacyCurves: saved.legacyCurves },
          { call, raise },
          preferences,
          saved.locks,
        );
        if (
          !identical(split.call, ranges[callSlot]) ||
          !identical(split.raise, ranges[slots.raise])
        )
          continue;
      } else {
        const slot = call ? callSlot : slots.raise;
        const target = call ?? raise;
        if (!target || (saved.locks && call?.backCombos === undefined)) continue;
        const result = profileAllocation({
          ...target,
          parent, locks: saved.locks,
          context: { ...data, slot },
          capacity: capacity(ranges, slot),
          parentMass: weightedCombos(parent),
        });
        if (!identical(result.weights, ranges[slot])) continue;
      }
      automatic[callSlot] = saved;
    } catch {
      // Old targets can become infeasible. The validated ranges remain usable.
    }
  }
  return {
    ...data,
    automatic: Object.keys(automatic).length ? automatic : undefined,
  };
}
