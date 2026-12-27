import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  agentConfig,
  askAgent,
  type AgentConfig,
} from "../../contracts/research-agent.ts";
import {
  outputTokenChoices,
  reasoningBudget,
} from "../../contracts/provider-reasoning.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { providerRequest } from "../../runtime/research/provider-transport.ts";
import { turnBudget } from "../../runtime/research/turn-budget.ts";
import { contextProjectionBudget } from "../../runtime/research/evidence-projection.ts";
import { turnLatency } from "../../runtime/research/turn-latency.ts";
import { researchLatency } from "../../contracts/research-latency.ts";
const base: AgentConfig = {
  grant: { read: "library", plans: false }, // scripted cross-study reads with no active view
  provider: "deepseek",
  model: "deepseek-v4-pro",
  key: "fake-synthetic-key",
  researchBudget: "deep",
  reasoning: "high",
};
const q = (config: AgentConfig = base) =>
  askAgent.parse({
    config,
    question: "Explain the difference in poker theory.",
    focus: null,
    history: [],
    turn: randomUUID(),
    uiLocale: "en",
  });
const noTools = async (): Promise<never> =>
  assert.fail("unexpected tool execution");
const signal = new AbortController().signal;
const reply = (message: unknown, finish_reason = "stop") =>
  Response.json({
    choices: [{ message, finish_reason }],
    usage: {
      prompt_tokens: 100,
      completion_tokens: 7,
      completion_tokens_details: { reasoning_tokens: 4 },
    },
  });
const tool = (id: string, path: number[]) => ({
  id,
  type: "function",
  function: {
    name: "node_inspect",
    arguments: JSON.stringify({ studyId: "a".repeat(64), path }),
  },
});

test("manual caps validate exact provider capabilities, remain distinct from reasoning and connection probe", () => {
  assert.deepEqual(outputTokenChoices(base), [2048, 4096, 8192, 16384, 24576]);
  const c = agentConfig.parse({
    ...base,
    maxOutputTokens: 16384,
    maxModelRequests: 16,
    maxToolRounds: 6,
  });
  assert.equal(reasoningBudget({ ...c, reasoning: "low" }).outputTokens, 16384);
  assert.equal(
    (providerRequest(c, []) as Record<string, unknown>).max_tokens,
    16384,
  );
  assert.equal(
    (providerRequest(c, [], undefined, true) as Record<string, unknown>)
      .max_tokens,
    2048,
  );
  assert.equal(
    (
      providerRequest(
        { ...c, provider: "openai", model: "gpt-6.2-astra", reasoning: "low" },
        [],
      ) as Record<string, unknown>
    ).max_output_tokens,
    16384,
  );
  for (const invalid of [
    { maxOutputTokens: 9999 },
    { maxOutputTokens: 24577 },
    { maxModelRequests: 25 },
    { maxToolRounds: 24 },
  ])
    assert(!agentConfig.safeParse({ ...base, ...invalid }).success);
  assert(
    !agentConfig.safeParse({
      ...c,
      provider: "compatible",
      endpoint: "http://127.0.0.1:8080/chat/completions",
    }).success,
  );
  assert.equal(reasoningBudget(base).outputTokens, 16384);
  const b = turnBudget(
    { ...c, maxOutputTokens: 24576, maxModelRequests: 24 },
    "question",
  );
  assert.equal(b.receipt().limitCompletionTokens, 294912);
  assert.equal(b.receipt().limitRequests, 24);
  assert.equal(b.receipt().limitToolRounds, 6);
});

test("manual tool-round cap limits actual batches; zero means one final-only call", async () => {
  for (const maxToolRounds of [0, 2]) {
    const c = {
      ...base,
      maxModelRequests: 16,
      maxToolRounds,
      maxOutputTokens: 8192,
    };
    const question = q(c),
      b = turnBudget(c, question.question);
    let requests = 0,
      reads = 0;
    const answer = await runAgent(
      question,
      null,
      async () => ({ ok: true, data: { marker: ++reads } }),
      signal,
      async (_, init) => {
        const body = JSON.parse(String(init?.body));
        requests++;
        assert.equal(body.max_tokens, 8192);
        if (requests > maxToolRounds) {
          assert.equal(body.tool_choice, "none");
          return reply({ content: "Verified conclusion." });
        }
        return reply(
          {
            reasoning_content: "private-stub",
            tool_calls: [tool("c" + requests, [requests])],
          },
          "tool_calls",
        );
      },
      b,
    );
    assert.equal(answer, "Verified conclusion.");
    assert.equal(requests, maxToolRounds + 1);
    assert.equal(reads, maxToolRounds);
    assert.equal(b.receipt().toolRounds, maxToolRounds);
    assert.equal(b.receipt().limitToolRounds, maxToolRounds);
    assert.equal(b.receipt().stop, "tool-round-limit");
    assert.equal(b.receipt().finalOutputTokens, 8192);
  }
});

test("expanded 13 rounds actually reach the final and latency schema retains each request", async () => {
  const c = {
    ...base,
    maxModelRequests: 16,
    maxToolRounds: 13,
    maxOutputTokens: 4096,
  };
  const question = q(c);
  const b = turnBudget(c, question.question);
  const latency = turnLatency();
  let n = 0,
    reads = 0;
  const answer = await runAgent(
    question,
    null,
    async () => ({ ok: true, data: { i: ++reads } }),
    signal,
    async (_, init) => {
      const request = JSON.parse(String(init?.body));
      n++;
      if (n === 14) {
        assert.equal(request.tool_choice, "none");
        return reply({ content: "Fourteen requests concluded." });
      }
      assert.equal(request.max_tokens, 4096);
      return reply(
        { reasoning_content: "private-stub", tool_calls: [tool("r" + n, [n])] },
        "tool_calls",
      );
    },
    b,
    undefined,
    undefined,
    undefined,
    latency,
  );
  assert.equal(answer, "Fourteen requests concluded.");
  assert.equal(n, 14);
  assert.equal(reads, 13);
  assert.equal(b.receipt().toolRounds, 13);
  assert(researchLatency.safeParse(latency.snapshot()).success);
});

test("reasoning-only terminal and canonical length each receive one fresh tools-off synthesis without evidence", async () => {
  for (const kind of ["empty", "length"]) {
    const c = { ...base, maxOutputTokens: 16384, maxModelRequests: 2 };
    const question = q(c),
      b = turnBudget(c, question.question);
    let n = 0;
    const answer = await runAgent(
      question,
      null,
      noTools,
      signal,
      async (_, init) => {
        const body = JSON.parse(String(init?.body));
        n++;
        if (n === 1)
          return reply(
            {
              reasoning_content: "PRIVATE_REASONING_NEVER_REPLAY",
              content: null,
              ...(kind === "length" ? { tool_calls: [tool("bad", [])] } : {}),
            },
            kind === "length" ? "length" : "stop",
          );
        assert.equal(body.tools, undefined);
        assert.equal(body.messages.length, 2);
        assert(
          !JSON.stringify(body).includes("PRIVATE_REASONING_NEVER_REPLAY"),
        );
        assert.equal(body.max_tokens, 16384);
        assert.match(body.messages[1].content, /unavailable/);
        return reply({
          content: "In general, a range comparison needs actual evidence.",
        });
      },
      b,
    );
    assert.equal(n, 2);
    assert.match(answer, /In general/);
    assert.equal(b.receipt().status, "complete");
    assert.deepEqual(b.receipt().providerFinishes, [kind, "stop"]);
  }
});

test("failed final is honest partial, no third dispatch; unknown network spend and cancellation never retry", async () => {
  const c = { ...base, maxModelRequests: 2, maxOutputTokens: 2048 };
  const question = q(c);
  let n = 0;
  const b = turnBudget(c, question.question);
  const answer = await runAgent(
    question,
    null,
    noTools,
    signal,
    async () => {
      n++;
      return reply({ reasoning_content: "private", content: null }, "length");
    },
    b,
  );
  assert.equal(n, 2);
  assert.match(answer, /本机阶段性结果/);
  assert.equal(b.receipt().status, "partial");
  assert.deepEqual(b.receipt().providerFinishes, ["length", "length"]);
  for (const cancelled of [false, true]) {
    const controller = new AbortController(),
      budget = turnBudget(c, question.question);
    let sent = 0;
    await assert.rejects(
      runAgent(
        question,
        null,
        noTools,
        controller.signal,
        async () => {
          sent++;
          if (cancelled) controller.abort();
          throw Error("synthetic unknown spend");
        },
        budget,
      ),
    );
    assert.equal(sent, 1);
    assert.equal(budget.receipt().synthesis, false);
    assert.deepEqual(budget.receipt().providerFinishes, [
      cancelled ? "cancelled" : "network",
    ]);
  }
});

test("input budget reserves capacity independently without counting denied attempts as requests", () => {
  const b = contextProjectionBudget({
    maxProviderInputBytes: 100,
    maxTurnProviderInputBytes: 250,
  });
  assert(b.admitProviderInput(100, 20, 100));
  assert(!b.admitProviderInput(100, 20, 100));
  assert(b.admitProviderInput(100, 20));
  assert.equal(b.snapshot().providerRequestCount, 2);
  assert.equal(b.snapshot().providerInputDenied, 1);
  assert.equal(b.snapshot().requestedCompletionTokens, 40);
});

test("overlong public text gets visible partial label rather than discarded answer or hidden reasoning", async () => {
  const question = q(),
    b = turnBudget(base, question.question);
  const long = "Public poker explanation. ".repeat(700);
  const answer = await runAgent(
    question,
    null,
    noTools,
    signal,
    async () => reply({ content: long, reasoning_content: "SECRET_THOUGHT" }),
    b,
  );
  assert(answer.startsWith("Public poker explanation."));
  assert(answer.includes("Local display limit reached"));
  assert(answer.length <= 16000);
  assert(!answer.includes("SECRET_THOUGHT"));
  assert.equal(b.receipt().status, "partial");
  assert.equal(b.receipt().stop, "public-text-limit");
});

test("oversized real continuation is not sent; fresh final keeps verified facts but removes opaque provider state", async () => {
  const c = { ...base, maxModelRequests: 8, maxOutputTokens: 16384 };
  const question = q(c),
    b = turnBudget(c, question.question),
    latency = turnLatency();
  let sent = 0,
    reads = 0;
  const privateState = "ZZ_PRIVATE_OPAQUE_STATE_".repeat(9500);
  const answer = await runAgent(
    question,
    null,
    async () => ({
      ok: true,
      data: { evidenceMarker: "verified-row-" + ++reads },
    }),
    signal,
    async (_, init) => {
      const body = JSON.parse(String(init?.body));
      sent++;
      if (body.tools === undefined) {
        assert.equal(body.messages.length, 2);
        assert(!JSON.stringify(body).includes("ZZ_PRIVATE_OPAQUE_STATE_"));
        assert(JSON.stringify(body).includes("verified-row-1"));
        return reply({
          content: "A qualified answer from retained verified facts.",
        });
      }
      return reply(
        {
          reasoning_content: privateState,
          tool_calls: [tool("oversized" + sent, [sent])],
        },
        "tool_calls",
      );
    },
    b,
    undefined,
    undefined,
    undefined,
    latency,
  );
  assert.equal(answer, "A qualified answer from retained verified facts.");
  assert(sent <= 3 && sent >= 2);
  assert.equal(reads, sent - 1);
  assert.equal(b.receipt().stop, "input-limit");
  assert.equal(b.receipt().providerRequests, sent);
  assert.equal(latency.infraSnapshot().providerInputDenied, 1);
});
