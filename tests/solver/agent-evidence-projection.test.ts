import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  harnessNodeIdentity,
  harnessDenominatorValues,
  harnessVersion,
  type MetricNumber,
} from "../../contracts/research-harness.ts";
import { rangeAnalyzeResult } from "../../contracts/research-matrix.ts";
import {
  projectPublicEvidence,
  boundedPublicEvidence,
  contextProjectionBudget,
} from "../../runtime/research/evidence-projection.ts";
import { turnLatency } from "../../runtime/research/turn-latency.ts";
import {
  agentDevTrace,
  agentTraceFolder,
} from "../../runtime/research/dev-trace.ts";

const a = "a".repeat(64),
  b = "b".repeat(64),
  c = "c".repeat(64);
const actions = [
  "check",
  ...Array.from({ length: 7 }, (_, i) => "bet-to:" + (100 + i * 100)),
];
const identity = harnessNodeIdentity.parse({
  version: harnessVersion,
  studyId: a,
  path: [0, 0, "2h"],
  seat: 0,
  gameId: b,
  contextId: c,
  archiveKind: "policy-lossless-1",
  rootBoard: ["Ah", "Ks", "8s"],
  board: ["Ah", "Ks", "8s", "2h"],
  kind: "decision",
  actor: 0,
  actions,
  scope: "complete-tree",
  encoding: "raw-average-fp32",
  valueAvailability: "deferred",
  evaluatorSha256: null,
});
const ready = (value: number): MetricNumber => ({ state: "ready", value });
const deferred = { state: "deferred", value: null } as const;
const absent = { state: "absent", value: null } as const;
function fixture() {
  const combos = [
    "QsJc",
    "QsJh",
    "QsJd",
    "QsJs",
    "QdJc",
    "QdJh",
    "QdJd",
    "QdJs",
    "QhJc",
    "QhJh",
    "QhJd",
    "QhJs",
  ];
  const result = {
    version: harnessVersion,
    proof: {
      identity,
      querySha256: b,
      projection: "exact",
      classificationVersion: "fixture/1",
      denominators: harnessDenominatorValues,
      sourceQuality: "not-evaluated",
      reads: 1,
      cache: "read",
    },
    rootRelativeReach: 1,
    sourceLineReach: null,
    groups: Array.from({ length: 8 }, (_, g) => ({
      id: "g" + g,
      filter: { allOf: [{ kind: "hand-class", hands: ["QJs", "QJo"] }] },
      coverage: {
        physical: 12,
        boardBlocked: 0,
        legal: 12,
        archivedLegal: 12,
        absentLegal: 0,
        positive: 12,
        zeroReach: 0,
        completeness: "exact",
        jointMass: 12,
        observedRangeJointMass: 12,
      },
      share: ready(1),
      evBb: deferred,
      equity: deferred,
      actions: actions.map((action, i) => ({
        action,
        conditionalFrequency: ready(i === 0 ? 0 : 1 / 7),
        observedRangeContribution: ready(i === 0 ? 0 : 1 / 7),
        fixedActionEvBb: deferred,
        selectionConditionedEvBb: i === 0 ? absent : deferred,
        selectedJointMass: i === 0 ? 0 : 12 / 7,
      })),
      samples: combos.map((combo) => ({
        combo,
        availability: "available",
        jointMass: 1,
        evBb: deferred,
        equity: deferred,
        frequencies: actions.map((_, i) => (i === 0 ? 0 : 1 / 7)),
      })),
    })),
  };
  return rangeAnalyzeResult.parse(result);
}
test("provider separates draw types by visible combo within its byte cap", () => {
  const src = fixture();
  src.proof.identity = {
    ...identity,
    rootBoard: ["Qs", "8h", "4d"],
    board: ["Qs", "8h", "4d", "Ac"],
    path: [0, 0, "Ac"],
  };
  src.groups = src.groups.slice(0, 1);
  const g = src.groups[0];
  g.filter.allOf = [];
  g.samples = ["JdTd", "KsTs"].map((combo) => ({ ...g.samples[0], combo }));
  const p = projectPublicEvidence(src, { sampleCards: true });
  const data = p.data as any;
  assert.deepEqual(data.sampleCards.JdTd, {
    made: "高牌",
    high: "A",
    straightDraw: "double-gutshot",
    completingRanks: ["9", "K"],
  });
  assert.equal(data.sampleCards.KsTs.straightDraw, "gutshot");
  assert.deepEqual(data.sampleCards.KsTs.completingRanks, ["J"]);
  const raw = projectPublicEvidence(src);
  assert.deepEqual(projectPublicEvidence(src, {sampleCards:true,maxBytes:raw.projectedBytes}).data, raw.data);
  assert.equal((projectPublicEvidence(src, {sampleCards:true,maxBytes:128}).data as any).sampleCards, undefined);
});

test("typed repetitive-group projection retains source proof, samples, action order, exact zeros and missing values", () => {
  const src = fixture(),
    result = projectPublicEvidence({ ok: true, data: src }),
    out = (result.data as any).data;
  assert.equal(result.complete, true);
  assert.deepEqual(out.proof, src.proof);
  assert.deepEqual(out.modelProjection.actionOrder, actions);
  assert.deepEqual(out.groups[0].coverage, src.groups[0].coverage);
  assert.deepEqual(out.groups[0].actionRows[0][0], ["ready", 0]);
  assert.deepEqual(out.groups[0].actionRows[0][2], ["deferred", null]);
  assert.deepEqual(out.groups[0].actionRows[0][3], ["absent", null]);
  assert.deepEqual(out.groups[0].sampleRows[0].slice(0, 3), [
    "QsJc",
    "available",
    1,
  ]);
  assert.deepEqual(out.groups[0].sampleRows[0][3], ["deferred", null]);
  const table = out.modelProjection.sampleFrequencyVectors;
  for (const [i, g] of src.groups.entries())
    for (const [j, sample] of g.samples.entries()) {
      const index = out.groups[i].sampleRows[j][5];
      assert.deepEqual(
        index === null ? null : table[index],
        sample.frequencies,
      );
    }
  assert.equal(out.groups.length, 8);
  for (const [i, g] of src.groups.entries()) {
    assert.deepEqual(out.groups[i].coverage, g.coverage);
    for (const [j, a] of g.actions.entries()) {
      assert.equal(out.modelProjection.actionOrder[j], a.action);
      assert.deepEqual(out.groups[i].actionRows[j][0], [
        a.conditionalFrequency.state,
        a.conditionalFrequency.value,
      ]);
    }
  }
  assert(result.projectedBytes < result.originalBytes);
  console.log(
    JSON.stringify({
      originalBytes: result.originalBytes,
      projectedBytes: result.projectedBytes,
      complete: result.complete,
    }),
  );
});
test("budget truncation never returns a text prefix or claims omitted sample/action data is complete", () => {
  const src = fixture();
  const r = projectPublicEvidence(src, { maxBytes: 4000 });
  assert.equal(r.complete, false);
  assert(r.projectedBytes <= 4000);
  const data = r.data as any;
  assert.deepEqual(data.proof, src.proof);
  assert.equal(data.modelProjection.complete, false);
  assert(data.modelProjection.omittedSamples > 0);
  assert.deepEqual(
    data.groups.map((g: any) => g.coverage),
    src.groups.map((g) => g.coverage),
  );
  const tiny = projectPublicEvidence(src, { maxBytes: 64 });
  assert(tiny.projectedBytes <= 64);
  assert.equal(tiny.complete, false);
  assert.equal((tiny.data as any).projection, "omitted");
  const wrong = projectPublicEvidence({
    ...src,
    proof: {
      ...src.proof,
      identity: { ...src.proof.identity, board: ["Ah", "Ks", "8s", "3h"] },
    },
  });
  assert.equal(wrong.complete, false);
  assert.equal((wrong.data as any).reason, "invalid-shape");
  const legacy = boundedPublicEvidence({
    node: { studyId: a, path: [], board: identity.rootBoard, actions },
    large: "中".repeat(60000),
  });
  assert.equal((legacy as any).truncated, true);
  assert(!("prefix" in (legacy as any)));
  assert.deepEqual((legacy as any).identity.board, identity.rootBoard);
  assert(Buffer.byteLength(JSON.stringify(legacy)) <= 48000);
});
test("UTF8 input admission and development trace retain only structural counters, not private strings", () => {
  const budget = contextProjectionBudget({
    maxProviderInputBytes: 1024,
    maxTurnProviderInputBytes: 1500,
  });
  budget.project({ note: "测试" });
  assert(budget.admitProviderInput(800, 123));
  assert(!budget.admitProviderInput(1025, 456));
  assert(!budget.admitProviderInput(800, 456));
  assert(budget.admitProviderInput(700, 4));
  const m = budget.snapshot();
  assert.equal(m.providerInputBytes, 1500);
  assert.equal(m.requestedCompletionTokens, 127);
  assert.equal(m.providerInputDenied, 2);
  assert.equal(m.providerRequestCount, 2);
  const latency = turnLatency();
  latency.recordInfra({ ...m, cacheHits: 4 });
  assert.deepEqual(latency.infraSnapshot(), { ...m, cacheHits: 4 });
  assert(!("infra" in latency.snapshot()));
  const dir = mkdtempSync(join(tmpdir(), "infra-trace-"));
  try {
    const context = {
      provider: "deepseek",
      model: "fixture",
      secret: "private-credential",
      internalPrompt: "private-system",
    };
    assert.equal(agentDevTrace(dir, false)(randomUUID(), context), undefined);
    assert(!existsSync(join(dir, agentTraceFolder)));
    const t = agentDevTrace(dir, true)(randomUUID(), context)!;
    t.append({
      event: "infra-summary",
      ...m,
      cacheHits: "hidden secret",
      reasoning: "private-system",
      cacheBytes: -1,
    });
    t.close({ event: "turn-end", status: "complete" });
    const text = readFileSync(
      join(dir, agentTraceFolder, readdirSync(join(dir, agentTraceFolder))[0]),
      "utf8",
    );
    assert(!text.includes("hidden secret"));
    assert(!text.includes("private-system"));
    assert(!text.includes("private-credential"));
    const row = text
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x))
      .find((x) => x.event === "infra-summary");
    assert.equal(row.providerInputBytes, 1500);
    assert.equal(row.cacheHits, undefined);
    assert.equal(row.cacheBytes, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
