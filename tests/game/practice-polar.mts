/**
 * Produce action probabilities for the independent AskSolver-Bot
 * tools/practice_polar_audit.py. Uses no archives or user data.
 */
import assert from "node:assert/strict";
import { practicalCombos } from "../../engines/policy-core/practical.ts";
import type { PublicObservation } from "../../engines/policy-core/live.ts";
import { decisionDistribution } from "../../runtime/game/practice-policy.ts";
import {
  practiceDistribution,
  legalPracticeAction,
} from "../../runtime/game/practice-opponent.ts";
import { splitCombo } from "../../runtime/game/practice-deal.ts";
import type { PublicSpot } from "../../runtime/game/practice-belief.ts";

const board = ["2c", "8s", "Jh", "3c", "4d"],
  pot = 500;
const styles = [
  "legacy",
  "balanced",
  "tight",
  "aggressive",
  "loose",
  "pool",
  "teacher",
] as const;
type Style = (typeof styles)[number];
let legal = 0,
  decisions = 0;
function game(stack: number, weak: number) {
  const spot: PublicSpot = {
    board,
    stacksCbb: [stack, stack],
    potCbb: pot,
    minBetCbb: 100,
    betPotFractions: [0.5, 0.66, stack / pot],
    ranges: [{ AcAd: 1, "6c6d": weak }, { "7c7h": 1 }],
  };
  const opening: PublicObservation = {
    board,
    stacks: [stack, stack],
    bets: [0, 0],
    pot,
    smallBlind: 50,
    bigBlind: 100,
    legal: [{ kind: "check" }, { kind: "raise", min: 100, max: stack }],
    history: [],
    actor: 0,
    originPlayers: 2,
    street: 3,
    active: [true, true],
    dealerSeat: 1,
    startingStacks: [stack + 250, stack + 250],
  };
  const checked = {
    ...opening,
    actor: 1,
    history: [{ actor: 0, kind: "check" as const, street: 3 }],
  };
  function jam(s: PublicObservation): PublicObservation {
    const actor = 1 - s.actor;
    return {
      ...s,
      actor,
      pot: pot + stack,
      stacks: actor ? [0, stack] : [stack, 0],
      bets: actor ? [stack, 0] : [0, stack],
      history: [
        ...s.history,
        { actor: s.actor, kind: "raise", street: 3, amount: stack },
      ],
      legal: [{ kind: "fold" }, { kind: "call", amount: stack }],
    };
  }
  function policy(
    style: Style,
    obs: PublicObservation,
    combo: string,
    kind: "raise" | "call",
  ) {
    const own = splitCombo(combo);
    const row =
      style === "legacy"
        ? practiceDistribution(
            obs,
            own,
            spot.ranges[1 - obs.actor],
            "balanced",
            spot.betPotFractions,
          )
        : decisionDistribution(obs, own, spot, style);
    decisions++;
    const index = row.actions.findIndex((a) => a.kind === kind);
    assert(index >= 0);
    assert(row.actions.every((a) => legalPracticeAction(obs, a)));
    if (kind === "raise") assert.equal(row.actions[index].amount, stack);
    assert(
      row.frequencies.every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
    );
    assert(Math.abs(row.frequencies.reduce((x, y) => x + y, 0) - 1) < 1e-9);
    legal++;
    return row.frequencies[index];
  }
  return {
    pot,
    bet: stack,
    weak,
    profiles: styles.map((style) => ({
      style,
      open: ["AcAd", "6c6d"].map((key) => policy(style, opening, key, "raise")),
      afterCheck: ["AcAd", "6c6d"].map((key) =>
        policy(style, jam(checked), key, "call"),
      ),
      ipCall: policy(style, jam(opening), "7c7h", "call"),
      ipBet: policy(style, checked, "7c7h", "raise"),
    })),
  };
}

function limits() {
  const combos = practicalCombos.filter(
    (k) => !board.includes(k.slice(0, 2)) && !board.includes(k.slice(2)),
  );
  return [8, 64, 65, combos.length].map((size) => {
    const r = Object.fromEntries(
      Array.from({ length: size }, (_, i) => [
        combos[(i * 53) % combos.length],
        1,
      ]),
    );
    assert.equal(Object.keys(r).length, size);
    const spot: PublicSpot = {
      board,
      stacksCbb: [800, 800],
      potCbb: pot,
      minBetCbb: 100,
      ranges: [r, r],
    };
    const opening: PublicObservation = {
      board,
      stacks: [800, 800],
      bets: [0, 0],
      pot,
      smallBlind: 50,
      bigBlind: 100,
      legal: [{ kind: "check" }, { kind: "raise", min: 100, max: 800 }],
      history: [],
      actor: 0,
      originPlayers: 2,
      street: 3,
      active: [true, true],
      dealerSeat: 1,
      startingStacks: [1050, 1050],
    };
    const times: number[] = [];
    let method;
    for (let i = 0; i < 4; i++) {
      const t = performance.now();
      const row = decisionDistribution(
        opening,
        splitCombo(combos[0]),
        spot,
        "balanced",
      );
      method = row.method;
      times.push(performance.now() - t);
      assert.equal(method, size <= 64 ? "river" : "equity");
    }
    return { size, method, times };
  });
}

const games = [165, 250, 375, 500, 750, 1000].flatMap((bet) =>
  [1, 0.5].map((weight) => game(bet, weight)),
);
const again = game(500, 1);
assert.deepEqual(again, games[6]);
console.log(
  JSON.stringify({
    version: "practice-polar/1",
    board,
    games,
    legal,
    decisions,
    repeat: true,
    limits: limits(),
    peakNodeKiB: process.resourceUsage().maxRSS,
  }),
);
