import assert from "node:assert/strict";
import test from "node:test";
import type { SolvePlan } from "../../contracts/research-solve.ts";
import { compileSolve } from "../../runtime/research/model.ts";
import {
  menuError,
  planTree,
  reviewTree,
} from "../../src/modules/analysis/tree-planner.ts";

const base: SolvePlan = {
  kind: "solve",
  name: "测试",
  board: ["Ah", "7d", "2c"],
  ranges: { kind: "explicit", oop: "QQ KK", ip: "JJ TT" },
  potBb: 10,
  stackBb: 35,
  streets: [],
  mode: "compact",
  bits: 32,
  threads: 1,
  rounds: 5,
  maxSeconds: 20,
  targetPctPot: 0.5,
  audit: true,
};

test("tiers keep the public spot and compile from each starting street", () => {
  for (const board of [
    base.board,
    [...base.board, "5d"],
    [...base.board, "5d", "Ks"],
  ]) {
    const plan = { ...base, board };
    const sizes = (["quick", "standard", "deep"] as const).map((tier) => {
      const { streets } = planTree(plan, tier, "srp-ip");
      assert.equal(streets.length, 6 - board.length);
      assert.ok(streets.every((street) => !menuError(street)));
      const { frame, summary } = compileSolve({ ...plan, streets });
      assert.deepEqual(summary.board, board);
      assert.equal(frame.trim().split("\n").length, 7 + streets.length);
      return streets[0].ipBetsPct.length;
    });
    assert.deepEqual(sizes, [1, 2, 3]);
    assert.deepEqual(plan.streets, []);
  }
});

test("public blockers, fractional arrival and board texture change the first menu", () => {
  const scenario = "srp-ip";
  const standard = planTree(base, "standard", scenario);
  assert.deepEqual(standard.streets[0].oopBetsPct, [50]);
  assert.match(standard.reasons.join(" "), /50% → 50% → 50%.*后手约 0 bb/);
  const weighted: SolvePlan = {
    ...base,
    ranges: {
      kind: "line",
      oop: {
        base: "AhAc AdAc KsKc",
        steps: [
          { target: "跟", pct: 75, groups: [{ hands: "AdAc", pct: 25 }] },
        ],
      },
      ip: { base: "JJ TT" },
    },
  };
  const rich = planTree(weighted, "standard", scenario);
  assert.match(rich.reasons.join(" "), /OOP 1 加权组合，成牌 25%/);
  assert.notDeepEqual(
    standard.streets[0].oopBetsPct,
    rich.streets[0].oopBetsPct,
  );
  const wet = planTree(
    { ...base, board: ["9d", "8d", "7c"] },
    "standard",
    scenario,
  );
  assert.notDeepEqual(standard.streets[0].ipBetsPct, wet.streets[0].ipBetsPct);
  assert.notDeepEqual(standard.streets[0].raises, wet.streets[0].raises);
  assert.notDeepEqual(
    standard.streets[0],
    planTree(base, "standard", "4bet-oop").streets[0],
  );
  assert.match(reviewTree(base).warnings.join(" "), /翻前/);
});

test("three-bet models preserve OOP initiative and report conflicting assumptions", () => {
  const plan: SolvePlan = {
    ...base,
    ranges: {
      kind: "threeBetBands",
      openPct: 50,
      threeBetTopPct: 12,
      threeBetMixPct: 50,
      fourBetTopPct: 4,
      fourBetMixPct: 75,
      continueTopPct: 18,
    },
  };
  const result = planTree(plan, "quick", "4bet-ip");
  assert.match(result.warnings.join(" "), /冲突/);
  assert.match(result.reasons.join(" "), /OOP 翻前最后加注/);
  const { summary } = compileSolve({ ...plan, streets: result.streets });
  assert.ok(
    result.reasons
      .join(" ")
      .includes(
        "OOP " +
          Number(summary.oop.effectiveWeightedCombos.toFixed(2)) +
          " 加权组合",
      ),
  );
});

test("manual review checks raise-to arithmetic, unreachable menus and resource pressure", () => {
  const menu = {
    oopBetsPct: [50],
    ipBetsPct: [50],
    raises: ["2.5x"],
    raiseCap: 1,
  };
  const review = reviewTree({ ...base, streets: [menu] });
  assert.match(
    review.reasons.join(" "),
    /加到约 12.5 bb，被跟后余 22.5 bb，SPR 0.64/,
  );
  assert.match(review.warnings.join(" "), /应有 3 街/);
  assert.match(review.warnings.join(" "), /至多一档/);
  assert.ok(menuError({ ...menu, raises: ["2.5x", "2.50x"] }));
  assert.ok(menuError({ ...menu, raises: ["10.01x"] }));
  assert.ok(menuError({ ...menu, ipBetsPct: [12.345] }));
  assert.ok(menuError({ ...menu, raiseCap: 0 }));
  const broad = {
    ...menu,
    oopBetsPct: [25, 50, 75],
    ipBetsPct: [33, 66, 100],
    raises: ["2.5x", "jam"],
    raiseCap: 3,
  };
  const warnings = reviewTree({
    ...base,
    stackBb: 4,
    streets: [broad, broad, broad],
  }).warnings.join(" ");
  assert.match(warnings, /超过后手/);
  assert.match(warnings, /内存/);
  const river = planTree(
    { ...base, board: [...base.board, "5d", "Ks"], stackBb: 1 },
    "standard",
  );
  assert.deepEqual(river.streets, [
    { oopBetsPct: [10], ipBetsPct: [10], raiseCap: 0, raises: [] },
  ]);
});

test("deep river includes a pot-sized bet alongside a large all-in", () => {
  const spot = { ...base, board: [...base.board, "5d", "Ks"], stackBb: 40 };
  for (const tier of ["standard", "quick"] as const) {
    const [river] = planTree(spot, tier, "srp-ip").streets;
    for (const menu of [river.oopBetsPct, river.ipBetsPct]) {
      assert.ok(menu.some((size) => size >= 75 && size <= 150));
      if (tier === "standard") assert.ok(menu.includes(400));
    }
  }
});
