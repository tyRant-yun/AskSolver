import assert from "node:assert/strict";
import test from "node:test";
import {
  spot,
  type LineSeat,
  type SolvePlan,
  type Spot,
} from "../../contracts/research-solve.ts";
import {
  extraFigures,
  rangeMetrics,
  rangeAssumptions,
} from "../../runtime/research/agent-result.ts";
import { compileSolve, rangePreview } from "../../runtime/research/model.ts";

const ranges = {
  kind: "threeBet",
  openPct: 40,
  threeBetTopPct: 12,
  threeBetMixPct: 75,
  fourBetTopPct: 5,
  fourBetMixPct: 50,
  callPct: 25,
  callBasis: "open",
} as const;
const flop: Spot = {
  board: ["Ah", "7s", "4d"],
  ranges,
  hero: { seat: 0, combo: "7c7d" },
};
test("range inputs and next steps stay visible without trusting model numbers", () => {
  const hint = rangeAssumptions(ranges, { read: "current", plans: false }, false);
  assert.match(hint, /前 12% 中以 75% 频率 3bet/);
  assert.match(hint, /前 5% 中以 50% 频率 4bet/);
  assert.match(hint, /当前研究.*允许提出计算方案.*确认/);
  assert.match(rangeAssumptions(ranges, { read: "library", plans: false }, true), /Library.*Allow previews.*confirmation/);
  assert.doesNotMatch(rangeAssumptions(ranges, { read: "current", plans: true }, false), /允许提出计算方案/);
  assert(extraFigures("模型建议下注 91.731%", [ranges, hint]));
});

const street: SolvePlan["streets"][number] = {
  oopBetsPct: [33.33, 75],
  ipBetsPct: [50],
  raiseCap: 2,
  raises: ["2.5x", "60%", "jam"],
};
const checks = { oopBetsPct: [], ipBetsPct: [], raiseCap: 0, raises: [] };
const plan: SolvePlan = {
  ...flop,
  kind: "solve",
  name: "BB 77 对 BTN",
  potBb: 20.5,
  stackBb: 90,
  streets: [street, checks, { ...checks, ipBetsPct: [125] }],
  mode: "standard",
  bits: 32,
  threads: 1,
  rounds: 30,
  maxSeconds: 20,
  targetPctPot: 0.5,
  audit: true,
};
function near(value: number | null, expected: number) {
  assert.ok(value !== null && Math.abs(value - expected) < 1e-9, String(value));
}
function weights(line: string) {
  return Object.fromEntries(
    line.split(",").map((entry): [string, number] => {
      const [combo, value] = entry.split(":");
      return [combo, Number(value)];
    }),
  );
}
function invalid(run: () => unknown) {
  assert.throws(run, { code: "INVALID_INPUT" });
}

test("3bet and call use physical weights, all/open denominators and disjoint opener actions", () => {
  const { frame, summary } = compileSolve(plan);
  assert.deepEqual(summary, rangePreview(flop));
  assert.equal(summary.callBasis, "open");
  assert.equal(summary.hero?.weight, 0.75);
  const a = summary.actions;
  assert.ok(a);
  near(a.open.weightedCombos, 530.4);
  near(a.threeBet.weightedCombos, 119.34);
  near(a.threeBet.allPct, 9);
  near(a.fourBet.weightedCombos, 33.15);
  near(a.fourBet.openPct, 6.25);
  near(a.call.weightedCombos, 132.6);
  near(a.call.allPct, 10);
  near(a.call.openPct, 25);
  near(a.fold.openPct, 68.75);
  near(
    a.fold.weightedCombos + a.call.weightedCombos + a.fourBet.weightedCombos,
    a.open.weightedCombos,
  );
  near(summary.oop.inputWeightedCombos, a.threeBet.weightedCombos);
  near(summary.ip.inputWeightedCombos, a.call.weightedCombos);
  const [, , , , , oop, ip] = frame.split("\n");
  assert.equal(weights(oop)["7d7c"], 0.75);
  assert.equal(weights(ip)["AsAd"], 0.5);
  // The other seat keeps hands blocked by Hero. Only the public board filters both ranges.
  assert.equal(weights(ip)["7d7c"], 1);
  assert.ok(!Object.hasOwn(weights(ip), "AsAh"));
  assert.equal(Object.keys(weights(ip)).length, summary.ip.effectiveCount);
  const all = rangePreview({
    ...flop,
    ranges: { ...ranges, callBasis: "all", callPct: 25 },
  });
  near(all.actions?.call.weightedCombos ?? null, 331.5);
  near(all.actions?.call.openPct ?? null, 62.5);
});

test("partial hand classes retain every suit, even at the 4bet budget boundary", () => {
  const partial = compileSolve({
    ...plan,
    board: ["2c", "7d", "Jh"],
    hero: { seat: 0, combo: "AdAs" },
    ranges: {
      ...ranges,
      openPct: 1,
      threeBetTopPct: 0.2,
      threeBetMixPct: 50,
      fourBetTopPct: 0.1,
      fourBetMixPct: 100,
      callBasis: "all",
      callPct: 0.9,
    },
  });
  const [, , , , , oop, ip] = partial.frame.split("\n");
  assert.equal(Object.keys(weights(oop)).length, 6);
  for (const [combo, weight] of Object.entries(weights(oop))) {
    near(weight, 1.326 / 6);
    near(weights(ip)[combo], 1 - 1.326 / 6);
  }
  near(partial.summary.actions?.fold.weightedCombos ?? null, 0);
  invalid(() =>
    rangePreview({
      ...flop,
      ranges: { ...ranges, fourBetTopPct: 41 },
    }),
  );
  invalid(() =>
    rangePreview({
      ...flop,
      ranges: { ...ranges, callBasis: "all", callPct: 37.51 },
    }),
  );
  invalid(() =>
    rangePreview({
      ...flop,
      ranges: { ...ranges, callPct: 94 },
    }),
  );
});

test("explicit mixed ranges, board blockers and Hero validation never narrow the solver inputs", () => {
  const explicit: Spot = {
    ...flop,
    ranges: { kind: "explicit", oop: "77:37.125 AA", ip: "7c7d KQs:25" },
  };
  const summary = rangePreview(explicit);
  assert.equal(summary.actions, null);
  assert.equal(summary.oop.inputCount, 12);
  assert.equal(summary.oop.blockedCount, 6);
  assert.equal(summary.oop.effectiveCount, 6);
  near(summary.oop.effectiveWeightedCombos, 3 + 3 * 0.37125);
  near(summary.hero?.weight ?? null, 0.37125);
  const original = compileSolve({ ...plan, ...explicit });
  const withoutHero = compileSolve({ ...plan, ...explicit, hero: undefined });
  assert.equal(original.frame, withoutHero.frame);
  for (const combo of ["7s7d", "7c7c", "KcKd"])
    invalid(() => rangePreview({ ...explicit, hero: { seat: 0, combo } }));
  invalid(() => rangePreview({ ...explicit, board: ["Ah", "Ah", "4d"] }));
  for (const ip of ["7c7d", "AhAc", "KQs KsQs", "AK+", "KcKd:0"])
    invalid(() =>
      rangePreview({
        ...explicit,
        ranges: { kind: "explicit", oop: "AA 77", ip },
      }),
    );
});

function lineSpot(oop: LineSeat, ip: LineSeat = { base: "QQ" }): Spot {
  return { board: flop.board, ranges: { kind: "line", oop, ip } };
}

test("OOP opener and polar IP 3bettor preserve independent weights through preview and compilation", () => {
  const input = lineSpot(
    {
      base: "AA:50 KK:25",
      overrides: [
        { hands: "KK", pct: 0 },
        { hands: "AdAs", pct: 80 },
        { hands: "6c5c", pct: 35.125 },
      ],
      steps: [
        { target: "open", pct: 50, groups: [{ hands: "AsAd", pct: 75 }] },
        {
          target: "call",
          rival: "4bet",
          pct: 20,
          rivalPct: 30,
          groups: [{ hands: "AA", pct: 10, rivalPct: 80 }],
        },
      ],
      trace: ["AdAs", "AhAc", "KdKc", "6c5c"],
    },
    {
      base: { topPct: 0.2 },
      overrides: [{ hands: "A5s", pct: 30 }],
      steps: [{ target: "3bet", pct: 75, groups: [{ hands: "A5s", pct: 20 }] }],
    },
  );
  input.hero = { seat: 0, combo: "AsAd" };
  const { frame, summary } = compileSolve({ ...plan, ...input });
  assert.deepEqual(summary, rangePreview(input));
  assert.equal(summary.actions, null);
  assert.ok(summary.line);
  const { oop, ip } = summary.line;
  near(oop.base.weightedCombos, 4.5);
  near(oop.start.weightedCombos, 3.3 + 0.35125);
  near(ip.base.allPct, 0.2);
  near(ip.start.weightedCombos, 2.652 + 1.2);
  const [open, call] = oop.steps;
  assert.deepEqual(open.input, oop.start);
  assert.equal(open.rival, null);
  near(open.competing.weightedCombos, 0);
  const opened = 1.85 + 0.35125 / 2;
  const called = 1.85 * 0.1 + (0.35125 / 2) * 0.2;
  near(open.taken.weightedCombos, opened);
  near(call.input.weightedCombos, opened);
  near(call.taken.inputPct, (called / opened) * 100);
  near(call.taken.allPct, (called / 1326) * 100);
  near(call.competing.weightedCombos, 1.85 * 0.8 + (0.35125 / 2) * 0.3);
  for (const step of [...oop.steps, ...ip.steps]) {
    const { taken, competing, remaining } = step;
    near(
      taken.weightedCombos +
        competing.weightedCombos +
        remaining.weightedCombos,
      step.input.weightedCombos,
    );
    near(taken.inputPct + competing.inputPct + remaining.inputPct, 100);
  }
  near(summary.oop.inputWeightedCombos, called);
  near(summary.oop.effectiveWeightedCombos, called - 3 * 0.025);
  assert.equal(summary.oop.blockedCount, 3);
  const [hero, blocked, removed, added] = oop.trace;
  assert.equal(hero.combo, "AsAd");
  near(hero.baseWeight, 0.5);
  near(hero.startWeight, 0.8);
  near(hero.steps[1].input, 0.6);
  near(hero.steps[1].taken, 0.06);
  near(hero.steps[1].competing, 0.48);
  near(hero.steps[1].remaining, 0.06);
  near(summary.hero?.weight ?? null, 0.06);
  assert.equal(blocked.blocked, true);
  near(blocked.steps[1].taken, 0.025);
  near(blocked.effectiveWeight, 0);
  assert.equal(removed.blocked, false);
  near(removed.baseWeight, 0.25);
  near(removed.startWeight, 0);
  near(removed.steps[1].input, 0);
  near(added.baseWeight, 0);
  const left = weights(frame.split("\n")[5]);
  const right = weights(frame.split("\n")[6]);
  assert.equal(Object.keys(left).length, 4);
  assert.equal(left.AsAd, hero.effectiveWeight);
  assert.equal(left["6c5c"], added.effectiveWeight);
  near(left.AsAc, 0.025);
  assert.ok(!Object.hasOwn(left, blocked.combo));
  assert.ok(!Object.hasOwn(left, removed.combo));
  near(right.AsAd, (2.652 / 6) * 0.75);
  near(right.As5s, 0.3 * 0.2);
});

test("line steps keep tiny weights and group defaults cannot revive zero reach", () => {
  const tiny = lineSpot({
    base: "AA:0.000001 KK",
    steps: [
      { target: "open", pct: 0, groups: [{ hands: "AA", pct: 0.00001 }] },
      {
        target: "call",
        rival: "raise",
        pct: 25,
        rivalPct: 75,
        groups: [{ hands: "AA KK", pct: 50 }],
      },
    ],
    trace: ["AsAc", "KsKc"],
  });
  const { frame, summary } = compileSolve({
    ...plan,
    ...tiny,
    hero: undefined,
  });
  assert.ok(summary.line);
  const [aa, kk] = summary.line.oop.trace;
  near(aa.effectiveWeight / 5e-16, 1);
  assert.equal(weights(frame.split("\n")[5]).AsAc, aa.effectiveWeight);
  assert.equal(aa.steps[1].competing, 0);
  assert.equal(kk.effectiveWeight, 0);
  assert.equal(summary.oop.inputCount, 6);
  assert.equal(summary.line.ip.steps.length, 0);
});

test("line rejects ambiguous selectors, invalid mixes, empty reaches and duplicate traces", () => {
  const base = "AA";
  const step = { target: "call", pct: 20 };
  const overlap = [
    { hands: "AA", pct: 50 },
    { hands: "AdAs", pct: 0 },
  ];
  const bad: LineSeat[] = [
    { base: "AA AdAs" },
    { base, overrides: overlap },
    { base, overrides: [{ hands: "AA:20", pct: 50 }] },
    { base, overrides: [{ hands: "AA", pct: 0 }] },
    { base, overrides: [{ hands: ", ", pct: 100 }] },
    { base, steps: [{ ...step, groups: overlap }] },
    { base, steps: [{ ...step, rival: "CALL" }] },
    { base, steps: [{ ...step, rivalPct: 20 }] },
    { base, steps: [{ ...step, rival: "raise", rivalPct: 80.00001 }] },
    {
      base,
      steps: [
        {
          ...step,
          rival: "raise",
          groups: [{ hands: "KK", pct: 99.999, rivalPct: 0.002 }],
        },
      ],
    },
    {
      base,
      steps: [
        { ...step, pct: 0 },
        { ...step, pct: 100 },
      ],
    },
    { base, trace: ["AdAs", "AsAd"] },
    { base, trace: ["AsAs"] },
    { base: "AhAc" },
  ];
  for (const oop of bad) invalid(() => rangePreview(lineSpot(oop)));
  for (const oop of [
    { base: { topPct: 10, explicit: "AA" } },
    { base, steps: [{ ...step, extra: 0 }] },
    { base, steps: Array(9).fill(step) },
    { base, overrides: Array(65).fill({ hands: "AA", pct: 100 }) },
    {
      base,
      steps: [{ ...step, groups: Array(65).fill({ hands: "AA", pct: 10 }) }],
    },
    { base, trace: Array(17).fill("AsAd") },
  ]) {
    const ranges = { kind: "line", oop, ip: { base: "QQ" } };
    assert.equal(spot.safeParse({ board: flop.board, ranges }).success, false);
  }
});

test("Compact frame starts on the selected street with the two real menus and symmetric raises", () => {
  const expected = [
    "2/3333,7500/5000/25000x,6000,jam/25000x,6000,jam",
    "0/-/-/-/-",
    "0/-/12500/-/-",
  ];
  const board = [...plan.board, "2c", "6s"];
  for (let skip = 0; skip < 3; skip++) {
    const current = board.slice(0, 3 + skip);
    const { frame } = compileSolve({
      ...plan,
      board: current,
      streets: plan.streets.slice(skip),
    });
    const lines = frame.split("\n");
    assert.deepEqual(lines.slice(0, 5), [
      "riverline-current/2",
      current.join(","),
      "2050",
      "9000",
      "100",
    ]);
    assert.deepEqual(lines.slice(7), [...expected.slice(skip), ""]);
  }
});

test("invalid or contradictory menus and amounts fail instead of being rounded or discarded", () => {
  invalid(() => compileSolve({ ...plan, streets: [street] }));
  invalid(() => compileSolve({ ...plan, potBb: 20.555 }));
  invalid(() => compileSolve({ ...plan, stackBb: 0 }));
  for (const patch of [
    { raiseCap: 0 },
    { raises: [] },
    { raiseCap: 5 },
    { raises: ["2x", "2.00x"] },
    { raises: ["1x"] },
    { raises: ["33.333%"] },
    { oopBetsPct: [12.345] },
    { ipBetsPct: [25, 25] },
    { ipBetsPct: [], oopBetsPct: [] },
  ])
    invalid(() =>
      compileSolve({
        ...plan,
        streets: [{ ...street, ...patch }, checks, checks],
      }),
    );
});

test("absolute continuation band reserves 4bets per combo and compiles the same ranges", () => {
  const bands = {
    kind: "threeBetBands",
    openPct: 50,
    threeBetTopPct: 20,
    threeBetMixPct: 80,
    continueTopPct: 30,
    fourBetTopPct: 5,
    fourBetMixPct: 90,
  } as const;
  const settings = {
    ...plan,
    board: ["9c", "6s", "2d"],
    hero: { seat: 0, combo: "7h7c" } as const,
    ranges: bands,
  };
  const { frame, summary } = compileSolve(settings);
  assert.deepEqual(
    summary,
    rangePreview({ board: settings.board, hero: settings.hero, ranges: bands }),
  );
  assert(summary.actions);
  near(summary.actions.call.allPct, 25.5);
  near(summary.actions.call.openPct, 51);
  near(summary.actions.fourBet.weightedCombos, 59.67);
  near(summary.actions.fold.weightedCombos, 265.2);
  near(summary.oop.inputWeightedCombos, 212.16);
  near(summary.ip.inputWeightedCombos, 338.13);
  const table = rangeMetrics(summary);
  assert.match(table!, /IP 继续 397.800/);
  const evidence = [settings.ranges, summary, table];
  assert(!extraFigures("IP跟注338.13，弃牌265.20，继续397.8", evidence));
  assert(extraFigures("继续369.4，弃牌174", evidence));
  const ip = weights(frame.split("\n")[6]);
  near(ip["AsAd"], 0.1);
  near(ip["7h7c"], 1);
  invalid(() =>
    compileSolve({ ...settings, ranges: { ...bands, continueTopPct: 51 } }),
  );
  invalid(() =>
    compileSolve({ ...settings, ranges: { ...bands, continueTopPct: 4 } }),
  );
  invalid(() =>
    compileSolve({
      ...settings,
      ranges: { ...bands, continueTopPct: 5, fourBetMixPct: 100 },
    }),
  );
});
