import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { rangeAnalyzeResult } from "../../../contracts/research-matrix.ts";
import { harnessNodeIdentity } from "../../../contracts/research-harness.ts";
import { openBench, studies, type Street } from "./public-studies.mts";

type Bench = Awaited<ReturnType<typeof openBench>>;
const nullable = z.number().nullable();
const row = z.object({
  node: z.object({
    harnessIdentity: harnessNodeIdentity,
    potBb: z.number(),
    assessment: z.object({
      rounds: z.number(),
      scoreSource: z.string(),
      audited: z.boolean(),
      targetMet: z.boolean().nullable(),
    }),
  }),
  combo: z.string(),
  seat: z.union([z.literal(0), z.literal(1)]),
  reach: z.number(),
  jointMass: z.number(),
  opponentMass: z.number(),
  strategy: nullable.array().nullable(),
  ev: nullable,
  eq: nullable,
  actionEv: nullable.array().nullable(),
});
export type Spot = {
  street: Street;
  path: (string | number)[];
  seat: 0 | 1;
  combo: string;
  board: string;
  actions: string[];
};
export const development: Spot[] = [
  {
    street: "river",
    path: [],
    seat: 0,
    combo: "7d7h",
    board: "Jh9d2d3c4d",
    actions: ["check", "bet-to:66", "bet-to:150"],
  },
  {
    street: "river",
    path: [0],
    seat: 1,
    combo: "QcAc",
    board: "Jh9d2d3c4d",
    actions: ["check", "bet-to:100"],
  },
  {
    street: "river",
    path: [1],
    seat: 1,
    combo: "9hTd",
    board: "Jh9d2d3c4d",
    actions: ["fold", "call"],
  },
];
export const holdout: Spot[] = [
  {
    street: "turn",
    path: [],
    seat: 0,
    combo: "KsAd",
    board: "Jh9d2d3c",
    actions: ["check", "bet-to:66", "bet-to:150"],
  },
  {
    street: "turn",
    path: [0],
    seat: 1,
    combo: "QsAs",
    board: "Jh9d2d3c",
    actions: ["check", "bet-to:100"],
  },
  {
    street: "flop",
    path: [0, 0, "2c"],
    seat: 0,
    combo: "7d7h",
    board: "Jh9d2d2c",
    actions: ["check", "bet-to:66"],
  },
];
export const input = ({ street, path, seat, combo }: Spot) => ({
  studyId: studies[street].id,
  path,
  seat,
  combo,
});
export function near(
  x: number | null | undefined,
  y: number | null | undefined,
  tolerance = 2e-6,
) {
  if (x == null || y == null) assert.equal(x, y);
  else assert(Math.abs(x - y) <= tolerance, String(x) + " differs from " + y);
}
async function expectOk(b: Bench, name: string, data: unknown) {
  const reply = await b.service.call(name, data, false);
  if (!reply.ok) assert.fail(name + " " + reply.code + " " + reply.message);
  return reply.data;
}
export async function readSpot(b: Bench, s: Spot) {
  const target = input(s),
    start = performance.now();
  const strategy = row.parse(await expectOk(b, "combo.inspect", target));
  const strategyMs = performance.now() - start;
  const result = row.parse(
    await expectOk(b, "combo.inspect", { ...target, includeValues: true }),
  );
  const valuesMs = performance.now() - start - strategyMs;
  const ref = await b.reference(s.street, s.path, s.seat);
  const original = ref.rows.find((r) => r.combo === s.combo);
  assert(
    original?.actionEv &&
      original.strategy &&
      result.actionEv &&
      result.strategy,
  );
  assert.equal(strategy.ev, null);
  assert.equal(strategy.eq, null);
  assert.equal(strategy.actionEv, null);
  assert.equal(strategy.node.harnessIdentity.valueAvailability, "deferred");
  assert.equal(
    result.node.harnessIdentity.valueAvailability,
    "fixed-policy-ready",
  );
  for (const r of [result, strategy]) {
    const i = r.node.harnessIdentity;
    assert.equal(i.studyId, target.studyId);
    assert.equal(i.gameId, ref.node.gameId);
    assert.equal(i.board.join(""), s.board);
    assert.equal(i.actor, s.seat);
    assert.equal(i.seat, s.seat);
    assert.deepEqual(i.path, s.path);
    assert.deepEqual(i.actions, s.actions);
    assert.equal(r.combo, s.combo);
    assert.deepEqual(r.strategy, original.strategy);
    for (const k of ["reach", "opponentMass", "jointMass"] as const)
      assert.equal(r[k], original[k]);
    const a = r.node.assessment;
    assert.equal(a.rounds, 4);
    assert(!a.audited && a.targetMet !== true && a.scoreSource === "training");
  }
  near(result.eq, original.eq);
  near(result.ev, original.ev);
  assert.equal(result.actionEv.length, original.actionEv.length);
  for (const [i, x] of original.actionEv.entries()) near(result.actionEv[i], x);
  return {
    target,
    board: s.board,
    actions: s.actions,
    potBb: result.node.potBb,
    source: result.node.assessment,
    evaluator: result.node.harnessIdentity.evaluatorSha256,
    strategyMs,
    valuesMs,
    ev: result.ev,
    eq: result.eq,
    strategy: result.strategy,
    actionEv: result.actionEv,
    jointMass: result.jointMass,
  };
}

// Independent enumeration from the public river frame, no product weighting,
// board classifier or evaluator. Every hand beats AcQc; 77 loses only to Td9h.
const oop = [
  ["7d7h", 0.7],
  ["KcAd", 0.5],
  ["KsAd", 0.5],
] as const;
const ip = [
  ["9hTd", 1],
  ["QcAc", 0.9],
  ["QsAs", 0.9],
  ["KcAd", 0.3],
  ["KsAd", 0.3],
] as const;
export function riverPairs() {
  return oop.flatMap(([a, wa]) =>
    ip.flatMap(([b, wb]) =>
      (a.match(/../g) ?? []).some((c) => b.includes(c))
        ? []
        : [{ a, b, mass: wa * wb }],
    ),
  );
}
export async function specialCases(b: Bench) {
  const base = { studyId: studies.river.id, path: [], seat: 0 };
  const pairs = riverPairs();
  const mass = pairs.reduce((n, p) => n + p.mass, 0);
  const pairRows = pairs.filter((p) => p.a === "7d7h");
  const sevens = pairRows.reduce((n, p) => n + p.mass, 0);
  const eq =
    pairRows.filter((p) => p.b !== "9hTd").reduce((n, p) => n + p.mass, 0) /
    sevens;
  assert.equal(pairs.length, 11);
  const selected = row.parse(
    await expectOk(b, "combo.inspect", {
      ...base,
      combo: "7h7d",
      includeValues: true,
    }),
  );
  near(selected.eq, eq);
  near(selected.jointMass, sevens, 1e-12);
  const report = z
    .object({
      jointMass: z.number(),
      classes: z.record(
        z.string(),
        z.object({ share: nullable, combos: z.string().array() }),
      ),
    })
    .parse(await expectOk(b, "range.report", base));
  near(report.jointMass, mass, 1e-12);
  near(report.classes["77"].share, sevens / mass, 1e-12);
  assert.deepEqual(report.classes.AKo.combos.sort(), ["KcAd", "KsAd"]);
  const analysis = rangeAnalyzeResult.parse(
    await expectOk(b, "range.analyze", {
      ...base,
      groups: [
        {
          id: "blocked",
          filter: { allOf: [{ kind: "combos", combos: ["Jh7h"] }] },
        },
        {
          id: "pair",
          filter: { allOf: [{ kind: "hand-class", hands: ["77"] }] },
        },
        {
          id: "missing",
          filter: { allOf: [{ kind: "combos", combos: ["AhAc"] }] },
        },
      ],
    }),
  );
  const [blocked, pair, missing] = analysis.groups;
  assert.equal(blocked.coverage.boardBlocked, 1);
  assert.equal(blocked.coverage.legal, 0);
  assert.equal(pair.coverage.physical, 6);
  assert.equal(pair.coverage.positive, 1);
  near(pair.coverage.jointMass, sevens, 1e-12);
  assert.equal(pair.coverage.completeness, "incomplete");
  assert.equal(missing.coverage.absentLegal, 1);
  assert.notEqual(missing.evBb.state, "ready");
  for (const [name, args, expected] of [
    ["job.list", {}, "INFORMATION_RESTRICTED"],
    ["constraint.preview", {}, "INFORMATION_RESTRICTED"],
    ["experiment.submit", {}, "INFORMATION_RESTRICTED"],
    ["combo.inspect", { ...base, combo: "AhAc" }, "COMBO_NOT_FOUND"],
    ["node.inspect", { studyId: "f".repeat(64), path: [] }, "STUDY_NOT_FOUND"],
  ] as const) {
    const reply = await b.service.call(name, args, false);
    assert(
      !reply.ok && reply.code === expected,
      name + " should return " + expected,
    );
  }
  return {
    pairs: pairs.length,
    mass,
    sevens,
    eq,
    share: sevens / mass,
    blocked: blocked.coverage,
    absent: missing.coverage,
    negative: 5,
  };
}
export async function compareStudies(b: Bench) {
  const wrong = await b.service.call(
    "node.compare",
    {
      studyId: studies.river.id,
      path: [],
      otherStudyId: studies.turn.id,
      otherPath: [],
      includeValues: false,
    },
    false,
  );
  assert(!wrong.ok && wrong.code === "INCOMPARABLE");
  const turn = await b.reference("turn", [], 0),
    river = await b.reference("river", [], 0);
  const small = turn.node.actions.indexOf("bet-to:66"),
    large = turn.node.actions.indexOf("bet-to:150");
  const gap = (ref: typeof turn) => {
    const r = ref.rows.find((x) => x.combo === "7d7h");
    assert(
      r?.actionEv && r.actionEv[small] != null && r.actionEv[large] != null,
    );
    return r.actionEv[large] - r.actionEv[small];
  };
  assert(gap(turn) > 0 && gap(river) < 0);
  return {
    streetMismatch: wrong.code,
    turnGapBb: gap(turn),
    riverGapBb: gap(river),
  };
}
