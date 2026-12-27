import { test } from "node:test";
import assert from "node:assert/strict";
import {
  practicalCombos,
  practicalEquity,
} from "../../engines/policy-core/practical.ts";
import type { PublicObservation } from "../../engines/policy-core/live.ts";
import {
  publicBeliefs,
  madePercentiles,
  type PublicSpot,
} from "../../runtime/game/practice-belief.ts";
import { decisionDistribution } from "../../runtime/game/practice-policy.ts";
import {
  legalPracticeAction,
  samplePractice,
} from "../../runtime/game/practice-opponent.ts";
import { draw, splitCombo } from "../../runtime/game/practice-deal.ts";

const board = ["2c", "8s", "Jh", "3c", "4d"];
const root: PublicSpot = {
  board,
  stacksCbb: [500, 500],
  potCbb: 500,
  minBetCbb: 100,
  betPotFractions: [0.5, 0.66, 1],
  ranges: [{ AcAd: 1, "6c6d": 1 }, { "7c7h": 1 }],
};
const state: PublicObservation = {
  board,
  stacks: [500, 500],
  bets: [0, 0],
  pot: 500,
  smallBlind: 50,
  bigBlind: 100,
  legal: [{ kind: "check" }, { kind: "raise", min: 100, max: 500 }],
  history: [],
  actor: 0,
  originPlayers: 2,
  street: 3,
  active: [true, true],
  dealerSeat: 1,
  startingStacks: [750, 750],
};
const faced = (amount: number): PublicObservation => ({
  ...state,
  actor: 1,
  bets: [amount, 0],
  stacks: [500 - amount, 500],
  pot: 500 + amount,
  history: [{ actor: 0, street: 3, kind: "raise", amount }],
  legal: [
    { kind: "fold" },
    { kind: "call", amount },
    ...(amount === 500
      ? []
      : [{ kind: "raise" as const, min: Math.min(500, 2 * amount), max: 500 }]),
  ],
});
const prob = (x: ReturnType<typeof decisionDistribution>, kind: string) =>
  x.frequencies[x.actions.findIndex((a) => a.kind === kind)] ?? 0;
test("same-street continuations preserve the mixed response in the polar river game", () => {
  const value = decisionDistribution(state, ["Ac", "Ad"], root, "balanced");
  const bluff = decisionDistribution(state, ["6c", "6d"], root, "balanced");
  const catchRow = decisionDistribution(
    faced(500),
    ["7c", "7h"],
    root,
    "balanced",
  );
  // Bet P. P/(P+P)=1/2 bluffs per value hand. A bluff gains P on a fold
  // and loses P on a call. Only the middle hand can be indifferent.
  const stats = [
    prob(value, "raise"),
    prob(bluff, "raise"),
    prob(catchRow, "call"),
  ];
  console.log("polar", stats, catchRow.method);
  assert.equal(catchRow.method, "river");
  assert(stats[0] > 0.98);
  assert(Math.abs(stats[1] - 0.5) < 0.05);
  assert(Math.abs(stats[2] - 0.5) < 0.05);
  const off = decisionDistribution(faced(499), ["7c", "7h"], root, "balanced");
  assert.equal(off.method, "local");
  assert(off.actions.every((a) => legalPracticeAction(faced(499), a)));
});

test("computed made-hand percentiles match enumeration with ties, blockers and tiny remaining weights", () => {
  const all = Object.fromEntries(
    practicalCombos.map((k, i) => [k, ((i % 25) + 1) / 25]),
  );
  const hand = Object.fromEntries(
    practicalCombos.filter((_, i) => i % 53 === 0).map((k) => [k, 1]),
  );
  const result = madePercentiles(hand, all, board);
  for (const [key, q] of result)
    assert(
      Math.abs(
        q - practicalEquity(splitCombo(key), board, all, 1, "check").equity,
      ) < 1e-11,
    );
  assert(result.size > 12);
  const tiny = madePercentiles(
    { "7c7h": 1 },
    { "7c7h": 1, "7hAs": 1, "6c6d": 1e-15, AcAd: 2e-15 },
    board,
  );
  assert(Math.abs(tiny.get("7c7h")! - 1 / 3) < 1e-12);
  assert.equal(madePercentiles({ "7c7h": 1 }, { "7c7h": 1 }, board).size, 0);
});
test("opponent beliefs use public actions only, with no lookahead, opponent cards or secret randomness", () => {
  const prefix = publicBeliefs(root, faced(500));
  assert(prefix[0].AcAd > prefix[0]["6c6d"] && prefix[0]["6c6d"] > 0);
  assert.equal(root.ranges[0]["6c6d"], 1);
  const s = faced(500);
  const withHidden = {
    ...s,
    holes: [
      ["Ac", "Ad"],
      ["7c", "7h"],
    ],
    seed: "a",
    boardFuture: ["Ad"],
    solution: { answer: "fold" },
    history: s.history.map((x) => ({ ...x, privateCombo: "AcAd" })),
  };
  const other = {
    ...s,
    holes: [
      ["6c", "6d"],
      ["7c", "7h"],
    ],
    seed: "b",
    boardFuture: ["9h"],
    solution: { answer: "call" },
  };
  for (const name of [
    "balanced",
    "aggressive",
    "loose",
    "tight",
    "pool",
    "teacher",
  ] as const) {
    assert.deepEqual(
      decisionDistribution(withHidden, ["7c", "7h"], root, name),
      decisionDistribution(other, ["7c", "7h"], root, name),
    );
  }
  const flop = board.slice(0, 3);
  const x: PublicSpot = { ...root, board: flop };
  const start: PublicObservation = { ...state, street: 1, board: flop };
  const checks: PublicObservation = {
    ...start,
    street: 2,
    board: board.slice(0, 4),
    history: [
      { actor: 0, street: 1, kind: "check" },
      { actor: 1, street: 1, kind: "check" },
    ],
  };
  const a = publicBeliefs(x, checks);
  const b = publicBeliefs(x, { ...checks, board: [...flop, "Qh"] });
  assert.deepEqual(a, b);
  const blocked = publicBeliefs(x, { ...checks, board: [...flop, "Ac"] });
  assert.equal(blocked[0].AcAd, undefined);
  assert.equal(blocked[0]["6c6d"], a[0]["6c6d"]);
  assert.throws(() => publicBeliefs(x, { ...checks, stacks: [501, 499] }));
});

test("custom samples use exactly the declared frequencies and only legal actions", () => {
  const s = faced(175);
  const row = decisionDistribution(s, ["7c", "7h"], root, "custom", {
    kind: "custom",
    betPct: 60,
    foldPct: 15,
    raisePct: 40,
  });
  assert.equal(prob(row, "raise"), 0.4);
  assert.equal(prob(row, "fold"), 0.15);
  const counts = { raise: 0, fold: 0, call: 0, check: 0 };
  for (let i = 0; i < 8000; i++) {
    const picked = samplePractice(row, draw("sample", "action", i));
    assert(legalPracticeAction(s, picked));
    counts[picked.kind]++;
  }
  for (const kind of ["fold", "raise", "call"])
    assert(
      Math.abs(counts[kind as keyof typeof counts] / 8000 - prob(row, kind)) <
        0.025,
    );
  const noRaise = decisionDistribution(
    faced(500),
    ["7c", "7h"],
    root,
    "custom",
    { kind: "custom", betPct: 60, foldPct: 15, raisePct: 40 },
  );
  assert.equal(prob(noRaise, "call"), 0.85);
  assert.throws(() =>
    samplePractice({ ...row, frequencies: [0.4, 0.2, 0.5] }, 0.4),
  );
});
