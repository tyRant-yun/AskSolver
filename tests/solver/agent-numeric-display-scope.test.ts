import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { askAgent } from "../../contracts/research-agent.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { turnBudget } from "../../runtime/research/turn-budget.ts";
import {
  sameDisplayedNumericScope,
  storedValueCheck,
} from "../../runtime/research/numeric-coach.ts";
const studyId = "a".repeat(64),
  i = { studyId, path: [0, 0, "2c"], seat: 1 as const };
test("display scope distinguishes path, seat and an explicit physical hand while allowing a matrix for the same parent", () => {
  const target = { kind: "combo", combo: "AhKd" } as const;
  assert(sameDisplayedNumericScope(i, target, { ...i, combo: "KdAh" }));
  assert(sameDisplayedNumericScope(i, target, i));
  assert(
    !sameDisplayedNumericScope(i, target, { ...i, seat: 0, combo: "AhKd" }),
  );
  assert(!sameDisplayedNumericScope(i, target, { ...i, combo: "AsKd" }));
  assert(!sameDisplayedNumericScope(i, target, { ...i, path: [0] }));
  assert(
    !sameDisplayedNumericScope(i, target, { ...i, studyId: "b".repeat(64) }),
  );
  assert(!sameDisplayedNumericScope(i, target, { studyId, path: i.path }));
  assert(!sameDisplayedNumericScope(i, target, { ...i, combo: "Ah" }));
});
test("class evidence allows a concrete member, but not another class or seat", () => {
  assert(
    sameDisplayedNumericScope(
      i,
      { kind: "hand", hand: "AKo" },
      { ...i, combo: "KdAh" },
    ),
  );
  assert(
    !sameDisplayedNumericScope(
      i,
      { kind: "hand", hand: "AKo" },
      { ...i, combo: "AdKd" },
    ),
  );
  assert(
    sameDisplayedNumericScope(i, { kind: "range" }, { ...i, combo: "AdKd" }),
  );
  assert(!sameDisplayedNumericScope(i, { kind: "range" }, { ...i, seat: 0 }));
});

test("failed EQ never replays history or a provider draft as evidence", async () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    config: {
      provider: "compatible",
      model: "local",
      key: "",
      endpoint: "http://127.0.0.1:3100/chat/completions",
      grant:{read:"library",plans:false},
    },
    question: "What is the exact EQ for this hand?",
    uiLocale: "en",
    focus: { ...i, panel: "strategy", combo: "AhKd" },
    history: [{ question: "Earlier hand?", answer: "EQ 91.873%", context: "" }],
    digest: "Prior hint: EQ 91.873%",
  });
  const id = {
    ...i,
    version: "asksolver-harness/1",
    gameId: "b".repeat(64),
    contextId: "c".repeat(64),
    rootBoard: ["8d", "3s", "4h"],
    board: ["8d", "3s", "4h", "2c"],
    actor: 1,
    kind: "decision",
    actions: ["check", "bet-to:500"],
    scope: "complete-tree",
    encoding: "raw-average-fp32",
    evaluatorSha256: null,
    archiveKind: "policy-lossless-1",
    valueAvailability: "deferred",
  };
  const evidence = { focus: q.focus, node: { ...id, harnessIdentity: id } };
  const calls: string[] = [],
    drafts: string[] = [];
  const budget = turnBudget(q.config, q.question);
  let body = "";
  const answer = await runAgent(
    q,
    evidence,
    async (name) => {
      calls.push(name);
      return {
        ok: false,
        code: "POLICY_EQUITY_UNAVAILABLE",
        message: "Unavailable",
      };
    },
    new AbortController().signal,
    async (_, init) => {
      body = String(init?.body);
      const content =
        "EQ 91.873% carried over from the previous selection, without verification.";
      const frames = [
        { delta: { content }, finish_reason: null },
        { delta: {}, finish_reason: "stop" },
      ];
      return new Response(
        frames
          .map(
            (f) =>
              "data: " +
              JSON.stringify({ choices: [{ index: 0, ...f }] }) +
              "\n\n",
          )
          .join("") + "data: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
    budget,
    undefined,
    undefined,
    (text) => drafts.push(text),
  );
  assert.deepEqual(calls, ["range.equity"]);
  assert.match(body, /Earlier hand/);
  assert.doesNotMatch(body, /91\.873/);
  assert.deepEqual(drafts, []);
  assert.match(answer, /Evidence limitation/);
  assert.doesNotMatch(answer, /91\.873/);
  assert.deepEqual(budget.receipt().providerFinishes, ["stop"]);
  assert.deepEqual(budget.receipt().missingEvidence, [
    "NUMERIC_EQUITY_UNAVAILABLE",
  ]);

  const stored = {
    ...id,
    archiveKind: "legacy-valued",
    valueAvailability: "stored-deferred",
  };
  const guard = storedValueCheck(q, {
    ...evidence,
    node: { ...id, harnessIdentity: stored },
  });
  assert(guard);
  const row = {
    seat: 1,
    combo: "KdAh",
    jointMass: 1,
    ev: null,
    eq: 0,
    node: {
      harnessIdentity: { ...stored, valueAvailability: "archived-ready" },
    },
  };
  assert(guard.accepts("combo.inspect", row));
  assert(!guard.accepts("combo.inspect", { ...row, eq: null }));
  assert(!guard.accepts("combo.inspect", { ...row, combo: "KcAh" }));
  assert(
    !guard.accepts("combo.inspect", {
      ...row,
      node: { harnessIdentity: stored },
    }),
  );
});
