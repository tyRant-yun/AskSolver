import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  StudyMeta,
  StudyNode,
  StudyRow,
} from "../../contracts/solver/offline-study.ts";
import {
  nodeMetricsEvidence,
  comboMetricsEvidence,
  lockTargetDeltas,
} from "../../runtime/research/metric-facts.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { tutorReply } from "../../contracts/research-tutor.ts";
import { boundedEvidence } from "../../runtime/research/agent-engine.ts";
import { lockMetrics } from "../../runtime/research/agent-result.ts";

const studyId = "a".repeat(64);
const node: StudyNode = {
  gameId: "b".repeat(64),
  path: [],
  board: ["Qs", "8h", "4d"],
  kind: "decision",
  actor: 0,
  actions: ["bet-to:563", "bet-to:1688", "check"],
  potBb: 22.5,
  absoluteReach: 1,
  frequencies: [0.40143, 0.57979, 0.01877],
  ev: [10, 12.5],
  eq: [0.5, 0.5],
  eqr: [1, 1],
};
const row: StudyRow = {
  combo: "7s7h",
  handClass: "77",
  blocked: false,
  reach: 1,
  opponentMass: 1,
  jointMass: 1,
  strategy: [0.9217, 0.06564, 0.01266],
  actionEv: [3.965552, 3.961818, 3.947367],
  ev: [3.965552, 3.961818, 3.947367].reduce(
    (s, v, i) => s + v * [0.9217, 0.06564, 0.01266][i],
    0,
  ),
  eq: 0.5,
  eqr: 1,
  bestEvBb: 3.965552,
  actionLossBb: [0, 0.003734, 0.018185],
  strategyLossBb: 0.0005,
};
const meta = {
  scope: "complete-tree",
  mode: "equilibrium",
  strategyEncoding: "raw-average-fp32",
  provenance: {},
} as StudyMeta;
const close = (actual: number | null, expected: number) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-8);
test("BB77 stored support, local EV difference and original action amounts do not imply unrestricted robustness", () => {
  const actual = comboMetricsEvidence(node, 0, row, "raw-average-fp32")!;
  assert.equal(actual.kind, "mixed");
  assert.deepEqual(actual.positiveSupportIndices, [0, 1, 2]);
  close(actual.actions[1].evBelowStoredBestBb, 0.003734);
  close(actual.supportedActionEvSpreadBb, 0.018185);
  close(actual.actions[0].fixedPolicyDeltaFromCurrentBb, 3.965552 - row.ev!);
  assert.equal(actual.actions[0].amountBasis, "street-total-to");
  assert.equal(actual.actions[0].toCbb, 563);
  assert.equal(actual.actions[0].toBb, 5.63);
  assert.equal(actual.actions[2].toCbb, null);
  assert.match(actual.scope, /not-global-best-response/);
  assert.equal(
    comboMetricsEvidence(node, 0, { ...row, strategy: [1, 0, 0] }, "decoded")
      ?.kind,
    "pure",
  );
  assert.equal(
    comboMetricsEvidence(
      node,
      0,
      { ...row, strategy: [0.99996, 0.00004, 0] },
      "decoded",
    )?.kind,
    "mixed",
  );
  assert.equal(
    comboMetricsEvidence(node, 0, { ...row, jointMass: 0 }, "raw"),
    null,
  );
  assert.equal(comboMetricsEvidence(node, 1, row, "raw"), null);
  assert.equal(
    comboMetricsEvidence(node, 0, { ...row, strategy: [0.2, 0.2, 0.2] }, "raw"),
    null,
  );
});
test("quality is evaluated at the actual study root, not a current child; missing score/root remains unknown", () => {
  const child: StudyNode = {
    ...node,
    path: [1],
    potBb: 56.25,
    actions: ["fold", "call", "raise-to:8900"],
    frequencies: [0.2, 0.7, 0.1],
  };
  const score = 1.961946813;
  const current = nodeMetricsEvidence(
    child,
    meta,
    {
      halfCbb: score,
      targetCbb: 2,
      scoreSource: "physical",
      audited: true,
      targetMet: true,
    },
    22.5,
  );
  close(current.quality.halfNashConvCbb, score);
  close(current.quality.halfNashConvBb, score / 100);
  close(current.quality.halfNashConvPctRootPot, score / 22.5);
  assert.equal(current.quality.meaning, "model-scope-not-local-ev-error-bound");
  assert.equal(current.quality.scope, "complete-tree");
  assert.equal(current.actions[1].toBb, null); // call amount is not encoded
  assert.equal(current.actions[2].toBb, 89); // raise-to, not added chips
  const unknown = nodeMetricsEvidence(
    child,
    meta,
    { halfCbb: score, scoreSource: "training", targetMet: false },
    undefined,
  );
  assert.equal(unknown.quality.rootPotBb, null);
  assert.equal(unknown.quality.halfNashConvPctRootPot, null);
  assert.equal(unknown.quality.scoreBasis, "training");
  assert.equal(
    nodeMetricsEvidence(node, meta, null, 22.5).quality.halfNashConvCbb,
    null,
  );
});
test("river-lock target error uses reference weight, never newly reached mixture", () => {
  const t = {
    path: [1],
    kind: "aggregate",
    action: "fold",
    reference: 0.45433,
    target: 0.55433,
    onReference: 0.55433,
    achieved: 0.53529,
  };
  const d = lockTargetDeltas(t);
  close(d.targetErrorPp, 0);
  close(d.targetDeltaPp, 10);
  close(d.strategyDeltaPp, 10);
  close(d.reweightingDeltaPp, -1.904);
  close(d.actualDeltaPp, 8.096);
  const lock = {
    mode: "equilibrium" as const,
    targets: [t],
    restricted: { halfNashConvPctPot: 0.11622 },
    unlocked: { halfNashConvPctPot: 11.97088 },
  };
  const derived = nodeMetricsEvidence(
    node,
    { ...meta, scope: "complete-subtree", nodeLock: lock },
    null,
    20,
  );
  close(derived.quality.lock!.restrictedPctRootPot, 0.11622);
  close(derived.quality.lock!.unlockedPctRootPot, 11.97088);
  assert.match(derived.quality.lock!.unlockedMeaning, /same-derived-strategy/);
  assert.equal(derived.quality.scope, "complete-subtree");
  const text = lockMetrics(lock).join(" ");
  assert.match(text, /8\.096 pp/);
  assert.match(text, /-1\.904 pp/);
  const absent = lockTargetDeltas({ ...t, onReference: null });
  assert.equal(absent.targetErrorPp, null);
  assert.equal(absent.reweightingDeltaPp, null);
});
test("actual shared service, tutor projection and truncated tool input preserve typed metric evidence", async () => {
  const studies = {
    hasArchive: async () => true,
    research: async () => ({
      node,
      meta,
      rootPotBb: 22.5,
      report: { rows: [row], jointMass: 1, classes: {} },
    }),
  } as unknown as OfflineStudies;
  const service = researchService(studies, () => true);
  try {
    const target = { studyId, path: [], seat: 0 as const, combo: row.combo };
    const combo = await service.call("combo.inspect", target, false);
    assert.ok(combo.ok);
    const current = await service.call("view.current", {}, false, {
      focus: { ...target, panel: "strategy" },
    } as never);
    assert.ok(current.ok);
    const c = combo.data as {
      node: { metricFacts: unknown };
      comboMetricFacts: unknown;
    };
    const v = current.data as {
      facts: { metricFacts: unknown; comboMetricFacts: unknown };
    };
    assert.deepEqual(c.comboMetricFacts, v.facts.comboMetricFacts);
    assert.deepEqual(c.node.metricFacts, v.facts.metricFacts);
    const tutor = tutorReply.parse({ ok: true, facts: v.facts });
    assert.ok(tutor.ok);
    assert.deepEqual(tutor.facts.metricFacts, v.facts.metricFacts);
    assert.deepEqual(tutor.facts.comboMetricFacts, v.facts.comboMetricFacts);
    const clipped = boundedEvidence({
      large: "x".repeat(50000),
      ...(current.data as object),
    }) as {
      retainedNodeMetricFacts: unknown;
      retainedComboMetricFacts: unknown;
    };
    assert.deepEqual(clipped.retainedNodeMetricFacts, c.node.metricFacts);
    assert.deepEqual(clipped.retainedComboMetricFacts, c.comboMetricFacts);
  } finally {
    await service.close();
  }
});

test("oversized action menus retain the scoped summaries rather than unbounded duplicate rows", () => {
  const many = {
    ...node,
    actions: Array.from({ length: 256 }, (_, i) => "bet-to:" + (i + 1)),
    frequencies: Array(256).fill(1 / 256),
  };
  const wideRow = {
    ...row,
    strategy: many.frequencies,
    actionEv: Array.from({ length: 256 }, (_, i) => i / 100),
  };
  const metrics = nodeMetricsEvidence(
    many,
    meta,
    { halfCbb: 2, scoreSource: "physical" },
    22.5,
  );
  const comboFacts = comboMetricsEvidence(many, 0, wideRow, "raw")!;
  const clipped = boundedEvidence({
    large: "x".repeat(50000),
    metricFacts: metrics,
    comboMetricFacts: comboFacts,
  }) as {
    retainedNodeMetricSummary: {
      quality: unknown;
      actionsOmitted: boolean;
      actionCount: number;
    };
    retainedComboMetricSummary: {
      kind: string;
      actionsOmitted: boolean;
      actionCount: number;
    };
  };
  assert.deepEqual(clipped.retainedNodeMetricSummary.quality, metrics.quality);
  assert.equal(clipped.retainedNodeMetricSummary.actionsOmitted, true);
  assert.equal(clipped.retainedNodeMetricSummary.actionCount, 256);
  assert.equal(clipped.retainedComboMetricSummary.kind, "mixed");
  assert.equal(clipped.retainedComboMetricSummary.actionsOmitted, true);
  assert.equal(clipped.retainedComboMetricSummary.actionCount, 256);
});
