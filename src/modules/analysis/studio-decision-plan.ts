import { type RangeWeights } from "../study/domain.ts";
import { displayMass } from "./range-selection.ts";
import { weightedCombos } from "./range-builder-model.ts";
import {
  defaultActionRates,
  reactionSlots,
  slowplayFor, type ProfileContext,
  type ReactionSplit,
} from "./range-studio-profile.ts";
import {
  profilePreferences,
  type StudioProfilePreferences,
} from "./studio-profile-settings.ts";
import { capacity } from "./studio-line.ts";
import type { StudioData } from "./studio-session.ts";
import {
  decisionContext,
  nodeStyle,
  type DecisionNode,
  type Preset,
  type PresetResult,
} from "./studio-presets.ts";
import type {
  DecisionLocks,
  DecisionTargets,
} from "./studio-decision-locks.ts";

export type NodeKey = DecisionNode;
export type DecisionRequest = DecisionTargets & {
  locks: DecisionLocks;
  preferences: StudioProfilePreferences;
};
export type JointPlan = {
  context: ProfileContext;
  priceForRaise?: (percent: number) => ProfileContext;
  parent: RangeWeights;
  current: Pick<ReactionSplit, "call" | "raise">;
  request: DecisionRequest;
  fromManual?: boolean;
  overrides?: number;
};

export function lineDecision(data: StudioData): JointPlan {
  const group = reactionSlots(data.slot);
  if (!group) throw Error("reaction-node-unsupported");
  const { ranges } = data;
  const { call, raise } = group;
  const parent = capacity(ranges, call, true);
  const total = weightedCombos(parent);
  const saved = data.automatic?.[call];
  const defaults = defaultActionRates(data);
  const manual = ([call, raise] as const).some(
    (k) =>
      weightedCombos(ranges[k]) && !(k === call ? saved?.call : saved?.raise),
  );
  // Preserve a user's exact target and unit when present. Unlabelled existing
  // ranges seed targets from measured mass only upon opening this explicit tool.
  const rate = (k: typeof call | typeof raise) => {
    const current = weightedCombos(ranges[k]);
    if (total && (current || manual))
      return Math.min(100, (current * 100) / total);
    return Number(defaults[k].toFixed(4));
  };
  const mode =
    saved?.raise?.shape === "linear" ? "reaction:linear" : "reaction:polar";
  return {
    parent,
    context: { pair: data.pair, sizes: data.sizes, slot: call },
    current: { call: ranges[call], raise: ranges[raise] },
    fromManual: manual,
    request: {
      call: saved?.call ?? {
        shape: "condensed",
        basis: "parent",
        percent: rate(call),
      },
      raise: saved?.raise ?? {
        shape: "polar",
        basis: "parent",
        percent: rate(raise),
      },
      preferences:
        saved?.preferences ?? profilePreferences(data.profiles, data, mode),
      locks: saved?.locks ?? {},
    },
  };
}

export function sceneDecision(
  f: Preset,
  plan: PresetResult,
  slot: NodeKey,
  overrides: number,
): JointPlan {
  if (!plan.decisions[slot]) throw Error("range-lock-node");
  const { branches, targets } = plan;
  const style = nodeStyle(f, slot);
  const raise = slot === "call" ? "three" : slot === "last" ? "five" : "four";
  return {
    parent: capacity(branches, slot, true),
    context: decisionContext(f, slot),
    priceForRaise: (percent) =>
      decisionContext(
        {
          ...f,
          targets: { ...f.targets, [raise]: displayMass(percent, true) },
        },
        slot,
      ),
    current: {
      call: branches[slot],
      raise: raise === "five" ? plan.late.five : branches[raise],
    },
    request: {
      call: { shape: "condensed", basis: "parent", percent: targets[slot] },
      raise: { shape: style.shape, basis: "parent", percent: targets[raise] },
      preferences: {
        premiumSlowplay: style.slowplay,
        generator: style.generator,
      },
      locks: f.locks?.[slot] ?? {},
    },
    overrides,
  };
}

export function revisePreset(
  f: Preset,
  slot: NodeKey,
  next: DecisionRequest,
): Preset {
  const locks = { ...f.locks };
  if (Object.keys(next.locks).length) locks[slot] = next.locks;
  else delete locks[slot];
  const raise = slot === "call" ? "three" : slot === "last" ? "five" : "four";
  if (
    next.call.basis !== "parent" ||
    next.raise.basis !== "parent" ||
    next.raise.shape === "condensed"
  )
    throw Error("profile-target-invalid");
  const styles = { ...f.styles };
  const slowplay = next.preferences.premiumSlowplay ?? slowplayFor({slot}),
    generator = next.preferences.generator;
  if (
    !generator &&
    slowplay === nodeStyle({...f, styles:undefined}, slot).slowplay &&
    next.raise.shape === f.shape
  )
    delete styles[slot];
  else styles[slot] = { shape: next.raise.shape, slowplay, generator };
  return {
    ...f,
    styles: Object.keys(styles).length ? styles : undefined,
    targets: {
      ...f.targets,
      [slot]: displayMass(next.call.percent, true),
      [raise]: displayMass(next.raise.percent, true),
    },
    locks: Object.keys(locks).length ? locks : undefined,
  };
}
