import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { pairedHeader } from "../../contracts/research-paired-report.ts";
import { lockPlan, operations } from "../../contracts/research.ts";
import { descriptions } from "../../runtime/agent/client.ts";

test("agent tools distinguish paired eligibility and result from river archive policy", () => {
  const preview = descriptions["constraint.preview"];
  assert.match(preview, /lockReference\.paired/);
  assert.match(preview, /lockReference\.sourcePolicySha256/);
  assert.doesNotMatch(preview, /For "unsupported" stop/);
  assert.match(preview, /river archive.*"exact"/);
  assert.match(descriptions["job.get"], /node-lock\/2.*report/);
  assert.match(descriptions["job.get"], /result\.studyId/);
});

const actions = ["fold", "call"];
const rows = { "9hTd": { fold: 0.75 } };
const base = {
  studyId: "a".repeat(64), root: [], path: [1], mode: "response", rounds: 1,
  rule: { kind: "manual", rows },
};
const other = { path: [2], actor: 1, actions, rows };
const paired = {
  version: "node-lock/2", actor: 1, actions, policySha256: "b".repeat(64),
  extra: [other], observe: [[1, 1], [1, 1, "7d"]], targetPctPot: 0.01,
};

test("paired contract binds one opponent, physical paths, menus and partial frequencies", () => {
  const plan = { ...base, paired };
  assert.deepEqual(lockPlan.parse(plan), plan);
  const extended = { ...plan, mode: "equilibrium", rounds: 4096 };
  assert.deepEqual(lockPlan.parse(extended), extended);
  assert.ok(JSON.stringify(z.toJSONSchema(operations["experiment.submit"])).includes("node-lock/2"));
  for (const bad of [
    { ...paired, version: "node-lock/3" },
    { ...paired, policySha256: "old" },
    { ...paired, actions: ["fold", "fold"] },
    { ...paired, actions: ["check", "call"] },
    { ...paired, extra: [{ ...other, path: [1] }] },
    { ...paired, extra: [{ ...other, actor: 0 }] },
    { ...paired, extra: [{ ...other, rows: {} }] },
    { ...paired, extra: [{ ...other, rows: { "9hTd": {} } }] },
    { ...paired, extra: [{ ...other, rows: { "9hTd": { call: 0.4, fold: 0.5 } } }] },
    { ...paired, extra: [{ ...other, rows: { "9hTd": { call: 0.4, fold: 0.7 } } }] },
    { ...paired, observe: [new Array(25).fill(1)] },
    { ...paired, targetPctPot: 0 },
  ]) assert.ok(!lockPlan.safeParse({ ...base, paired: bad }).success, JSON.stringify(bad));
  for (const bad of [
    { ...plan, rule: { kind: "aggregate", action: "fold", deltaPp: 2 } },
    { ...plan, referencePolicy: "decoded" },
    { ...plan, rounds: 2 },
    { ...plan, rule: { kind: "manual", rows: { "9h9h": { call: 1 } } } },
    { ...extended, rounds: 4097 },
  ]) assert.ok(!lockPlan.safeParse(bad).success, JSON.stringify(bad));
});

test("no v2 upgrade by inference, legacy validation and replay shape stay intact", () => {
  const old = { ...base, rounds: 1000, referencePolicy: "decoded" };
  assert.deepEqual(lockPlan.parse(old), old);
  assert.ok(!lockPlan.safeParse({ ...old, rounds: 1001 }).success);
});

test("wide paired previews require exact bounded traversal evidence, old receipts stay readable", () => {
  const cost = pairedHeader.shape.cost;
  const legacy = {
    nodes: 19165, pairCells: 76660, terminalCells: 42000, actionCells: [1234, 1234],
    maxDepth: 9, work: 88936, estimatedBytes: 70000000, estimatedArchiveBytes: 81760,
    estimatedReaderBytes: 270000000, backend: "cpu-fp64", rounds: 1, vramBytes: 0,
  };
  assert.deepEqual(cost.parse(legacy), legacy);
  const traversal = { protocol: "physical-window-work/1", widths: [2, 2], work: 31995472 };
  const current = {
    ...legacy, nodes: 31124, pairCells: 124496, terminalCells: 85072, actionCells: [19216, 19216],
    work: 33477520, estimatedBytes: 81963264, estimatedArchiveBytes: 82116, estimatedReaderBytes: 269161504,
    traversal,
  };
  assert.deepEqual(cost.parse(current), current);
  for (const invalid of [
    { traversal: undefined }, { traversal: { ...traversal, protocol: "other" } },
    { traversal: { ...traversal, widths: [1, 4] } }, { traversal: { ...traversal, widths: [3, 1] } },
    { work: current.work - 1 }, { traversal: { ...traversal, work: traversal.work - 1 } },
    { terminalCells: current.terminalCells - 1 }, { actionCells: [19215, 19217] },
    { nodes: 31125 }, { rounds: 2 }, { work: 1044975280, rounds: 4096 },
  ]) assert.equal(cost.safeParse({ ...current, ...invalid }).success, false, JSON.stringify(invalid));
});
