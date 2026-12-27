import { test } from "node:test";
import assert from "node:assert/strict";
import { practicalCombos } from "../../engines/policy-core/practical.ts";
import type { PublicObservation } from "../../engines/policy-core/live.ts";
import * as bot from "../../runtime/game/practice-policy.ts";
import { solveRiverJam } from "../../runtime/game/practice-sweep.ts";
import { legalPracticeAction } from "../../runtime/game/practice-opponent.ts";
import { splitCombo } from "../../runtime/game/practice-deal.ts";
import type { PublicSpot } from "../../runtime/game/practice-belief.ts";
import { practiceTuning } from "../../src/modules/play/practice.ts";

const board = ["2c", "8s", "Jh", "3c", "4d"];
const spot: PublicSpot = {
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
const faced = (amount: number, checked = false): PublicObservation => ({
  ...state,
  actor: checked ? 0 : 1,
  bets: checked ? [0, amount] : [amount, 0],
  stacks: checked ? [500, 500 - amount] : [500 - amount, 500],
  pot: 500 + amount,
  history: [
    ...(checked ? [{ actor: 0, street: 3, kind: "check" as const }] : []),
    { actor: checked ? 1 : 0, street: 3, kind: "raise", amount },
  ],
  legal: [
    { kind: "fold" },
    { kind: "call", amount },
    ...(amount === 500
      ? []
      : [{ kind: "raise" as const, min: Math.min(500, 2 * amount), max: 500 }]),
  ],
});
const on = { kind: "balanced", search: true } as const;
const deck = practicalCombos.filter((k) => !board.some((c) => k.includes(c)));
const wide = (n: number) =>
  Object.fromEntries(
    deck.slice(0, n).map((k, i) => [k, i === 64 ? 0.0001 : 1]),
  );
const choose = (
  s: PublicObservation,
  key: string,
  root: PublicSpot = spot,
  signal?: AbortSignal,
) => bot.practiceDecision(s, splitCombo(key), root, "balanced", on, signal);
const probability = (r: Awaited<ReturnType<typeof choose>>, kind: string) =>
  r.frequencies[r.actions.findIndex((a) => a.kind === kind)];

test("a tiny extra physical row must not switch the candidate from search to equity", async () => {
  const methods = [],
    rounds = [];
  for (const n of [64, 65, 1081]) {
    const range = wide(n),
      config: PublicSpot = { ...spot, ranges: [range, range] };
    const old = bot.decisionDistribution(
      state,
      splitCombo(deck[1]),
      config,
      "balanced",
    );
    methods.push(old.method);
    if (n === 64) await assert.rejects(choose(state, deck[0], config), /相容/);
    const next = await bot.practiceDecision(
      state,
      splitCombo(deck[1]),
      config,
      "balanced",
      on,
    );
    assert.equal(next.method, "sweep", String(n));
    assert(next.search?.status === "used");
    rounds.push(next.search.rounds);
    assert(next.actions.every((a) => legalPracticeAction(state, a)));
    assert(Math.abs(next.frequencies.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  }
  assert.deepEqual(methods, ["river", "equity", "equity"]);
  assert.equal(rounds[0], rounds[1]);
  assert(rounds[2] > 0 && rounds[2] < rounds[0]);
});

test("four decisions share the street start, blocked rows and tiny compatible mass", async () => {
  const hidden = {
    ...state,
    seed: "private",
    holes: [
      ["As", "Ad"],
      ["Tc", "9d"],
    ],
    deck: ["9s"],
  };
  const value = await choose(state, "AcAd"),
    bluff = await choose(state, "6c6d");
  const call = await choose(faced(500), "7c7h");
  assert(probability(value, "raise") > 0.99);
  assert(Math.abs(probability(bluff, "raise") - 0.5) < 0.025);
  assert(Math.abs(probability(call, "call") - 0.5) < 0.025);
  assert.deepEqual(await choose(hidden, "6c6d"), bluff);
  const reversed: PublicSpot = {
    ...spot,
    ranges: [spot.ranges[1], spot.ranges[0]],
  };
  const check: PublicObservation = {
    ...state,
    actor: 1,
    history: [{ actor: 0, street: 3, kind: "check" }],
  };
  assert(
    Math.abs(
      probability(await choose(check, "6c6d", reversed), "raise") - 0.5,
    ) < 0.025,
  );
  assert(
    Math.abs(
      probability(await choose(faced(500, true), "7c7h", reversed), "call") -
        0.5,
    ) < 0.025,
  );
  const tiny: PublicSpot = {
    ...spot,
    ranges: [{ "7c7h": 1 }, { "7c7h": 1, "7hAs": 1, "6c6d": 1e-17 }],
  };
  assert(
    probability(await choose(faced(500, true), "7c7h", tiny), "call") > 0.99,
  );
  await assert.rejects(
    choose(state, "7c7h", { ...tiny, ranges: [{ "7c7h": 1 }, { "7c7h": 1 }] }),
    /相容/,
  );
});

test("an actual new price or deeper tree cannot use the effective jam solution", async () => {
  assert(practiceTuning.safeParse(on).success);
  assert.notEqual(
    bot.currentPracticeHash("balanced", on),
    bot.currentPracticeHash("balanced"),
  );
  const wrong = await choose(faced(499), "7c7h");
  assert.equal(wrong.method, "local");
  assert.deepEqual(wrong.search, { status: "v2", reason: "price" });
  assert(wrong.actions.every((a) => legalPracticeAction(faced(499), a)));
  const other = await choose(state, "AcAd", {
    ...spot,
    betPotFractions: [0.5, 0.5, 0.5],
  });
  assert.deepEqual(other.search, { status: "v2", reason: "deeper" });
  assert.equal(other.actions.find((a) => a.kind === "raise")?.amount, 250);
  assert.deepEqual(
    await bot.practiceDecision(state, ["Ac", "Ad"], spot, "balanced"),
    bot.decisionDistribution(state, ["Ac", "Ad"], spot, "balanced"),
  );
  assert.equal(
    (await bot.practiceDecision(state, ["Ac", "Ad"], spot, "loose")).method,
    "style",
  );
});

test("short call uses the contestable price and stops on cancellation", async () => {
  const short: PublicSpot = { ...spot, stacksCbb: [500, 40] };
  const s: PublicObservation = {
    ...state,
    stacks: [500, 40],
    startingStacks: [750, 290],
  };
  const bet = await choose(s, "AcAd", short);
  assert.equal(bet.actions.find((a) => a.kind === "raise")?.amount, 100);
  assert(bet.search?.status === "used" && bet.search.priceCbb === 40);
  const call: PublicObservation = {
    ...faced(100),
    stacks: [400, 40],
    startingStacks: s.startingStacks,
    legal: [{ kind: "fold" }, { kind: "call", amount: 40 }],
  };
  assert.deepEqual((await choose(call, "7c7h", short)).search, bet.search);
  const controller = new AbortController();
  const work = choose(state, "AcAd", spot, controller.signal);
  controller.abort();
  await assert.rejects(work, /取消/);
  await assert.rejects(
    solveRiverJam(
      board,
      spot.ranges,
      500,
      500,
      undefined,
      performance.now() - 1,
    ),
    /超时/,
  );
});
