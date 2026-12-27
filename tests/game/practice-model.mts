// Synthetic projection after the research service's receipt verifier. This checks
// only the consumer boundary. Full worker integration also needs its pinned Core.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PracticeRoot } from "../../src/modules/play/practice.ts";
import { modelExperimentVersion } from "../../src/modules/play/practice-experiment.ts";
import { experimentNotes } from "../../src/modules/play/practice-experiment-text.ts";
import { loadExperiment } from "../../runtime/game/practice-experiment.ts";
import {
  modelTarget,
  modelValues,
  type VerifiedModel,
} from "../../runtime/game/practice-model.ts";

const board = ["Jh", "9d", "2d", "3c"],
  river = [...board, "4s"];
const study = {
  studyId: "1".repeat(64),
  gameId: "2".repeat(64),
  contextId: "3".repeat(64),
  policySha256: "4".repeat(64),
  sourceKind: "cpu-physical-average/2" as const,
};
const root: PracticeRoot = {
  board,
  potCbb: 200,
  stacksCbb: [900, 900],
  minBetCbb: 100,
  ranges: [{ "7d7h": 0.7 }, { "9hTd": 1, AcQc: 1 }],
  study,
};
const path = [1, 1, "4s"];
const site = {
  path: [...path, 1],
  board: river,
  potCbb: 450,
  callCbb: 100,
  actions: ["fold", "call"],
  affected: 1,
};
const source = {
  path,
  actions: [
    { label: "check", frequency: 0.5, evBb: null },
    { label: "bet-to:100", frequency: 0.5, evBb: null },
  ],
};
const report: VerifiedModel = {
  jobId: "00000000-0000-4000-8000-000000000001",
  evidenceSha256: "5".repeat(64),
  version: modelExperimentVersion,
  modelSha256: "6".repeat(64),
  actor: 1,
  referenceStudyId: study.studyId,
  referencePolicySha256: study.policySha256,
  gameId: study.gameId,
  contextId: study.contextId,
  sourceKind: study.sourceKind,
  inputSha256: null,
  sourceRounds: null,
  referenceRoot: [],
  mode: "response",
  rootBoard: board,
  rootPotCbb: 200,
  effectiveStackCbb: 900,
  units: "centered-bb",
  plan: { rule: { inspect: { index: 1 }, model: { overrides: [] } } },
  baseline: { policySha256: "7".repeat(64) },
  variants: [
    { scale: 0, policySha256: "7".repeat(64) },
    { scale: 0.5, policySha256: "8".repeat(64) },
  ],
  selection: {
    nodes: 1,
    siteOffset: 0,
    sites: [{ ...site, modelReach: 0.1 }],
    scenarios: [
      { affected: 0, unreachableRows: 0 },
      { affected: 1, unreachableRows: 0 },
    ],
  },
  inspection: {
    ...site,
    total: 2,
    offset: 0,
    before: [0.125, 0.875],
    after: [0.25, 0.75],
    rows: [
      {
        combo: "9hTd",
        blocked: false,
        share: 0.5,
        locked: false,
        before: [0, 1],
        after: [0, 1],
      },
      {
        combo: "QcAc",
        blocked: false,
        share: 0.5,
        locked: true,
        before: [0.25, 0.75],
        after: [0.5, 0.5],
      },
    ],
  },
  hero: {
    path,
    board: river,
    actor: 0,
    potCbb: 350,
    callCbb: 0,
    actions: ["check", "bet-to:100"],
    paidCbb: [75, 75],
    baseBb: 1.75,
    rows: [
      {
        combo: "7h7d",
        blocked: false,
        source: [0.5, 0.5],
        reach: [0.1, 0.1],
        actionEvBb: [
          [1.25, 2],
          [1.25, 2.5],
        ],
      },
    ],
  },
};

test("only changed physical rows enter a fixed model, with earlier street payments intact", async () => {
  const readExperiment = async () => ({
    ok: true,
    data: { status: "succeeded", jobId: report.jobId, result: report },
  });
  await assert.rejects(
    loadExperiment({ readExperiment }, root, report.jobId),
    /核验器/,
  );
  const options = { readExperiment, verifyModelReceipt: () => report };
  await assert.rejects(
    loadExperiment(options, root, report.jobId, "0".repeat(64)),
    /不一致/,
  );
  const { frozen, changes } = await loadExperiment(
    options,
    root,
    report.jobId,
    report.evidenceSha256,
  );
  assert.deepEqual(frozen.targets[0].paidCbb, [175, 75]);
  assert.deepEqual(frozen.targets[0].rows, [
    { combo: "AcQc", reference: [0.25, 0.75], fixed: [0.5, 0.5] },
  ]);
  assert.deepEqual(changes[0].actions[0], {
    label: "fold",
    before: 0.125,
    after: 0.25,
  });
  assert(
    !/7d7h|7h7d|9hTd|actionEv|reach|hero|risk/.test(JSON.stringify(frozen)),
  );
  const deviation = modelValues(report, "7d7h", source);
  assert.deepEqual(deviation, {
    kind: "response",
    beforeBb: [-0.5, 0.25],
    afterBb: [-0.5, 0.75],
  });
  const notes = (en: boolean) =>
    experimentNotes(
      { ...source, experiment: frozen.ref, deviation },
      en,
      (x) => x,
    ).join("\n");
  assert.match(notes(false), /情景 2 · 强度 50%/);
  assert.match(notes(true), /Scenario 2 · Strength 50%/);
  assert.match(notes(false), /bet-to:100 · 原档 50% · 0.25 → 0.75 bb/);
  assert(!notes(true).includes("9hTd"));
});

test("an incomplete model cannot fall back to the original policy at a missing row", () => {
  for (const change of [
    (p: VerifiedModel) => p.selection.nodes++,
    (p: VerifiedModel) => p.inspection!.rows.shift(),
    (p: VerifiedModel) => p.selection.scenarios[1].unreachableRows++,
    (p: VerifiedModel) => (p.inspection!.rows[1].locked = false),
    (p: VerifiedModel) => (p.inspection!.rows[0].combo = "AcQc"),
    (p: VerifiedModel) => (p.inspection!.rows[1].combo = "AcQd"),
    (p: VerifiedModel) => p.inspection!.callCbb++,
  ]) {
    const p = structuredClone(report);
    change(p);
    assert.throws(() => modelTarget(root, p));
  }
});

test("do not invent a paired comparison for a missing, manual or unreachable control", () => {
  const projected = (p: VerifiedModel) => modelValues(p, "7d7h", source);
  const zero = structuredClone(report);
  zero.hero!.rows[0].reach[0] = 0;
  assert.deepEqual(projected(zero), { kind: "unreachable" });
  const manual = structuredClone(report);
  manual.plan.rule.model.overrides.push({});
  assert.deepEqual(projected(manual), { kind: "not-reported" });
  const missing = structuredClone(report);
  missing.variants[0].scale = 0.1;
  assert.deepEqual(projected(missing), { kind: "not-reported" });
  const wrongBase = structuredClone(report);
  wrongBase.hero!.baseBb = 1;
  assert.throws(() => projected(wrongBase));
});
