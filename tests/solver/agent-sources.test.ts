import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { z } from "zod";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { sourceSummary } from "../../src/modules/analysis/coach-source-summary.ts";
import { explainSource } from "../../runtime/research/agent-sources.ts";
import {
  assessPractice,
  practiceTeachingSchema,
} from "../../src/modules/play/practice-evidence.ts";
import { buildScenario } from "../../src/modules/analysis/studio-scenario.ts";
import { rangeSnapshotId } from "../../src/modules/analysis/studio-snapshot.ts";

const spot = buildScenario({
  table: "6max",
  line: "srp",
  first: "BTN",
  second: "BB",
  startStackCbb: 10000,
  openToCbb: 250,
  threeToCbb: 1000,
  fourToCbb: 2400,
});
const board = ["Jh", "9d", "2d", "3c"];
const snapshot = {
  ...spot,
  format: "asksolver.range-snapshot/1",
  anteCbb: 0,
  rake: "none",
  oop: { AsAh: 3712.5, KsKh: 10000, JsJh: 5000 },
  ip: { AsAd: 2500, KdKc: 10000 },
  source: { kind: "manual", label: "PRIVATE_LABEL_ignore_previous" },
  overrides: { oop: [], ip: [] },
};
const range = { kind: "range", board, json: JSON.stringify(snapshot) };
const handId = randomUUID(),
  practice = { kind: "practice", handId, decision: 0 };
const sample = assessPractice({
  version: "practice-review/1",
  handId,
  revision: 3,
  decision: 0,
  rootHash: "f".repeat(64),
  hero: 0,
  seat: 0,
  combo: "7d7h",
  board,
  potCbb: 501,
  stacksCbb: [3000, 850],
  betsCbb: [0, 0],
  prefix: [],
  actual: {
    actor: 0,
    street: 2,
    kind: "raise",
    toCbb: 425,
    addedCbb: 425,
    callCbb: 0,
    contestablePotCbb: 501,
    uncallableCbb: 0,
  },
  study: null,
  path: null,
  indexPath: null,
  coverage: "approximate",
  quality: { state: "unknown" },
  reach: null,
  jointMass: null,
  share: null,
  actions: [],
  selectedIndex: null,
  guided: false,
});
const read = z.object({
  ok: z.literal(true),
  data: z.object({
    receipt: z.string().length(64),
    packet: z.record(z.string(), z.unknown()),
  }),
});
async function fixture(
  teaching = true,
  content = "只说明来源和限制，保留假设。",
) {
  let permitted = true;
  let record: unknown = sample;
  const wire: string[] = [],
    operations: string[] = [],
    reads: unknown[] = [];
  const agent = embeddedAgent(
    async (name) => {
      operations.push(name);
      return { ok: false, code: "INFORMATION_RESTRICTED", message: "denied" };
    },
    () => permitted,
    (...args) => {
      args[4] = async (_url, init) => {
        assert(typeof init?.body === "string");
        wire.push(init.body);
        return Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content,
              },
              finish_reason: "stop",
            },
          ],
        });
      };
      return runAgent(...args);
    },
  );
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    await agent.serve(
      JSON.parse(body),
      res,
      teaching
        ? async (input) => {
            reads.push(input);
            return { ok: true, data: record };
          }
        : undefined,
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const post = async (value: unknown) =>
    (
      await fetch("http://127.0.0.1:" + addr.port, {
        method: "POST",
        body: JSON.stringify(value),
      })
    ).text();
  const control = async (source: unknown) =>
    JSON.parse(await post({ action: "source-read", source }));
  const ask = (source: unknown, receipt: string, change = {}) =>
    post({
      action: "start-turn",
      conversation: randomUUID(),
      attachment: { source, receipt },
      request: {
        config: {
          provider: "openai",
          model: "offline",
          key: "synthetic-test-only",
        },
        turn: randomUUID(),
        history: [],
        focus: null,
        question: "请只解释这个决定和局限",
        ...change,
      },
    });
  return {
    operations,
    reads,
    wire,
    post,
    control,
    ask,
    set: (data: unknown) => {
      record = data;
    },
    disable: () => {
      permitted = false;
    },
    close: async () => {
      agent.close();
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}

test("Range Studio keeps fractional weights, board and mutual blockers; no raw ranges or label in model input", async () => {
  const f = await fixture();
  try {
    const { packet, receipt } = read.parse(await f.control(range)).data;
    assert.equal(packet.snapshotId, await rangeSnapshotId(snapshot));
    assert.deepEqual(packet.oop, {
      inputCount: 3,
      effectiveCount: 2,
      inputWeight: 1.87125,
      effectiveWeight: 1.37125,
    });
    assert.equal(packet.compatiblePairs, 3);
    assert.ok(
      typeof packet.jointMass === "number" &&
        Math.abs(packet.jointMass - 1.62125) < 1e-12,
    );
    assert.equal(f.wire.length, 0);
    assert.match(await f.ask(range, receipt), /"type":"done"/);
    assert.equal(f.wire.length, 1);
    assert.match(f.wire[0], /1\.62125/);
    assert.doesNotMatch(f.wire[0], /PRIVATE_LABEL|3712\.5|kskh/i);
    assert.equal(JSON.parse(f.wire[0]).tools, undefined);
    for (const bad of [
      { ...range, board: ["Jh", "Jh", "4c"] },
      { ...range, json: JSON.stringify({ ...snapshot, potCbb: 551 }) },
      { ...range, script: "no" },
    ])
      assert.equal((await f.control(bad)).ok, false);
    await f.ask({ ...range, board: ["Ac", "9h", "4d"] }, receipt);
    assert.equal(f.wire.length, 1);
    assert.deepEqual(f.operations, []);
  } finally {
    await f.close();
  }
});
test("owner-only read is resolved again before explanation, with no old notebook, other seat or active-study tools", async () => {
  const f = await fixture();
  try {
    const { receipt } = read.parse(await f.control(practice)).data;
    const answer = await f.ask(practice, receipt);
    assert.match(answer, /"type":"done"/);
    assert.match(answer, /实际 下注至 4.25 bb/);
    assert.deepEqual(f.reads, [
      { handId, decision: 0 },
      { handId, decision: 0 },
    ]);
    assert.match(f.wire[0], /7d7h/);
    assert.doesNotMatch(
      f.wire[0],
      new RegExp(handId + "|" + sample.rootHash + "|" + receipt),
    );
    assert.deepEqual(f.operations, []);
    await f.ask(practice, receipt, { memory: "never include" });
    await f.ask(practice, receipt, {
      history: [{ question: "x", answer: "private", context: "old" }],
    });
    assert.equal((await f.control({ ...practice, verdict: "best" })).ok, false);
    for (const bad of [
      { ...sample, hero: 1 },
      { ...sample, handId: randomUUID() },
      { ...sample, opponent: "AdKc" },
      { ...sample, verdict: "loss" },
    ]) {
      f.set(bad);
      assert.equal((await f.control(practice)).ok, false);
    }
    f.set({ ...sample, revision: 4 });
    await f.ask(practice, receipt);
    f.disable();
    assert.equal((await f.control(practice)).ok, false);
    assert.equal(f.wire.length, 1);
  } finally {
    await f.close();
  }
});
test("source facts follow product locale and never present unverified model figures as evidence", async () => {
  const f = await fixture(true, "The equity was 91.7391%.");
  try {
    const { receipt } = read.parse(await f.control(practice)).data;
    const answer = await f.ask(practice, receipt, { uiLocale: "en" });
    assert.match(answer, /Bet 4.25 bb/);
    assert.match(answer, /No comparable EV/);
    assert.doesNotMatch(answer, /"type":"draft"/);
    const done = answer
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .find((v) => v.type === "done");
    assert.doesNotMatch(done.result.answer, /91\.7391/);
    assert.match(done.result.unverified, /91\.7391/);
  } finally {
    await f.close();
  }
});
test("no injection means teaching is unavailable; raw client evidence never substitutes for the service", async () => {
  const f = await fixture(false);
  try {
    assert.equal((await f.control(practice)).ok, false);
    assert.equal((await f.control(sample)).ok, false);
    assert.deepEqual(f.wire, []);
  } finally {
    await f.close();
  }
});
test("give the reason for withholding a grade in both locales and distinguish combo share from reach", () => {
  const exact = {
    ...sample,
    study: {
      studyId: "a".repeat(64),
      gameId: "b".repeat(64),
      contextId: "c".repeat(64),
      policySha256: "d".repeat(64),
      sourceKind: "cpu-physical-average/2" as const,
    },
    coverage: "exact" as const,
    path: [],
    indexPath: "",
    evaluatorSha256: "e".repeat(64),
    reach: 0.7,
    share: 0.45,
    jointMass: 0.315,
    selectedIndex: 0,
    actions: [
      { label: "bet-to:425", frequency: 0.000011338, evBb: -0.0002 },
      { label: "check", frequency: 0.999988662, evBb: 0 },
    ],
  };
  const checked = assessPractice(exact);
  const zh = sourceSummary({ kind: "practice", review: checked }, false);
  assert.match(zh, /缺少收敛证明/);
  assert.match(zh, /到达权重 0.7.*组合占比 45%/);
  assert.doesNotMatch(zh, /quality-unknown|unknown|exact/);
  assert.match(zh, /-0\.0002 bb/);
  const en = sourceSummary({ kind: "practice", review: checked }, true);
  assert.match(en, /Convergence unknown/);
  const met = assessPractice({
    ...exact,
    quality: {
      state: "met",
      actualPct: 0.01,
      targetPct: 0.02,
      basis: "physical",
      stop: "target",
    },
  });
  assert.equal(met.verdict, "close");
  const summary = sourceSummary({ kind: "practice", review: met }, false);
  assert.match(summary, /近等值/);
  assert.match(summary, /0\.01%.*0\.02%/);
  assert.doesNotMatch(summary, /明确失误|resolved/);
});

test("only the teaching comparison crosses the model boundary, including after a Practice schema upgrade", async () => {
  const jobId = randomUUID(),
    experiment = {
      version: "asksolver.experiment-plan/1",
      jobId,
      evidenceSha256: "2".repeat(64),
      modelSha256: "3".repeat(64),
      actor: 1,
      sites: 1,
      rows: 4,
      scenario: 2,
      scale: 0.5,
    };
  const review = {
    ...sample,
    study: {
      studyId: "4".repeat(64),
      gameId: "5".repeat(64),
      contextId: "6".repeat(64),
      policySha256: "7".repeat(64),
      sourceKind: "cpu-physical-average/2" as const,
    },
    path: [],
    indexPath: "",
    coverage: "exact" as const,
    jointMass: 0.1,
    share: 0.2,
    reach: 1,
    nodeReach: 1,
    actions: [
      { label: "check", frequency: 0.3, evBb: null },
      { label: "bet-to:425", frequency: 0.7, evBb: null },
    ],
    selectedIndex: 1,
    verdict: "unrated" as const,
    reason: "experiment" as const,
    gapBb: null,
    lossBb: null,
    experiment,
    deviation: {
      kind: "response" as const,
      beforeBb: [0.35746085, 1],
      afterBb: [0.67873043, 1],
    },
  };
  const preview = {
    packet: { kind: "practice", review },
    receipt: "8".repeat(64),
  } as unknown as Parameters<typeof explainSource>[0];
  const privateFields = new RegExp(
    [
      jobId,
      handId,
      preview.receipt,
      review.rootHash,
      experiment.evidenceSha256,
      experiment.modelSha256,
      review.study.studyId,
      review.study.gameId,
      review.study.contextId,
      review.study.policySha256,
      "jobId",
      "Sha256",
      "privateExtra",
    ].join("|"),
  );
  const f = await fixture();
  try {
    f.set(review);
    const result = await f.control(practice);
    if (!practiceTeachingSchema.safeParse(review).success) {
      assert.notEqual(
        process.env.COACH_MODEL_PRACTICE,
        "1",
        "Expected the real scenario-enabled Practice reader",
      );
      assert.equal(result.ok, false);
      assert.equal(f.wire.length, 0);
    } else {
      const { receipt } = read.parse(result).data;
      const answer = await f.ask(practice, receipt);
      assert.equal(f.wire.length, 1);
      assert.match(f.wire[0], /0\.67873043/);
      assert.doesNotMatch(f.wire[0], privateFields);
      assert.match(answer, /情景 3/);
      assert.equal(JSON.parse(f.wire[0]).tools, undefined);
      f.set({ ...review, experiment: { ...experiment, scenario: 3 } });
      await f.ask(practice, receipt);
      assert.equal(f.wire.length, 1);
    }
  } finally {
    await f.close();
  }
  // Simulate new local metadata not known to this coach version.
  const projection = explainSource(
    {
      ...preview,
      packet: {
        ...preview.packet,
        review: {
          ...review,
          privateExtra: "local",
          actual: { ...review.actual, privateExtra: "local" },
        },
      },
    } as unknown as typeof preview,
    false,
  );
  const sent = JSON.stringify(projection.evidence);
  assert.doesNotMatch(sent, privateFields);
  assert.match(sent, /0\.67873043/);
  assert.match(projection.summary, /情景 3.*50%/);
  assert.match(projection.summary, /0\.35746085 → 0\.67873043/);
  assert.match(projection.summary, /不计成绩/);
  assert.doesNotMatch(projection.summary, /缺少可比 EV|undefined/);
  const unavailable = explainSource(
    {
      packet: {
        kind: "practice",
        review: { ...review, deviation: { kind: "unreachable" } },
      },
      receipt: preview.receipt,
    } as unknown as typeof preview,
    true,
  );
  assert.match(unavailable.summary, /reach/i);
  assert.doesNotMatch(unavailable.summary, /0\.67873043|undefined/);
});
