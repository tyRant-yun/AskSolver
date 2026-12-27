import { test } from "node:test";
import assert from "node:assert/strict";
import type { PublicObservation } from "../../engines/policy-core/live.ts";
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
const menu = { extraBetBps: 3300, raiseBps: 5000, regularRaises: 2 };
const prefs = { kind: "balanced", search: true, menu } as const;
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

test("v5 keeps old opponents separate and limits the requested game before dealing", () => {
  assert(practiceTuning.safeParse(prefs).success);
  for (const changed of [
    { ...prefs, raises: true },
    { ...prefs, search: false },
    ...[
      { regularRaises: 4 },
      { regularRaises: -1 },
      { extraBetBps: 700 },
      { extraBetBps: 5000.5 },
      { raiseBps: 20001 },
      { raiseBps: 0 },
    ].map((x) => ({ ...prefs, menu: { ...menu, ...x } })),
  ])
    assert(!practiceTuning.safeParse(changed).success);
  const old = currentPracticeHash("balanced", {
    kind: "balanced",
    search: true,
    raises: true,
  });
  assert.notEqual(old, currentPracticeHash("balanced", prefs));
});
test("public multi-price river follows exact actions in both seats and short raises", async () => {
  for (const checked of [false, true])
    for (const [prefix, expected] of [
      [[], [330, 500, 2300]],
      [[500], [1500, 2300]],
      [[330], [1160, 2300]],
      [[330, 1160], [2300]],
      [[500, 1500, 2300], []],
    ] as const) {
      const s = state([...prefix], checked);
      const r = await choose(s);
      assert.equal(r.method, "sweep");
      const rec = r.search;
      assert(rec?.status === "menu");
      assert.deepEqual(rec.added, []);
      assert.deepEqual(rec.targetsCbb, expected);
      assert.deepEqual(
        r.actions.filter((a) => a.kind === "raise").map((a) => a.amount),
        expected,
      );
      assert(r.actions.every((a) => legalPracticeAction(s, a)));
      assert(r.frequencies.every((p) => p >= 0 && p <= 1));
      assert(Math.abs(1 - r.frequencies.reduce((a, b) => a + b, 0)) < 1e-12);
      assert.deepEqual(
        await choose({
          ...s,
          deck: ["3h"],
          holes: [["As", "Ac"]],
          seed: "not input",
        } as PublicObservation),
        r,
      );
      verifySearchReceipt(s, spot, r.actions[0], rec, prefs);
      assert.throws(
        () =>
          verifySearchReceipt(
            s,
            spot,
            r.actions[0],
            { ...rec, nodeCount: rec.nodeCount + 1 },
            prefs,
          ),
        /记录/,
      );
    }
});
test("on-path prices are inserted at their real node including unequal and oversized amounts", async () => {
  const root: PublicSpot = { ...spot, stacksCbb: [3033, 2300] };
  for (const [checked, targets, extra, expected] of [
    [false, [501], [[0, 501, 501]], [1502, 2300]],
    [true, [500, 1501], [[2, 1501, 1501]], [2300]],
    [true, [500, 2634], [[2, 2634, 2300]], []],
    [false, [3033], [[0, 3033, 2300]], []],
    [
      false,
      [242, 905],
      [
        [0, 242, 242],
        [1, 905, 905],
      ],
      [2300],
    ],
  ] as const) {
    const s = state([...targets], checked, root.stacksCbb);
    const r = await choose(s, root);
    const rec = r.search;
    assert(rec?.status === "menu");
    assert.equal(rec.effectiveCbb, 2300);
    assert.deepEqual(rec.targetsCbb, expected);
    assert.deepEqual(
      rec.added,
      extra.map(([step, toCbb, effectiveCbb]) => ({
        step,
        toCbb,
        effectiveCbb,
      })),
    );
    verifySearchReceipt(s, root, r.actions[0], rec, prefs);
    assert.throws(
      () =>
        verifySearchReceipt(
          s,
          root,
          r.actions[0],
          { ...rec, added: [] },
          prefs,
        ),
      /记录/,
    );
  }
});
test("minimum legal announcement can exceed the effective price, and unsupported menus stay explicit", async () => {
  const root: PublicSpot = { ...spot, stacksCbb: [500, 87] };
  const r = await choose(state([], false, root.stacksCbb), root);
  assert(r.search?.status === "menu");
  assert.deepEqual(r.search.targetsCbb, [100]);
  assert.equal(r.search.effectiveCbb, 87);
  const short = await choose(state([100], false, root.stacksCbb), root);
  assert(short.search?.status === "menu");
  assert.deepEqual(
    short.actions.map((a) => a.kind),
    ["fold", "call"],
  );
  const malformed = state([500]);
  malformed.legal = malformed.legal.filter((a) => a.kind !== "raise");
  assert.deepEqual((await choose(malformed)).search, {
    status: "v2",
    reason: "menu",
  });
  const long = state(Array.from({ length: 13 }, (_, i) => 100 * (i + 1)));
  assert.deepEqual((await choose(long)).search, {
    status: "v2",
    reason: "depth",
  });
});
test("a fold loses the chips already paid, never the uncalled price", async () => {
  const certain: PublicSpot = { ...spot, ranges: [{ AcAd: 1 }, { "7c7h": 1 }] };
  for (const line of [[2300], [500, 1500, 2300]]) {
    const r = await choose(state(line), certain);
    assert.deepEqual(
      r.actions.map((x) => x.kind),
      ["fold", "call"],
    );
    assert(
      r.frequencies[0] > 0.999,
      JSON.stringify({ line, p: r.frequencies }),
    );
  }
});

test("last call accounts for ties, blockers and even tiny legal alternatives", async () => {
  const s = state([2300]);
  const hold = (ranges: PublicSpot["ranges"]) => choose(s, { ...spot, ranges });
  assert.deepEqual(
    (await hold([{ AcAd: 1, "6c6d": 1e-16 }, { "7c7h": 1 }])).actions.map(
      (a) => a.kind,
    ),
    ["fold", "call"],
  );
  assert.deepEqual(
    (await hold([{ AcAd: 1, "7c7d": 1 }, { "7c7h": 1 }])).frequencies,
    [1, 0],
  );
  assert.deepEqual(
    (await hold([{ "6c6d": 1, "7s7d": 1 }, { "7c7h": 1 }])).frequencies,
    [0, 1],
  );
  // A tiny unblocked hand that beats us or loses prevents a certainty proof.
  const mixed = await hold([{ AcAd: 1, "6c6d": 1e-16 }, { "7c7h": 1 }]);
  assert(mixed.frequencies[0] > 0.999 && mixed.frequencies[1] > 0);
});
test("an interrupted multi-price search never selects a partial policy", async () => {
  const controller = new AbortController();
  const pending = choose(state(), spot, undefined, controller.signal);
  controller.abort();
  await assert.rejects(pending, /取消/);
});
