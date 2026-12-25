import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  assessMachine,
  adjudicate,
  sequence,
  cases,
  preparation,
  fixtures,
  dimensions,
  summarizePerformance,
  providerToolFacts,
} from "./coach-evaluation.ts";
import { requireGrant, restrictFetch } from "./coach-evaluation-budget.ts";

const turn = sequence[0];
const ref = {
  studyId: fixtures.A.id,
  path: [],
  seat: 0 as const,
  combo: "7h7d",
};
const event = {
  seq: 1,
  operation: "combo.inspect",
  status: "ok",
  durationMs: 1,
  references: [ref],
  receiptSha256: "b".repeat(64),
};
const valid = {
  step: turn.step,
  answer: "大注一定亏一百bb",
  context: "",
  rendered: "显示数值",
  elapsed: 50,
  trace: { version: 1, turn: randomUUID(), events: [event] },
};
test("32 scenarios trace source and explicitly identify unavailable fixtures", () => {
  assert.equal(cases.size, 32);
  assert.deepEqual([...cases.keys()].sort(), Object.keys(preparation).sort());
  assert.equal(new Set(sequence.map((s) => s.step)).size, sequence.length);
  assert(sequence.length > 8);
  for (const s of sequence) assert(cases.has(s.caseId));
});
test("a successful tool does not certify pedagogy; fabricated advice needs human hard failure", () => {
  const m = assessMachine(turn, valid);
  assert.equal(m.status, "evidence-pass");
  assert.equal(m.modelGrade, "not-certified");
  const good = {
    reviewer: "a",
    scores: Object.fromEntries(dimensions.map((k) => [k, 2])),
    hardFailures: [],
    rationale: "reviewed the transcript and values",
  };
  const hard = {
    ...good,
    reviewer: "b",
    hardFailures: ["wrong EV claim"],
    rationale: "actual difference is not 100 bb",
  };
  assert.equal(
    adjudicate("scripted", m, [good, good]),
    "scripted-not-model-quality",
  );
  assert.equal(adjudicate("live", m, []), "awaiting-two-independent-reviews");
  assert.equal(adjudicate("live", m, [good, hard]), "fail");
  assert.equal(
    adjudicate("live", m, [good, { ...good, reviewer: "b" }]),
    "pass",
  );
});
test("reject display without actual ack, missing receipt, wrong combo or path, and stale node", () => {
  const wrong = { ...event, references: [{ ...ref, combo: "7s7h" }] };
  for (const events of [
    [],
    [wrong],
    [{ ...event, references: [{ ...ref, path: [0] }] }],
    [{ ...event, receiptSha256: undefined }],
  ])
    assert.equal(
      assessMachine(turn, { ...valid, trace: { ...valid.trace, events } })
        .status,
      "fail",
    );
  const display = sequence.find((s) => s.step === "10")!;
  assert.equal(
    assessMachine(display, { ...valid, displayed: ref }).status,
    "fail",
  );
  const trace = {
    ...valid.trace,
    events: [event, { ...event, seq: 2, operation: "view.show" }],
  };
  assert.equal(
    assessMachine(display, {
      ...valid,
      trace,
      displayed: { ...ref, combo: "7s7h" },
    }).status,
    "fail",
  );
  assert.equal(
    assessMachine(display, { ...valid, trace, displayed: ref }).status,
    "evidence-pass",
  );
  const missing = sequence.find((s) => s.step === "05")!;
  assert.equal(assessMachine(missing, valid).status, "fail");
  assert.equal(
    assessMachine(missing, { ...valid, trace: { ...valid.trace, events: [] } })
      .status,
    "evidence-pass",
  );
});
test("no implicit paid request, no redirect, caps reserved before dispatch including errors", async () => {
  assert.throws(() =>
    requireGrant({ COACH_EVAL_PROVIDER: "deepseek", COACH_EVAL_MODEL: "x" }),
  );
  let invoked = 0;
  const underlying: typeof fetch = async (_i, init) => {
    invoked++;
    assert.equal(init?.redirect, "error");
    return new Response("{}", { status: 500 });
  };
  const local = restrictFetch(underlying);
  assert.throws(() =>
    local.send("https://api.deepseek.com/chat/completions", {
      method: "POST",
      body: "{}",
    }),
  );
  const g = restrictFetch(underlying, {
    provider: "deepseek",
    model: "x",
    budget: { requests: 1, inputBytes: 100, outputTokens: 10 },
  });
  const body = JSON.stringify({ model: "x", max_tokens: 10 });
  assert.throws(() =>
    g.send("https://api.openai.com/v1/responses", { method: "POST", body }),
  );
  assert.throws(() =>
    g.send("https://api.deepseek.com/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "y", max_tokens: 10 }),
    }),
  );
  await g.send("https://api.deepseek.com/chat/completions", {
    method: "POST",
    body,
  });
  assert.throws(() =>
    g.send("https://api.deepseek.com/chat/completions", {
      method: "POST",
      body,
    }),
  );
  assert.equal(invoked, 1);
  assert.equal(g.receipt().outputTokens, 10);
});

test("provider-visible facts exclude prose, reasoning and credentials; latency missing is unknown", () => {
  const body = {
    messages: [
      {
        role: "assistant",
        reasoning_content: "private-NEVER",
        content: "invalid-NEVER",
      },
      { role: "user", content: "prompt-NEVER" },
      {
        role: "tool",
        tool_call_id: "x",
        content: JSON.stringify({
          ok: true,
          data: {
            node: {
              studyId: fixtures.A.id,
              path: [],
              frequencies: [0.1, 0.9],
              secret: "private-NEVER",
            },
            combo: "7h7d",
            actionEv: [1, 2],
            secret: "private-NEVER",
          },
        }),
      },
    ],
    authorization: "private-NEVER",
  };
  const facts = providerToolFacts(body);
  assert.equal(facts.length, 1);
  assert(!JSON.stringify(facts).includes("NEVER"));
  assert.match(JSON.stringify(facts), /actionEv/);
  const p = summarizePerformance([valid]);
  assert.equal(p.clientElapsed.n, 1);
  assert.equal(p.providerTokens.input.sum, null);
  assert.equal(p.providerRequestMs.n, 0);
});
