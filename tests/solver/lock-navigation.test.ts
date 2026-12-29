import assert from "node:assert/strict";
import { test } from "node:test";
import type { LockPlan } from "../../contracts/research.ts";
import { position } from "../fixtures/archive-readiness.ts";
import {
  comparisonAt,
  derivedTarget,
  originalPath,
  selectedLockCombo,
  type Pair,
} from "../../src/modules/analysis/constraints/lock-navigation.ts";
import { url } from "../../src/modules/analysis/study-file-info.ts";

const view = position();
const studyId = view.identity;
const derived = "b".repeat(64);
const root = view.study.path;
const path = [...root, 1];
const plan: LockPlan = {
  studyId,
  root,
  path,
  rule: { kind: "aggregate", action: "check", deltaPp: 8 },
  mode: "equilibrium",
  rounds: 4,
};
const source = {
  ...view,
  path: [...view.path, 1],
  study: { ...view.study, path },
};
const visit = {
  studyId,
  physical: path,
  path: source.path.join("."),
  seat: 0 as const,
  hand: "T8s",
  combo: "Ts8s",
  board: source.publicBoard,
};

test("the manual editor uses archive card order and never copies a dead or opposing combo", () => {
  const row = { ...source.rows![0], combo: "8sTs" };
  const active = { ...source, actor: 0 as const, rows: [row] };
  assert.equal(selectedLockCombo(active, visit), "8sTs");
  assert.equal(
    selectedLockCombo(active, { ...visit, combo: undefined }),
    undefined,
  );
  assert.equal(
    selectedLockCombo(active, { ...visit, combo: "Th8h" }),
    undefined,
  );
  assert.equal(selectedLockCombo(active, { ...visit, seat: 1 }), undefined);
  assert.equal(selectedLockCombo({ ...active, actor: 1 }, visit), undefined);
  assert.equal(
    selectedLockCombo({ ...active, rows: [row, row] }, visit),
    undefined,
  );
  assert.equal(
    selectedLockCombo(
      { ...active, rows: [{ ...row, compatibleMass: 0 }] },
      visit,
    ),
    undefined,
  );
  assert.equal(
    selectedLockCombo(
      { ...active, rows: [{ ...row, conditionalProbability: null }] },
      visit,
    ),
    undefined,
  );
});

test("compare root and compare lock open distinct nodes without moving a combo to an ancestor", () => {
  const ancestor = derivedTarget(source, plan, derived, true, visit);
  assert.equal(ancestor?.to, url(derived));
  assert.equal(ancestor?.state.archiveVisit, undefined);
  assert.deepEqual(ancestor?.state.lockOrigin, visit);
  const lock = derivedTarget(source, plan, derived, false, visit);
  assert.equal(lock?.to, url(derived) + "&offlinePath=1");
  assert.deepEqual(lock?.state.archiveVisit, {
    ...visit,
    studyId: derived,
    physical: [1],
    path: "1",
  });
  assert.equal(
    derivedTarget(source, plan, derived, false, { ...visit, seat: 1 })?.state
      .archiveVisit,
    undefined,
  );
  assert.equal(
    derivedTarget(source, { ...plan, root: [] }, derived, false, visit),
    undefined,
  );
  assert.equal(
    derivedTarget(source, { ...plan, studyId: derived }, derived, true),
    undefined,
  );
  assert.equal(derivedTarget(source, plan, studyId, true), undefined);
  assert.equal(derivedTarget(view, plan, derived, false, visit), undefined);
});

const pair: Pair = { studyId, path, otherStudyId: derived, otherPath: [1] };
const before = {
  studyId,
  path,
  board: view.publicBoard,
  actor: 0 as const,
  potBb: 2,
  actions: ["check", "bet-to:100"],
  frequencies: [0.25, 0.75],
  ev: [0, null] as [number, null],
  eq: [null, 0] as [null, number],
};
const after = { ...before, studyId: derived, path: [1] };
const receipt = {
  relation: "direct-derivation",
  weighting: "each-policy-own-reach",
  before,
  after,
  delta: { ev: [0, null], eq: [null, 0], frequencyPp: [0, 0] },
};

test("a direct comparison keeps zeros and missing values distinct and rejects unrelated receipts", () => {
  const schema = comparisonAt(pair);
  assert.deepEqual(schema.parse(receipt), receipt);
  for (const change of [
    { studyId },
    { path: [] },
    { board: ["Jh", "9d", "2d", "2h"] },
    { actor: 1 },
    { potBb: 3 },
    { actions: ["check", "bet-to:150"] },
    { frequencies: [1] },
  ]) {
    assert.equal(
      schema.safeParse({ ...receipt, after: { ...after, ...change } }).success,
      false,
    );
  }
  assert.equal(
    schema.safeParse({ ...receipt, relation: "matching-game" }).success,
    false,
  );
});

test("the locator must confirm the original physical card, local route, action offsets and menu", () => {
  const route = url(studyId) + "&offlinePath=0.0.9.1";
  const node = {
    evidence: { studyId, path },
    board: before.board,
    actions: before.actions,
    route,
  };
  assert.equal(originalPath(node, before), "0.0.9.1");
  for (const change of [
    { route: url(derived) + "&offlinePath=0.0.9.1" },
    { route: route + "&offlineSeat=0" },
    { route: route.slice(0, -1) + "0" },
    { route: url(studyId) },
    { route: "https://invalid.example" + route },
    { evidence: { studyId, path: [0, 0, "2h", 1] } },
    { evidence: { studyId: derived, path } },
    { actions: [] },
    { board: [] },
  ])
    assert.equal(originalPath({ ...node, ...change }, before), undefined);
});
