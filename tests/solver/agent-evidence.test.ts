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
import { runAgent } from "../../runtime/research/agent-engine.ts";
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
          grant: {read:"library",plans:false},
        },
      },
      res,
    );
    const done = lines
      .map((line) => JSON.parse(line))
      .find((x) => x.type === "done");
    assert.ok(done, lines.join(""));
    const stages = lines
      .map((line) => JSON.parse(line))
      .filter((x) => x.type === "activity");
    assert.equal(stages[0].activity.phase, "preparing");
    assert.equal(stages.at(-1).activity.phase, "verifying");
    assert(
      stages.some(
        (e) =>
          e.activity.phase === "local" &&
          e.activity.operation === "combo.inspect",
      ),
    );
    assert.deepEqual(
      stages.map((e) => [e.turn, e.seq]),
      stages.map((_, index) => [turn, index + 1]),
    );
    assert(!JSON.stringify(stages).includes("private-credential"));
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
    if (name === "node.compare") {
      assert.deepEqual(input, {
        studyId,
        path: [],
        otherStudyId: b.studyId,
        otherPath: [],
        requireRelation: "direct-derivation",
      });
      assert.throws(
        () =>
          bindEvidence(name, input, {
            relation: "matching-game",
            before: original,
            after: derived,
          }),
        { code: "EVIDENCE_MISMATCH" },
      );
      assert.throws(
        () =>
          bindEvidence(name, input, {
            relation: "direct-derivation",
            before: original,
            after: {
              ...derived,
              source: { ...derived.source, referenceRoot: [1] },
            },
          }),
        { code: "EVIDENCE_MISMATCH" },
      );
    }
    const data =
      name === "job.get"
        ? { jobId, status: "succeeded", result: { studyId: b.studyId } }
        : name === "node.inspect"
          ? derived
          : name === "node.compare"
            ? {
                relation: "direct-derivation",
                before: original,
                after: derived,
              }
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

test("completed solves reopen and review only their own physical hand", async () => {
  const jobId = randomUUID();
  const hero = { seat: 0, combo: "7s7h" };
  const plan = { kind: "solve", hero, board: node.board, name: "BB vs BTN", rounds: 100, potBb: 22.5 };
  const receipt = { manifestSha256: studyId, board: node.board };
  const job = { jobId, status: "succeeded", plan, result: { studyId, receipt } };
  const status = (data: unknown) => approvals(async () => ({ ok: true, data })).status(jobId);
  assert.deepEqual((await status(job)).hero, hero);
  for (const invalid of [
    { ...job, status: "running" },
    { ...job, plan: undefined },
    { ...job, plan: { ...plan, kind: "lock" } },
    { ...job, plan: { ...plan, hero: { seat: 0, combo: "Qs7h" } } },
    { ...job, plan: { ...plan, board: ["Qc","8h","4d"] } },
    { ...job, result: { studyId: "b".repeat(64), receipt } },
  ]) assert.equal((await status(invalid)).hero, undefined);
  const root = { ...node, gameId: "f".repeat(64), kind: "decision", ev: [null,null],
    eq: [null,null], eqr: [null,null], assessment: null, source: {}, quality: null };
  const result = await resultReview(jobId, async (name, input) => {
    if (name === "job.get") return { ok: true, data: job };
    if (name === "node.inspect") return { ok: true, data: root };
    if (name === "combo.inspect") {
      assert.deepEqual(input, { ...target, includeValues: false });
      bindEvidence(name, input, combo);
      return { ok: true, data: combo };
    }
    assert.equal(name, "view.show");
    assert.deepEqual(input, { ...target, panel: "strategy" });
    return { ok: true, data: { status: "shown", referenceComparison: false, evidence: target } };
  });
  assert.match(result.verified, /行动方范围[\s\S]*求解计划指定手牌 · OOP 7s7h[\s\S]*92\.170%/);
});

async function evidenceTurn(
  call: Parameters<typeof embeddedAgent>[0],
  engine: NonNullable<Parameters<typeof embeddedAgent>[2]>,
  focus: unknown = null,
  question = "核对手牌",
) {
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
  const agent = embeddedAgent(call, () => true, engine);
  try {
    await agent.serve(
      {
        turn: randomUUID(),
        question,
        focus,
        history: [],
        config: { provider: "openai", model: "fixture", key: "fixture-key",
          ...(!focus ? {grant:{read:"library",plans:false}} : {}) },
      },
      res,
    );
    return lines.map((line) => JSON.parse(line));
  } finally {
    agent.close();
  }
}

test("embedded projection never uses an identity-mismatched tool receipt, including verified text", async () => {
  const wrong = { ...combo, combo: "7s7d", actionEv: [222, 333, 444] };
  const events = await evidenceTurn(
    async (name) =>
      name === "combo.inspect"
        ? { ok: true, data: wrong }
        : { ok: true, data: node },
    async (_, __, execute) => {
      const reply = await execute("combo.inspect", target);
      assert.ok(!reply.ok && reply.code === "EVIDENCE_MISMATCH");
      return "未取得指定组合证据。";
    },
  );
  const result = outcome.parse(
    events.find((event) => event.type === "done").result,
  );
  assert.equal(result.visuals, undefined);
  assert.ok(!result.answer.includes("222.000"));
  assert.deepEqual(
    result.trace?.events.map((e) => [e.operation, e.status, e.code]),
    [["combo.inspect", "error", "EVIDENCE_MISMATCH"]],
  );
});

test("a later bad receipt cannot replace a valid card or its verified text", async () => {
  let calls = 0;
  const events = await evidenceTurn(
    async (name) => {
      if (name !== "combo.inspect") return { ok: true, data: node };
      calls++;
      return {
        ok: true,
        data:
          calls === 1
            ? combo
            : {
                ...combo,
                node: { ...node, evidence: { ...at, studyId: "b".repeat(64) } },
                actionEv: [999, 999, 999],
              },
      };
    },
    async (_, __, execute) => {
      assert.ok((await execute("combo.inspect", target)).ok);
      const bad = await execute("combo.inspect", target);
      assert.ok(!bad.ok && bad.code === "EVIDENCE_MISMATCH");
      return "只使用先前核实的同一组合。";
    },
  );
  const result = outcome.parse(
    events.find((event) => event.type === "done").result,
  );
  assert.equal(result.visuals?.length, 1);
  const card = result.visuals?.[0];
  assert.ok(card?.kind === "strategy");
  assert.deepEqual(card.actionEv, combo.actionEv);
  assert.ok(!result.answer.includes("999.000"));
  assert.deepEqual(
    result.trace?.events.map((e) => e.status),
    ["ok", "error"],
  );
});

test("view.current must match the requested focus, not just itself", async () => {
  const focus = { ...target, panel: "strategy" };
  const oldFocus = { ...focus, combo: "7s7d" };
  const oldCombo = { ...combo, combo: oldFocus.combo };
  let reached = false;
  const events = await evidenceTurn(
    async (_, __, ___, local) => ({
      ok: true,
      data: {
        focus: oldFocus,
        revision: local?.revision,
        node,
        facts: { combo: oldCombo },
      },
    }),
    async () => {
      reached = true;
      return "stale initial evidence reached model";
    },
    focus,
  );
  assert.equal(reached, false);
  assert.ok(events.some((event) => event.type === "error"));
  assert.ok(!events.some((event) => event.type === "done"));
});

test("failed explicit query never inserts the previous current-workspace card as fallback", async () => {
  const focus = { ...target, panel: "strategy" };
  const events = await evidenceTurn(
    async (name, _, __, local) =>
      name === "view.current"
        ? {
            ok: true,
            data: { focus, revision: local?.revision, node, facts: { combo } },
          }
        : { ok: false, code: "COMBO_NOT_FOUND", message: "此组合不可读" },
    async (_, __, execute) => {
      const got = await execute("combo.inspect", { ...target, combo: "6s6h" });
      assert.ok(!got.ok);
      return "没有所问组合。";
    },
    focus,
  );
  const result = outcome.parse(
    events.find((event) => event.type === "done").result,
  );
  assert.equal(result.visuals, undefined);
  assert.deepEqual(
    result.trace?.events.map((e) => e.status),
    ["ok", "error"],
  );
});

test("truncated and unrecorded receipts cannot add a trusted projection", async () => {
  let truncated = true;
  const events = await evidenceTurn(
    async (name) =>
      name === "combo.inspect"
        ? {
            ok: true,
            data: { ...combo, ...(truncated ? { truncated: true } : {}) },
          }
        : { ok: false, code: "COMBO_NOT_FOUND", message: "不可读" },
    async (_, __, execute) => {
      const first = await execute("combo.inspect", target);
      assert.ok(!first.ok && first.code === "EVIDENCE_MISMATCH");
      for (let i = 0; i < 31; i++) await execute("node.locate", at);
      truncated = false;
      const overLimit = await execute("combo.inspect", target);
      assert.ok(!overLimit.ok && overLimit.code === "EVIDENCE_LIMIT");
      return "没有完整回执记录。";
    },
  );
  const result = outcome.parse(
    events.find((event) => event.type === "done").result,
  );
  assert.equal(result.visuals, undefined);
  assert.equal(result.trace?.events.length, 32);
  assert.ok(result.trace?.events.every((e) => e.status === "error"));
  assert.ok(!result.answer.includes("Solver 核对"));
});

test("contribution projection rejects a mismatched supporting combo row", async () => {
  const river = { ...node, board: ["Qs", "8h", "4d", "As", "Tc"] };
  const parts = {
    totalEv: 1,
    parts: [{ action: 0, outcome: "showdown", probability: 1, ev: 1 }],
  };
  const events = await evidenceTurn(
    async (name) =>
      name === "combo.contributions"
        ? {
            ok: true,
            data: { node: river, seat: 0, combo: target.combo, result: parts },
          }
        : { ok: true, data: { ...combo, node: river, combo: "7s7d" } },
    async (_, __, execute) => {
      const got = await execute("combo.contributions", target);
      assert.ok(!got.ok && got.code === "EVIDENCE_MISMATCH");
      return "分项无法核对。";
    },
    null,
    "请解释这手牌的 EV 构成",
  );
  const result = outcome.parse(
    events.find((event) => event.type === "done").result,
  );
  assert.equal(result.visuals, undefined);
  assert.ok(!result.answer.includes("Solver 核对"));
  assert.equal(result.trace?.events[0].status, "error");
});

// End-to-end through production embedded service and the real provider adapter
// with a scripted transport; no network or solve.
test("terminal non-answer preserves checked current combo and records pre-service rejection", async () => {
  const focus = { ...target, panel: "strategy" };
  let requested = 0;
  let recoveredRequest: { tools?: unknown; messages: { content: string }[] } | undefined;
  const events = await evidenceTurn(
    async (name, _, __, local) => {
      assert.equal(name, "view.current");
      return {
        ok: true,
        data: { focus, revision: local?.revision, node, facts: { combo } },
      };
    },
    (q, evidence, execute, signal, _, budget, rejected) =>
      runAgent(
        q,
        evidence,
        execute,
        signal,
        async (_, init) => {
          if (++requested === 3) {
            recoveredRequest = JSON.parse(String(init?.body));
          }
          if (requested === 1)
            return Response.json({
              choices: [
                {
                  message: {
                    content: "tool-only prose; not user visible",
                    tool_calls: [
                      {
                        id: "c1",
                        type: "function",
                        function: { name: "view_show", arguments: "{}" },
                      },
                      {
                        id: "c2",
                        type: "function",
                        function: {
                          name: "invented-secret-name",
                          arguments: "{}",
                        },
                      },
                    ],
                  },
                },
              ],
            });
          return Response.json({
            choices: [
              {
                message: {
                  content: "上面已完整回答。工具调用失败（INVALID_INPUT）。",
                },
              },
            ],
          });
        },
        budget,
        rejected,
      ),
    focus,
  );
  const result = outcome.parse(events.find((e) => e.type === "done").result);
  assert.equal(requested, 3);
  assert.ok(recoveredRequest);
  assert.equal(recoveredRequest.tools, undefined);
  assert.equal(recoveredRequest.messages.length, 2);
  assert.doesNotMatch(JSON.stringify(recoveredRequest), /tool-only prose|invented-secret-name/);
  assert.match(recoveredRequest.messages[1].content, /0\.9217|92\.17/);
  assert.equal(result.trace?.budget?.stop, "provider-incomplete");
  assert.equal(result.trace?.budget?.status, "partial");
  assert.match(result.answer, /提问时已核验的工作台焦点/);
  assert.match(result.answer, /92.170%/);
  assert.match(result.answer, /本机阶段性结果/);
  assert.doesNotMatch(result.answer, /tool-only prose|上面已完整回答/);
  assert.deepEqual(
    result.trace?.events.map((e) => [e.operation, e.status, e.code]),
    [
      ["view.current", "ok", undefined],
      ["view.show", "error", "INVALID_INPUT"],
      ["tool.unknown", "error", "UNKNOWN_TOOL"],
    ],
  );
  assert.ok(
    result.visuals?.some(
      (v) => v.kind === "strategy" && v.combo === combo.combo,
    ),
  );
  assert.ok(
    result.trace?.events.slice(1).every((e) => e.references.length === 0),
  );
  assert.doesNotMatch(JSON.stringify(result.trace), /invented-secret-name/);
});

test("a partial failed explicit query does not show the previous hand as the requested result", async () => {
  const focus = { ...target, panel: "strategy" };
  const events = await evidenceTurn(
    async (name, _, __, local) =>
      name === "view.current"
        ? {
            ok: true,
            data: { focus, revision: local?.revision, node, facts: { combo } },
          }
        : { ok: false, code: "COMBO_NOT_FOUND", message: "此组合不可读" },
    async (_, __, execute, ___, ____, budget) => {
      assert.ok(
        !(await execute("combo.inspect", { ...target, combo: "6s6h" })).ok,
      );
      return budget!.fallback("provider-incomplete");
    },
    focus,
  );
  const result = outcome.parse(events.find((e) => e.type === "done").result);
  assert.equal(result.trace?.budget?.status, "partial");
  assert.equal(result.visuals, undefined);
  assert.doesNotMatch(result.answer, /92.170%/);
});
