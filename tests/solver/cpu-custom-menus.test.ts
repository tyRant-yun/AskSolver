import assert from "node:assert/strict";
import test from "node:test";
import { solvePlan, type SolvePlan } from "../../contracts/research-solve.ts";
import {
  encodeCpuMenu,
  cpuMenuSizeLimit,
} from "../../contracts/solver/cpu-menu.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { newStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import { menuError } from "../../src/modules/analysis/tree-planner.ts";
import { compileSolve } from "../../runtime/research/model.ts";

const streetNames = ["flop", "turn", "river"] as const;
const board = ["2c", "3d", "7h", "9s", "Js"];
const opens = [17.5, 20, 33, 42, 50, 75, 120, 150];
const raises = ["1.5x", "2x", "2.5x", "3x", "25%", "60%", "100%", "jam"];
const planMenu = {
  oopBetsPct: opens,
  ipBetsPct: [20, 33, 50, 100, 125],
  raiseCap: 2,
  raises,
};
const frameMenu =
  "2/1750,2000,3300,4200,5000,7500,12000,15000/2000,3300,5000,10000,12500/15000x,20000x,25000x,30000x,2500,6000,10000,jam/15000x,20000x,25000x,30000x,2500,6000,10000,jam";
const plan: SolvePlan = {
  kind: "solve",
  name: "CPU custom menu",
  board,
  ranges: {
    kind: "explicit",
    oop: "AcAd:100\n5c4c:100",
    ip: "KhKd:100\n8c8d:100",
  },
  potBb: 8,
  stackBb: 60,
  mode: "compact",
  bits: 16,
  threads: 1,
  rounds: 2,
  maxSeconds: 20,
  targetPctPot: 0.5,
  audit: false,
  streets: [planMenu],
};
function manual(count: number) {
  const d = structuredClone(newStudyDraft);
  d.oop = "AcAd:100\n5c4c:100";
  d.ip = "KhKd:100\n8c8d:100";
  d.board = board.slice(0, count).join(" ");
  d.pot = "8";
  d.stack = "60";
  for (const s of streetNames) {
    d.streetMenus[s] = [
      {
        bet: opens.map((n) => n + "%").join(","),
        raise: "@2:" + raises.join(","),
      },
      {
        bet: planMenu.ipBetsPct.map((n) => n + "%").join(","),
        raise: "@2:" + raises.join(","),
      },
    ];
  }
  return d;
}

test("the actual CPU envelope is shared by editor, assistant preview, CLI and MCP compile", () => {
  assert.equal(cpuMenuSizeLimit, 8);
  for (const n of [3, 4, 5]) {
    const config = {
      ...plan,
      board: board.slice(0, n),
      streets: Array(6 - n).fill(planMenu),
    };
    assert.ok(solvePlan.safeParse(config).success);
    assert.equal(menuError(planMenu), undefined);
    const a = compileSolve(config).frame.trimEnd().split("\n").slice(7);
    const b = compactFrame(manual(n)).trimEnd().split("\n").slice(7);
    assert.deepEqual(a, Array(6 - n).fill(frameMenu));
    assert.deepEqual(b, a);
  }
});

test("the ninth dimension and duplicates/ambiguous units fail without silently shortening", () => {
  const invalidBets = [...opens, 1000];
  const invalidRaises = [...raises, "75%"];
  for (const patch of [
    { oopBetsPct: invalidBets },
    { ipBetsPct: invalidBets },
    { raises: invalidRaises },
  ]) {
    const street = { ...planMenu, ...patch };
    assert.ok(menuError(street));
    assert.equal(
      solvePlan.safeParse({ ...plan, streets: [street] }).success,
      false,
    );
    assert.throws(() => compileSolve({ ...plan, streets: [street] }));
  }
  const d = manual(5);
  d.streetMenus.river[0].raise = "@2:" + invalidRaises.join(",");
  assert.throws(() => compactFrame(d), /河牌 OOP 加注.*8/);
  d.streetMenus.river[0].raise = "@2:2.5x,2.50×";
  assert.throws(() => compactFrame(d), /河牌 OOP 加注.*重复/);
  for (const raw of [
    "2bb",
    "60",
    "0.001%",
    "1000.01%",
    "1x",
    "10.0001x",
    "1e2%",
  ]) {
    assert.throws(() => encodeCpuMenu(raw, true));
  }
  for (const raw of ["2bb", "jam", "0.001%", "1000.01%", "2x"]) {
    assert.throws(() => encodeCpuMenu(raw, false));
  }
});

test("localized raise tokens preserve units, and both seats' custom values stay distinct", () => {
  const d = manual(5);
  d.streetMenus.river = [
    { bet: "17.5，42％,150%", raise: "@2:2.5×，60％" },
    { bet: "33%,125%", raise: "@2:2.1x,all-in" },
  ];
  assert.equal(
    compactFrame(d).trimEnd().split("\n").at(-1),
    "2/1750,4200,15000/3300,12500/25000x,6000/21000x,jam",
  );
  assert.equal(encodeCpuMenu("0.01%,1000%", false), "1,100000");
  assert.equal(
    encodeCpuMenu("1.0001x,10x,0.01%,1000%", true),
    "10001x,100000x,1,100000",
  );
});

test("one seat may have an empty raise menu: explicit cap is street-wide", () => {
  const d = manual(5);
  d.streetMenus.river = [
    { bet: "42%", raise: "@2:60%,jam" },
    { bet: "50%", raise: "" },
  ];
  assert.equal(
    compactFrame(d).trimEnd().split("\n").at(-1),
    "2/4200/5000/6000,jam/-",
  );
  d.streetMenus.river[1].raise = "@2:";
  assert.equal(
    compactFrame(d).trimEnd().split("\n").at(-1),
    "2/4200/5000/6000,jam/-",
  );
  d.streetMenus.river[1].raise = "@1:2.5x";
  assert.throws(() => compactFrame(d), /河牌.*加注上限/);
  d.streetMenus.river[0].raise = "@1:2.5x,@1:60%";
  d.streetMenus.river[1].raise = "@1:60%";
  assert.equal(
    compactFrame(d).trimEnd().split("\n").at(-1),
    "1/4200/5000/25000x,6000/6000",
  );
  d.streetMenus.river[0].raise = "@0:60%";
  d.streetMenus.river[1].raise = "@0:2.5x";
  assert.equal(compactFrame(d).trimEnd().split("\n").at(-1), "0/4200/5000/-/-");
});

test("research per-seat CPU raises survive every street; shared, missing and mixed forms are not interchangeable", () => {
  const asymmetric = {
    oopBetsPct: [42],
    ipBetsPct: [50],
    raiseCap: 2,
    oopRaises: ["60%", "jam"],
    ipRaises: [] as string[],
  };
  const config: SolvePlan = {
    ...plan,
    board: board.slice(0, 3),
    streets: [
      asymmetric,
      { ...asymmetric, oopRaises: [], ipRaises: ["2.1x"] },
      planMenu,
    ],
  };
  assert.equal(menuError(asymmetric), undefined);
  assert.deepEqual(compileSolve(config).frame.trimEnd().split("\n").slice(7), [
    "2/4200/5000/6000,jam/-",
    "2/4200/5000/-/21000x",
    frameMenu,
  ]);
  const { ipRaises: _, ...missing } = asymmetric;
  for (const invalid of [
    missing,
    { ...asymmetric, raises: [] },
    { ...asymmetric, raises: ["60%"] },
  ]) {
    assert.equal(
      solvePlan.safeParse({ ...plan, streets: [invalid] }).success,
      false,
    );
  }
  for (const invalid of [
    { ...asymmetric, raiseCap: 0 },
    { ...asymmetric, oopRaises: [] },
    { ...asymmetric, ipRaises: ["2x", "2.00x"] },
    { ...asymmetric, ipRaises: ["2bb"] },
    { ...asymmetric, ipRaises: ["1001%"] },
    { ...asymmetric, oopBetsPct: [], ipBetsPct: [] },
  ]) {
    assert.ok(menuError(invalid));
    assert.throws(() => compileSolve({ ...plan, streets: [invalid] }), {
      code: "INVALID_INPUT",
    });
  }
});
