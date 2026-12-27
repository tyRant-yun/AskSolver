import { test } from "node:test";
import assert from "node:assert/strict";
import type { PublicObservation } from "../../engines/policy-core/live.ts";
import { practicalCombos } from "../../engines/policy-core/practical.ts";
import type { PublicSpot } from "../../runtime/game/practice-belief.ts";
import {
  practiceDecision,
  currentPracticeHash,
  verifySearchReceipt,
} from "../../runtime/game/practice-policy.ts";
import { legalPracticeAction } from "../../runtime/game/practice-opponent.ts";
import { splitCombo } from "../../runtime/game/practice-deal.ts";
import { practiceTuning } from "../../src/modules/play/practice.ts";

const board = ["2c", "8s", "Jh", "3c", "4d"];
const prefs = { kind: "balanced", search: true, raises: true } as const;
const v3 = { kind: "balanced", search: true } as const;
const spot: PublicSpot = {
  board,
  potCbb: 1000,
  stacksCbb: [2300, 2300],
  minBetCbb: 100,
  betPotFractions: [0.5, 0.66, 0.5],
  ranges: [{ AcAd: 1, "6c6d": 1 }, { "7c7h": 1 }],
};
function state(
  targets: number[] = [],
  checked = false,
  stacks = [2300, 2300],
): PublicObservation {
  const bets = [0, 0];
  const history: PublicObservation["history"] = [];
  if (checked) history.push({ actor: 0, kind: "check", street: 3 });
  let actor = Number(checked);
  for (const amount of targets) {
    history.push({ actor, kind: "raise", street: 3, amount });
    bets[actor] = amount;
    actor = 1 - actor;
  }
  const last = targets.at(-1) ?? 0;
  const increment = Math.max(100, last - (targets.at(-2) ?? 0));
  return {
    board,
    actor,
    bets,
    history,
    stacks: stacks.map((v, i) => v - bets[i]),
    pot: 1000 + bets[0] + bets[1],
    street: 3,
    originPlayers: 2,
    dealerSeat: 1,
    active: [true, true],
    smallBlind: 50,
    bigBlind: 100,
    startingStacks: stacks.map((v) => v + 500),
    legal: [
      ...(last
        ? [
            { kind: "fold" as const },
            {
              kind: "call" as const,
              amount: Math.min(last, stacks[actor]) - bets[actor],
            },
          ]
        : [{ kind: "check" as const }]),
      ...(last < Math.min(...stacks)
        ? [
            {
              kind: "raise" as const,
              min: Math.min(stacks[actor], last + increment),
              max: stacks[actor],
            },
          ]
        : []),
    ],
  };
}
const choose = (
  s: PublicObservation,
  root = spot,
  hand = Object.keys(root.ranges[s.actor])[0],
  signal?: AbortSignal,
) => practiceDecision(s, splitCombo(hand), root, "balanced", prefs, signal);

test("river re-raises use one consistent public strategy to the last short all-in", async () => {
  const targets = [500, 1500, 2300];
  for (const checked of [false, true]) {
    for (let i = 0; i <= targets.length; i++) {
      const s = state(targets.slice(0, i), checked);
      const r = await choose(s);
      assert.equal(r.method, "sweep");
      const receipt = r.search;
      assert(receipt?.status === "raises");
      assert.deepEqual(receipt.targetsCbb, targets);
      assert(r.actions.every((a) => legalPracticeAction(s, a)));
      assert.equal(
        r.actions.find((a) => a.kind === "raise")?.amount,
        targets[i],
      );
      assert(r.frequencies.every((v) => v >= 0 && v <= 1));
      assert(Math.abs(r.frequencies.reduce((a, b) => a + b, 0) - 1) < 1e-12);
      assert.deepEqual(
        await choose({
          ...s,
          holes: [["Jc", "Jd"]],
          seed: "other",
          deck: ["As"],
        } as PublicObservation),
        r,
      );
      verifySearchReceipt(s, spot, r.actions[0], receipt, prefs);
      assert.throws(
        () =>
          verifySearchReceipt(
            s,
            spot,
            r.actions[0],
            { ...receipt, rounds: 16 },
            prefs,
          ),
        /记录/,
      );
    }
  }
});

test("off-tree price, incomplete raise menu and mismatched stacks are explicit", async () => {
  assert(practiceTuning.safeParse(prefs).success);
  assert(!practiceTuning.safeParse({ ...prefs, search: false }).success);
  const s = state([500, 1501]);
  assert.deepEqual((await choose(s)).search, { status: "v2", reason: "price" });
  const menu = state([500]);
  menu.legal = menu.legal.filter((x) => x.kind !== "raise");
  assert.deepEqual((await choose(menu)).search, {
    status: "v2",
    reason: "menu",
  });
  const odd: PublicSpot = { ...spot, stacksCbb: [2300, 2500] };
  assert.deepEqual(
    (await choose(state([], false, odd.stacksCbb), odd)).search,
    { status: "v2", reason: "stacks" },
  );
  const deep: PublicSpot = {
    ...spot,
    stacksCbb: [20000, 20000],
    betPotFractions: [0.5, 0.5, 0.1],
  };
  assert.deepEqual(
    (await choose(state([], false, deep.stacksCbb), deep)).search,
    { status: "v2", reason: "depth" },
  );
  const before = await practiceDecision(
    state(),
    ["Ac", "Ad"],
    spot,
    "balanced",
    v3,
  );
  assert.deepEqual(before.search, { status: "v2", reason: "deeper" });
  assert.notEqual(
    currentPracticeHash("balanced", prefs),
    currentPracticeHash("balanced", v3),
  );
});

test("re-raises keep physical blockers, near-empty ranges and the public work budget", async () => {
  const filtered = practicalCombos.filter(
    (h) => !board.some((c) => h.includes(c)),
  );
  const rounds = [];
  for (const n of [64, 65, 1081]) {
    const slice = Object.fromEntries(
      filtered.slice(0, n).map((h, i) => [h, i === 64 ? 0.0001 : 1]),
    );
    const root: PublicSpot = { ...spot, ranges: [slice, slice] };
    const result = await choose(state([500]), root, filtered[1]);
    assert(result.search?.status === "raises");
    rounds.push(result.search.rounds);
  }
  assert.equal(rounds[0], rounds[1]);
  assert(rounds[2] > 0 && rounds[2] < rounds[0]);
  const tiny: PublicSpot = {
    ...spot,
    ranges: [{ "7c7h": 1, "7cAs": 1, AcAd: 1e-17 }, { "7c7h": 1 }],
  };
  const v = await choose(state([500]), tiny);
  assert(v.frequencies[v.actions.findIndex((a) => a.kind === "fold")] > 0.999);
  await assert.rejects(
    choose(state(), { ...spot, ranges: [{ AcAd: 1 }, { AcAd: 1 }] }),
    /相容/,
  );
  const ctl = new AbortController();
  const run = choose(state(), spot, "AcAd", ctl.signal);
  ctl.abort();
  await assert.rejects(run, /取消/);
});
