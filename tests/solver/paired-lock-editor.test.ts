import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addObservation, applyPoint, initialSheet, makePairedPlan, rootChoices, type NodeChoice,
} from "../../src/modules/analysis/constraints/paired-model.ts";

const ip: NodeChoice = {
  path: [1], indices: [1], board: ["Jh", "9d", "2d", "3c"], actor: 1,
  actions: ["fold", "call"], live: ["9hTd", "QcAc", "QsAs"],
};
const config = { studyId: "a".repeat(64), policySha256: "b".repeat(64), root: [],
  mode: "response" as const, rounds: "128", target: ".01" };

test("single hand, whole live range, explicit revision and undo preserve immutable snapshots", () => {
  const draft = initialSheet();
  const first = applyPoint(draft, ip, ["9hTd"], { fold: "75", call: "" });
  assert.throws(() => applyPoint(first, ip, ["9hTd"], { fold: "25" }));
  assert.throws(() => applyPoint(first, ip, ["7d7h"], { fold: "1" }));
  assert.throws(() => applyPoint(first, ip, ["QcAc"], { fold: "75", call: "35" }));
  assert.throws(() => applyPoint(first, ip, ["QsAs"], { fold: "" }));
  const revised = applyPoint(first, ip, ip.live, { call: "0" }, true);
  assert.deepEqual(revised.points[0].rows, { "9hTd": { call: 0 }, QcAc: { call: 0 }, QsAs: { call: 0 } });
  assert.deepEqual(first.points[0].rows, { "9hTd": { fold: .75 } });
  assert.deepEqual(draft.points, []);
});

test("paired UI sends physical cards, distinct menus and one opponent only", () => {
  const first = applyPoint(initialSheet(), ip, ["9hTd"], { fold: "75" });
  const second = { ...ip, path: [2], indices: [2] };
  assert.throws(() => applyPoint(first, { ...second, actor: 0 }, ["9hTd"], { call: "35" }));
  const multi = applyPoint(first, second, ["QcAc", "QsAs"], { call: "35" });
  const key = { indices: [1, 1, 19], path: [1, 1, "7d"], board: [...ip.board, "7d"] };
  const complete = addObservation(multi, key);
  assert.deepEqual(rootChoices(key.path).map(x => x.length), [0, 1, 3]);
  const plan = makePairedPlan(complete, config);
  assert.deepEqual(plan.paired?.observe, [[1, 1, "7d"]]);
  assert.deepEqual(plan.paired?.extra, [{ path: [2], actor: 1, actions: ip.actions,
    rows: { QcAc: { call: .35 }, QsAs: { call: .35 } } }]);
  assert.equal(plan.rounds, 1);
  assert.throws(() => makePairedPlan(complete, { ...config, root: [1] }));
  assert.deepEqual(addObservation(complete, key), complete);
});
