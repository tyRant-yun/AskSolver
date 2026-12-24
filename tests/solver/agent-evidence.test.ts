import { describeDomainModel } from "../../runtime/research/domain-assumptions.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { outcome, researchTrace } from "../../contracts/research-agent.ts";
import {
  bindEvidence,
  evidenceTrace,
} from "../../runtime/research/evidence.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { approvals } from "../../runtime/research/agent-approval.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import {
  comboMetrics,
  resultReview,
} from "../../runtime/research/agent-result.ts";

const studyId = "a".repeat(64);
const at = { studyId, path: [] };
const target = { ...at, seat: 0, combo: "7s7h" };
const doc = readFileSync("docs/examples/bb-77.md", "utf8");
// Deliberately a published numeric fixture, not a new solver run.
const actions = ["bet-to:563", "bet-to:1688", "check"];
const rows = [
  ...doc.matchAll(
    /\| (?:下注|过牌) [^|]*\| ([\d.]+)% \| ([\d.]+)% \| ([\d.]+) \|/g,
  ),
].slice(0, 3);
const node = {
  ...at,
  evidence: { ...at, seat: 0 },
  board: ["Qs", "8h", "4d"],
  actor: 0,
  potBb: 22.5,
  actions,
  frequencies: rows.map((r) => Number(r[1]) / 100),
  absoluteReach: 1,
};
const combo = {
  node,
  seat: 0,
  combo: "7h7s",
  strategy: rows.map((r) => Number(r[2]) / 100),
  actionEv: rows.map((r) => Number(r[3])),
  ev: null,
  eq: null,
  jointMass: 1,
};

test("BB77 published reference: exact combo, strategy and action EV stay bound to the same node", () => {
  assert.equal(rows.length, 3);
  assert.deepEqual(bindEvidence("combo.inspect", target, combo), [
    { ...target, combo: "7h7s" },
  ]);
  assert.ok(Math.abs(combo.actionEv[0] - combo.actionEv[1] - 0.003734) < 1e-8);
  assert.ok(Math.abs(combo.strategy[0] - 0.9217) < 1e-12);
  assert.ok(Math.abs(node.frequencies[0] - 0.40143) < 1e-12);
  assert.ok(comboMetrics(combo)?.includes("92.170%"));
  assert.throws(
    () => bindEvidence("combo.inspect", target, { ...combo, combo: "7s7d" }),
    { code: "EVIDENCE_MISMATCH" },
  );
  assert.throws(
    () =>
      bindEvidence("combo.inspect", target, {
        ...combo,
        node: { ...node, path: [0] },
      }),
    { code: "EVIDENCE_MISMATCH" },
  );
});

test("current-view and comparison references reject stale path, wrong study, and missing actual hand", () => {
  const focus = { ...target, panel: "strategy" };
  const view = { focus, node, facts: { combo } };
  assert.equal(bindEvidence("view.current", {}, view)[0].combo, "7h7s");
  assert.throws(
    () => bindEvidence("view.current", {}, { ...view, facts: {} }),
    { code: "EVIDENCE_MISMATCH" },
  );
  const other = { ...at, studyId: "b".repeat(64) };
  const after = { ...other, evidence: other };
  const compare = { ...at, otherStudyId: other.studyId, otherPath: [] };
  assert.equal(
    bindEvidence("node.compare", compare, { before: node, after }).length,
    2,
  );
  assert.throws(
    () => bindEvidence("node.compare", compare, { before: node, after: node }),
    { code: "EVIDENCE_MISMATCH" },
  );
});

test("receipt trace is typed, bounded, reproducible and contains no raw payload, credential, range, or model text", () => {
  let time = 10;
  const turn = randomUUID(),
    rev = randomUUID();
  const trace = evidenceTrace(turn, () => time);
  const result = {
    ok: true as const,
    data: {
      ...combo,
      privateRange: "sensitive-range",
      modelText: "secret-model-output",
    },
  };
  time += 7;
  trace.record(
    "combo.inspect",
    10,
    result,
    bindEvidence("combo.inspect", target, combo),
    rev,
  );
  const denied = {
    ok: false as const,
    code: "INFORMATION_RESTRICTED",
    message: "secret-token",
  };
  trace.record("experiment.submit", time, denied, []);
  const jobId = randomUUID();
  const receipt = { jobId, status: "succeeded", result: { studyId } };
  assert.throws(
    () => bindEvidence("job.get", { jobId: randomUUID() }, receipt),
    { code: "EVIDENCE_MISMATCH" },
  );
  trace.record(
    "job.get",
    time,
    { ok: true, data: receipt },
    bindEvidence("job.get", { jobId }, receipt),
  );
  const records = researchTrace.parse(trace.snapshot());
  assert.equal(records.events[0].durationMs, 7);
  assert.equal(records.events[1].status, "denied");
  assert.equal(records.events[2].jobId, jobId);
  assert.equal(records.events[0].revision, rev);
  assert.ok(!JSON.stringify(records).includes("sensitive-range"));
  assert.ok(!JSON.stringify(records).includes("secret-model-output"));
  assert.ok(!JSON.stringify(records).includes("secret-token"));
  const replay = evidenceTrace(turn, () => time);
  replay.record(
    "combo.inspect",
    time,
    result,
    bindEvidence("combo.inspect", target, combo),
    rev,
  );
  assert.equal(
    replay.snapshot().events[0].receiptSha256,
    records.events[0].receiptSha256,
  );
  for (let i = 0; i < 40; i++) trace.record("job.get", time, denied, []);
  assert.equal(trace.snapshot().events.length, 32);
  assert.ok(outcome.safeParse({ answer: "old", context: "old" }).success);
});

test("shared domain service returns only matching archive evidence and rejects unauthorized compute", async () => {
  let useWrongPath = false,
    allowed = true;
  const studies = {
    hasArchive: async () => true,
    research: async () => ({
      node: { ...node, path: useWrongPath ? [1] : [] },
      meta: {
        scope: "complete-tree",
        mode: "equilibrium",
        units: {},
        provenance: {},
      },
      report: { rows: [combo] },
    }),
  } as unknown as OfflineStudies;
  const service = researchService(studies, () => allowed);
  try {
    const response = await service.call("node.inspect", at, false);
    assert.equal(response.ok, true);
    useWrongPath = true;
    const bad = await service.call("node.inspect", at, false);
    assert.ok(!bad.ok && bad.code === "EVIDENCE_MISMATCH");
    const denied = await service.call("constraint.preview", { ...at }, false);
    assert.ok(!denied.ok && denied.code === "INFORMATION_RESTRICTED");
    allowed = false;
    const revoked = await service.call("node.inspect", at, false);
    assert.ok(!revoked.ok && revoked.code === "INFORMATION_RESTRICTED");
  } finally {
    await service.close();
  }
});

test("resuming or cancelling a saved job never accepts a receipt for another job", async () => {
  const saved = randomUUID();
  let calls: string[] = [];
  const desk = approvals(async (op) => {
    calls.push(op);
    return { ok: true, data: { jobId: randomUUID(), status: "running" } };
  });
  await assert.rejects(desk.status(saved), /编号不符/);
  await assert.rejects(desk.cancel(saved), /编号不符/);
  assert.deepEqual(calls, ["job.get", "job.get"]);
});

test("embedded response contains solver evidence, a trace and no provider secret", async () => {
  const lines: string[] = [];
  const res = Object.assign(new EventEmitter(), {
    writeHead() {},
    write(s: string) {
      lines.push(s);
    },
    end() {},
    destroyed: false,
    writableEnded: false,
  }) as unknown as ServerResponse;
  const agent = embeddedAgent(
    async (name) => {
      if (name === "combo.inspect") return { ok: true, data: combo };
      if (name === "node.inspect") return { ok: true, data: node };
      return {
        ok: false,
        code: "INFORMATION_RESTRICTED",
        message: "private-source",
      };
    },
    () => true,
    async (_, __, execute) => {
      const got = await execute("combo.inspect", target);
      assert.ok(got.ok);
      await execute("experiment.submit", {
        plan: {
          ...at,
          root: [],
          rule: { kind: "aggregate", action: "fold", deltaPp: 10 },
          mode: "equilibrium",
          rounds: 10,
        },
        previewId: "b".repeat(64),
        intentId: randomUUID(),
        requestId: randomUUID(),
      });
      return "比较小注与大注，频率非严格优劣。";
    },
  );
  const turn = randomUUID();
  try {
    await agent.serve(
      {
        turn,
        question: "比较 7s7h",
        focus: null,
        history: [],
        config: {
          provider: "openai",
          model: "fixture",
          key: "private-credential",
        },
      },
      res,
    );
    const done = lines
      .map((line) => JSON.parse(line))
      .find((x) => x.type === "done");
    assert.ok(done, lines.join(""));
    const result = outcome.parse(done.result);
    assert.match(result.answer, /92.170%/);
    assert.equal(result.trace?.turn, turn);
    assert.deepEqual(
      result.trace?.events.map((e) => [e.operation, e.status]),
      [
        ["combo.inspect", "ok"],
        ["experiment.submit", "denied"],
      ],
    );
    assert.ok(!JSON.stringify(result.trace).includes("private-credential"));
  } finally {
    agent.close();
  }
});

test("historical river-lock receipt distinguishes original and actual reach, not ordinary GTO", async () => {
  const board = ["Js", "7d", "2c", "9h", "4s"];
  const a = { studyId, path: [] };
  const b = { studyId: "d".repeat(64), path: [] };
  const base = {
    gameId: "f".repeat(64),
    board,
    kind: "decision",
    actor: 0,
    potBb: 20,
    actions: ["bet-to:1500", "check"],
    absoluteReach: 1,
    eq: [null, null],
    eqr: [null, null],
    assessment: null,
  };
  const original = {
    ...base,
    ...a,
    evidence: a,
    frequencies: [0.22482, 0.77518],
    ev: [9.1804, 10.8196],
  };
  const derived = {
    ...base,
    ...b,
    evidence: b,
    frequencies: [0.52012, 0.47988],
    ev: [9.6363, 10.3637],
    source: { referenceStudyId: studyId, referenceRoot: [] },
    assumptions: describeDomainModel(
      {
        scope: "complete-subtree",
        mode: "equilibrium",
        nodeLock: {
          mode: "equilibrium",
          targets: [],
          restricted: { halfNashConvPctPot: 0.11622 },
          unlocked: { halfNashConvPctPot: 11.97088 },
        },
      },
      null,
    ),
    quality: {
      targets: [
        {
          kind: "aggregate",
          action: "fold",
          reference: 0.45433,
          target: 0.55433,
          onReference: 0.55433,
          achieved: 0.53529,
        },
      ],
      restricted: { halfNashConvPctPot: 0.11622 },
      unlocked: { halfNashConvPctPot: 11.97088 },
    },
  };
  const jobId = randomUUID();
  const response = await resultReview(jobId, async (name, input) => {
    const data =
      name === "job.get"
        ? { jobId, status: "succeeded", result: { studyId: b.studyId } }
        : name === "node.inspect"
          ? derived
          : name === "node.compare"
            ? { before: original, after: derived }
            : { status: "shown", referenceComparison: true, evidence: b };
    bindEvidence(name, input, data);
    return { ok: true, data };
  });
  assert.equal(response.assumptions?.nodeLock, "reported");
  assert.equal(
    response.assumptions?.precision.lockQuality,
    "restricted-and-unlocked",
  );
  assert.match(response.verified, /55.433%/);
  assert.match(response.verified, /53.529%/);
  assert.match(response.verified, /\+8.096 pp/);
  assert.match(response.verified, /受限/);
  assert.match(response.verified, /解除约束后重评同一策略/);
});
