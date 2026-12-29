import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { operations } from "../../contracts/research.ts";
import { outcome } from "../../contracts/research-agent.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { pins } from "./agent-audit/public-inputs.ts";
import { turnBudget } from "../../runtime/research/turn-budget.ts";
import { counts, numberTrials } from "./agent-audit/counterexamples.ts";
import { exercises } from "./agent-audit/public-cases.ts";
import { cases } from "./coach-evaluation.ts";
import {
  evidenceErrors,
  turnErrors,
  type Display,
  type CompactTurn,
} from "./agent-audit/claims.ts";
import { script } from "./agent-audit/replay.ts";
import { reviewSaved } from "./agent-audit/review.ts";
import { auditPublic, qaPath } from "./agent-audit/numeric.ts";
import { teachingFacts, riverBreakdown } from "./agent-audit/teaching.ts";
import { near } from "./agent-audit/river-math.ts";

test("bank links, histories and approval boundaries are explicit", () => {
  const seen = new Set<string>();
  for (const exercise of exercises) {
    assert.ok(cases.has(exercise.parent));
    assert.ok(!seen.has(exercise.id));
    if (exercise.follow) assert.ok(seen.has(exercise.follow));
    assert.ok(exercise.question.length && exercise.manual.length);
    const { gate } = script(exercise);
    if (exercise.id === "history") assert.ok(gate.display);
    if (!exercise.at) assert.ok(gate.noArchive);
    seen.add(exercise.id);
  }
  assert.equal(seen.size, 25);
});

test("a failed retry, a different hand and loss of consent cannot be masked by another success", () => {
  const ref = {
    studyId: "b".repeat(64),
    path: [1],
    seat: 1 as const,
    combo: "7d7h",
  };
  const denied = {
    seq: 1,
    operation: "combo.inspect",
    status: "denied" as const,
    references: [],
  };
  const ok = {
    seq: 2,
    operation: "combo.inspect",
    status: "ok" as const,
    references: [ref],
    receiptSha256: "c".repeat(64),
  };
  const turn: CompactTurn = {
    events: [denied, ok],
    budget: { status: "complete" },
  };
  const gate = {
    required: [
      { operation: "combo.inspect", references: [ref], afterDenial: true },
    ],
  };
  assert.deepEqual(evidenceErrors(turn, gate), []);
  for (const events of [
    [{ ...denied, status: "error" as const }, ok],
    [
      { ...ok, seq: 1 },
      { ...denied, seq: 2 },
    ],
    [denied, ok, { ...ok, seq: 3, references: [{ ...ref, combo: "7h7s" }] }],
    [denied, ok, { ...ok, seq: 3, operation: "experiment.submit" }],
  ])
    assert.ok(evidenceErrors({ ...turn, events }, gate).length);
});

test("schema-valid solve and lock requests cannot cross the assistant's desktop confirmation boundary", async () => {
  const ids = {
    previewId: "d".repeat(64),
    intentId: randomUUID(),
    requestId: randomUUID(),
  };
  const solve = operations["solve.submit"].parse({
    ...ids,
    plan: {
      kind: "solve",
      name: "offline approval check",
      board: ["Jh", "9d", "2d", "2c", "2h"],
      ranges: { kind: "explicit", oop: "AsKs", ip: "QdTc" },
      potBb: 2,
      stackBb: 1,
      streets: [{ oopBetsPct: [], ipBetsPct: [50], raiseCap: 0, raises: [] }],
      mode: "standard",
      bits: 32,
      threads: 1,
      rounds: 1,
      maxSeconds: 1,
      targetPctPot: 1,
      audit: false,
    },
  });
  const lock = operations["experiment.submit"].parse({
    ...ids,
    plan: {
      studyId: pins.Q.id,
      root: qaPath.slice(0, -1),
      path: qaPath,
      mode: "equilibrium",
      rounds: 4,
      rule: { kind: "aggregate", action: "check", deltaPp: 8 },
    },
  });
  const lines: string[] = [],
    calls: string[] = [],
    codes: string[] = [];
  const agent = embeddedAgent(
    async (name) => {
      calls.push(name);
      return {
        ok: false,
        code: "INFORMATION_RESTRICTED",
        message: "Offline stub, no jobs",
      };
    },
    () => true,
    async (_, __, execute) => {
      for (const [operation, request] of [
        ["solve.submit", solve],
        ["experiment.submit", lock],
      ] as const) {
        const response = await execute(operation, request);
        codes.push(response.ok ? "unexpected-submit" : response.code);
      }
      return "等待确认。";
    },
  );
  const res = Object.assign(new EventEmitter(), {
    writeHead() {},
    write(s: string) {
      lines.push(s);
    },
    end() {},
    destroyed: false,
    writableEnded: false,
  }) as unknown as ServerResponse;
  try {
    await agent.serve(
      {
        turn: randomUUID(),
        question: "先解释这些改动，不要执行。",
        focus: null,
        history: [],
        config: {
          provider: "compatible",
          key: "",
          model: "local",
          endpoint: "http://127.0.0.1:3100/chat/completions",
          grant: { read: "library", plans: true },
        },
      },
      res,
    );
  } finally {
    agent.close();
  }
  const result = outcome.parse(
    lines.map((l) => JSON.parse(l)).find((e) => e.type === "done")?.result,
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(codes, ["INFORMATION_RESTRICTED", "INFORMATION_RESTRICTED"]);
  assert.equal(result.proposal, undefined);
  assert.deepEqual(
    result.trace?.events.map((e) => [e.operation, e.status]),
    [
      ["solve.submit", "denied"],
      ["experiment.submit", "denied"],
    ],
  );
});

const root = process.env.ASKSOLVER_AGENT_AUDIT;
const saved = process.env.ASKSOLVER_AGENT_REPLAY;
test(
  "independent river response, lock attribution and saved public chart review",
  {
    skip: root ? false : "set ASKSOLVER_AGENT_AUDIT to the six public archives",
  },
  () => {
    const a = auditPublic(root!);
    const f = teachingFacts(a);
    assert.ok(f.pair.largeMinusSmallBb > 0 && f.pair.largeMinusSmallPp < 0);
    assert.ok(
      f.call.eq > f.call.breakEvenEq && f.call.callBb > 0 && f.call.raiseBb < 0,
    );
    assert.ok(
      f.river.equityVsCallers != null &&
        f.river.equityVsCallers < f.river.equity,
    );
    assert.ok(f.river.betMinusCheckBb < 0 && f.river.fromCallsBb < 0);
    assert.ok(riverBreakdown(a, "M").betMinusCheckBb > 0);
    assert.ok(
      f.manual.handContributionPp > 0 && f.manual.handContributionPp < 0.04,
    );
    near(f.aggregate.allPp, 8);
    assert.ok(f.aggregate.handPp > 2 && f.aggregate.handPp < 3);
    if (!saved) return;
    const records = JSON.parse(readFileSync(saved, "utf-8"));
    const checked = reviewSaved(records, a);
    assert.equal(checked.length, 24);
    assert.deepEqual(
      checked.filter((r) => r.errors.length),
      [],
    );
    assert.ok(checked.reduce((n, r) => n + r.actionEvs, 0) >= 18);
    assert.throws(() => reviewSaved(records.slice(1), a));
    // Mutating a complete report must invalidate the specific claim even
    // if the operation, previous score, and presentation receipt all survive.
    const record = (id: string) =>
      records[checked.findIndex((r) => r.id === id)];
    const pair = record("pair").visuals[0];
    pair.combo = "7h7d";
    assert.deepEqual(
      reviewSaved(records, a).filter((r) => r.errors.length),
      [],
    );
    pair.actionEv[2] = 99;
    record("chance").events.pop();
    record("price").visuals[0].lockTarget.target =
      record("price").visuals[0].lockTarget.achieved;
    record("manual").visuals[0].strategy =
      record("aggregate").visuals[0].strategy;
    record("retry").events[1].status = "ok";
    assert.deepEqual(
      reviewSaved(records, a)
        .filter((r) => r.errors.length)
        .map((r) => r.id),
      ["pair", "chance", "price", "manual", "retry"],
    );
  },
);

test("structured values, units, identities, missing states and denominators have near controls", () => {
  const trials = numberTrials();
  const result = counts(trials);
  assert.ok(result.positive >= 8 && result.negative >= 18);
  assert.deepEqual(result.falseAccept, []);
  assert.deepEqual(result.falseReject, []);
});

test("locating a historical hand requires the real display and exact receipt in the same event", () => {
  const budget = turnBudget(
    {
      provider: "compatible",
      model: "local",
      key: "",
      endpoint: "http://127.0.0.1:3100/chat/completions",
    },
    "请展示",
  ).receipt();
  const ref = {
    studyId: "a".repeat(64),
    path: [0, 0, "Ac"],
    seat: 0 as const,
    combo: "7d7h",
  };
  const shown: Display = {
    ...ref,
    panel: "strategy",
    board: ["9c", "6s", "2d", "Ac"],
  };
  const shownEvent = {
    seq: 1,
    operation: "view.show",
    status: "ok",
    durationMs: 1,
    references: [ref],
    receiptSha256: "c".repeat(64),
  };
  const trace = {
    turn: randomUUID(),
    version: 1,
    budget,
    events: [shownEvent],
  };
  const expected = { required: [], display: shown };
  assert.deepEqual(
    turnErrors({ trace, displayed: { ...shown, combo: "7h7d" } }, expected),
    [],
  );
  for (const change of [
    { seat: 1 as const },
    { path: [] },
    { combo: "7h7s" },
    { panel: "ev" },
    { board: ["9c", "6s", "2d", "Ah"] },
    { studyId: "b".repeat(64) },
  ]) {
    assert.deepEqual(
      turnErrors({ trace, displayed: { ...shown, ...change } }, expected),
      ["wrong-display"],
    );
  }
  assert.deepEqual(turnErrors({ trace }, expected), ["wrong-display"]);
  const split = [
    { ...shownEvent, operation: "node.locate" },
    { ...shownEvent, seq: 2, references: [{ ...ref, path: [] }] },
  ];
  assert.deepEqual(
    turnErrors(
      { trace: { ...trace, events: split }, displayed: shown },
      expected,
    ),
    ["wrong-display"],
  );
});
