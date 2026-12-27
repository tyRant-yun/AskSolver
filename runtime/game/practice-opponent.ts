import { readFileSync } from "node:fs";
import { hash } from "../store.ts";
import { practicalProfileSchema } from "../policy/practical-runtime.ts";
import {
  practicalCombo,
  practicalEquity,
  practicalFrequencies,
  practicalMenu,
} from "../../engines/policy-core/practical.ts";
import {
  publicPolicyFacts,
  type PublicObservation,
} from "../../engines/policy-core/live.ts";
import type { GameAction, RuleView } from "../../src/modules/play/domain.ts";
import type {
  PracticeRoot,
  PracticeSession,
} from "../../src/modules/play/practice.ts";
import { weightedIndex } from "./practice-deal.ts";

const styles = {
  balanced: {},
  tight: {
    valueEquity: 0.81,
    bluffWeight: 0.07,
    transitionWidth: 0.035,
    improvementAggression: 0.15,
  },
  aggressive: {
    valueEquity: 0.65,
    bluffWeight: 0.46,
    transitionWidth: 0.075,
    improvementAggression: 0.5,
  },
};
export const profile = practicalProfileSchema.parse(
  JSON.parse(readFileSync("config/practical-policy.json", "utf8")),
);
export const practiceProfileHash = hash({
  version: "practice-policy/1",
  styles,
  profile,
  core: JSON.parse(readFileSync("components.lock.json", "utf8")).components
    .policyCore,
});
export function opponentId(p: PracticeSession, index: number) {
  return (
    "hu-practice/" +
    (p.switchedAt !== undefined && index >= p.switchedAt
      ? "balanced"
      : p.experiment
        ? "experiment"
        : p.opponent) +
    (p.profileHash === practiceProfileHash
      ? "/1"
      : p.tuning?.kind === "balanced" && p.tuning.search
        ? p.tuning.menu
          ? "/5"
          : p.tuning.raises
            ? "/4"
            : "/3"
        : "/2")
  );
}

export function practiceObservation(root: PracticeRoot, state: RuleView) {
  if (state.actor === null) throw Error("该手牌已结束");
  const paid = Math.floor(root.potCbb / 2);
  return publicPolicyFacts({
    actor: state.actor,
    originPlayers: 2,
    dealerSeat: 1,
    board: state.board,
    street: state.street,
    bets: state.bets,
    stacks: state.stacks,
    active: state.active,
    pot: state.pot,
    startingStacks: [
      root.stacksCbb[0] + paid,
      root.stacksCbb[1] + root.potCbb - paid,
    ],
    smallBlind: 50,
    bigBlind: 100,
    legal: state.legal,
    history: state.events,
  });
}

export function legalPracticeAction(s: PublicObservation, action: GameAction) {
  const legal = s.legal.find((a) => a.kind === action.kind);
  return (
    !!legal &&
    s.actor === action.actor &&
    (action.kind === "raise"
      ? action.amount !== undefined &&
        Number.isSafeInteger(action.amount) &&
        legal.min !== undefined &&
        action.amount >= legal.min &&
        legal.max !== undefined &&
        action.amount <= legal.max
      : action.amount === undefined)
  );
}

/** Only a public range hypothesis and the acting seat's own cards cross this boundary.
 *  This approximation conditions on public blockers and price, not on a guessed action tree. */
export function practiceDistribution(
  raw: PublicObservation,
  own: readonly string[],
  opposingRange: Record<string, number>,
  style: keyof typeof styles,
  sizes?: PracticeRoot["betPotFractions"],
) {
  const s = publicPolicyFacts(raw);
  const params = {
    ...profile,
    ...styles[style],
    betPotFractions: sizes ?? profile.betPotFractions,
  };
  const combo = practicalCombo(own);
  const stateId = hash([practiceProfileHash, style, s, opposingRange, sizes]);
  const estimate = practicalEquity(
    own,
    s.board,
    opposingRange,
    params.equitySamples,
    stateId + "/" + combo,
  );
  const menu = practicalMenu(s, params);
  const actions: GameAction[] = menu.map((a) => ({
    actor: s.actor,
    kind: a.kind,
    ...(a.kind === "raise" ? { amount: a.amount } : {}),
  }));
  const frequencies = practicalFrequencies(s, params, menu, estimate);
  if (actions.some((a) => !legalPracticeAction(s, a)))
    throw Error("近似对手的行动超出当前规则");
  return {
    actions,
    frequencies,
    estimate,
    samples: s.street === 3 ? null : params.equitySamples,
  };
}

export function samplePractice(
  action: { actions: GameAction[]; frequencies: number[] },
  random: number,
) {
  const { actions, frequencies } = action;
  if (
    actions.length !== frequencies.length ||
    Math.abs(frequencies.reduce((s, v) => s + v, 0) - 1) > 1e-6
  )
    throw Error("策略频率与行动不匹配");
  return actions[weightedIndex(frequencies, random)];
}
