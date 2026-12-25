import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { test } from "node:test";
import type { z } from "zod";
import { askAgent, outcome } from "../../contracts/research-agent.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import {
  localFactAnswer,
  localFactIntent,
  unboundCurrentNode,
} from "../../runtime/research/local-fact.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { routeResearch } from "../../runtime/research/turn-budget.ts";
import { providerRequest } from "../../runtime/research/provider-transport.ts";

const studyId = "a".repeat(64);
const gameId = "b".repeat(64);
const board = ["2c", "3d", "4h"];
const focus = {
  studyId,
  path: [],
  seat: 0 as const,
  panel: "strategy",
  combo: "AsKd",
};
const config = {
  provider: "deepseek" as const,
  model: "deepseek-v4-pro",
  key: "fixture-no-network",
  reasoning: "high" as const,
  researchBudget: "auto" as const,
};
const units = {
  amount: "cbb",
  ev: "display-bb",
  quality: "centred-bb",
  frequency: "fraction",
  equity: "fraction",
};
const row = {
  combo: "AsKd",
  handClass: "AKo",
  blocked: false,
  reach: 1,
  jointMass: 0.5,
  opponentMass: 0.5,
  ev: 1.25,
  eq: 0.625,
  eqr: 1,
  strategy: [0.4, 0.6],
  actionEv: [1, 2],
  bestEvBb: 2,
  actionLossBb: [1, 0],
  strategyLossBb: 0.4,
};
function receipt(revision: string) {
  return {
    revision,
    focus,
    node: {
      studyId,
      gameId,
      path: [],
      board,
      kind: "decision",
      actor: 0,
      potBb: 11,
      absoluteReach: 0.9,
      actions: ["check", "bet-to:800"],
      frequencies: [0.2, 0.8],
      ev: [2, 9],
      eq: [0.5, 0.5],
      eqr: [1, 1],
      units,
      evidence: { studyId, path: [], seat: 0 },
    },
    facts: { board, combo: { ...row } },
  };
}
const question = (question: string, overrides = {}) =>
  askAgent.parse({
    turn: randomUUID(),
    focus,
    config,
    history: [],
    question,
    ...overrides,
  });
function stub(rewrite: (v: ReturnType<typeof receipt>) => unknown = (v) => v) {
  let provider = 0;
  let reads = 0;
  const requests: Record<string, any>[] = [];
  const agent = embeddedAgent(
    async (name, _, __, local) => {
      assert.equal(name, "view.current");
      reads++;
      assert(local?.revision);
      return { ok: true, data: rewrite(receipt(local.revision)) };
    },
    () => true,
    (...args: Parameters<typeof runAgent>) => {
      args[4] = async (_, init) => {
        provider++;
        const request = JSON.parse(String(init?.body));
        requests.push(request);
        return Response.json({
          choices: [
            {
              message: {
                content: "Archived combo EV 1.250 bb.",
                reasoning_content: "fixture-in-memory",
              },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 30,
            completion_tokens_details: { reasoning_tokens: 20 },
          },
        });
      };
      return runAgent(...args);
    },
  );
  async function ask(q: z.infer<typeof askAgent>) {
    const events: Record<string, any>[] = [];
    const res = Object.assign(new EventEmitter(), {
      destroyed: false,
      writableEnded: false,
      writeHead() {},
      write(s: string) {
        events.push(JSON.parse(s));
        return true;
      },
      end() {},
    }) as unknown as ServerResponse;
    await agent.serve(q, res);
    const done = events.find((event) => event.type === "done");
    assert(done, JSON.stringify(events));
    return { result: outcome.parse(done.result), events };
  }
  return {
    ask,
    requests,
    numProvider: () => provider,
    numReads: () => reads,
    close: () => agent.close(),
  };
}

test("explicit Auto exact current-node facts save one provider call and retain the same bound numeric evidence", async () => {
  const fixture = stub();
  try {
    const text = "What is the selected combo's EV?";
    const old = await fixture.ask(
      question(text, { config: { ...config, researchBudget: undefined } }),
    );
    assert.match(old.result.answer, /1\.250 bb/);
    assert.equal(fixture.numProvider(), 1);
    const request = fixture.requests[0];
    const data = JSON.parse(request.messages.at(-1).content).evidence;
    assert.equal(data.facts.combo.ev, 1.25);
    assert.equal(data.node.studyId, studyId);
    const direct = await fixture.ask(question(text));
    assert.match(
      direct.result.answer,
      /Verified local archive data.*No model call/,
    );
    assert.match(direct.result.answer, /OOP AsKd.*1\.250 bb/);
    assert.equal(fixture.numProvider(), 1);
    assert.equal(fixture.numReads(), 2);
    assert.equal(direct.result.trace?.budget?.providerRequests, 0);
    assert.equal(direct.result.trace?.budget?.completionTokens, 0);
    assert.deepEqual(direct.result.trace?.latency?.requests, []);
    assert.equal(direct.result.trace?.budget?.localReads, 1);
    assert.equal(direct.result.trace?.budget?.status, "complete");
    assert.deepEqual(
      direct.result.trace?.events[0].references,
      old.result.trace?.events[0].references,
    );
    assert(direct.result.trace?.events[0].receiptSha256);
    assert.equal(direct.result.trace?.events.length, 1);
    assert(!direct.result.proposal && !direct.result.presentation);
    assert(
      !direct.events.some(
        (event) =>
          event.type === "display" || event.activity?.phase === "model",
      ),
    );
  } finally {
    fixture.close();
  }
});

test("exact fact grammar handles both languages and preserves display-bb, equity and selected action frequency", () => {
  const revision = randomUUID(),
    data = receipt(revision);
  for (const text of [
    "当前节点底池是多少？",
    "请问这个节点的底池多大",
    "What is the current pot size?",
    "How big is the current pot?",
  ]) {
    assert.match(
      localFactAnswer(question(text), data, revision) ?? "",
      /11\.000 bb/,
    );
  }
  for (const text of [
    "当前选中组合的 EV 是多少？",
    "请当前组合EV多少",
    "What is the selected combo EV?",
    "Just tell me the current combo's EV",
  ]) {
    assert.match(
      localFactAnswer(question(text), data, revision) ?? "",
      /1\.250 bb/,
    );
  }
  for (const text of [
    "选中组合权益多少？",
    "What is the currently selected combo's equity?",
  ]) {
    assert.match(
      localFactAnswer(question(text), data, revision) ?? "",
      /62\.500%/,
    );
  }
  for (const text of [
    "当前具体手牌过牌频率多少",
    "What's the current combo check frequency?",
  ]) {
    assert.match(
      localFactAnswer(question(text), data, revision) ?? "",
      /40\.000%/,
    );
  }
  // Zero is a valid stored result for an available positively reached combo.
  const zero = {
    ...data,
    facts: { ...data.facts, combo: { ...row, strategy: [0, 1] } },
  };
  assert.match(
    localFactAnswer(question("当前组合过牌频率多少"), zero, revision) ?? "",
    /0\.000%/,
  );
});

test("teaching, ambiguous context, multiple metrics and fixed manual effort never take the fact route", async () => {
  const texts = [
    "为什么当前组合的EV是1.25？",
    "当前组合EV多少，为什么？",
    "当前组合EV和权益是多少？",
    "如果换成 AhKd，当前组合权益多少",
    "当前这个EV是多少？",
    "比较当前组合和另一个组合的过牌频率",
    "What is the selected combo EV and why?",
    "What is the selected combo EV on the turn?",
    "Should I check the selected combo?",
    "What was the selected combo's EV in the previous study?",
  ];
  for (const text of texts)
    assert.equal(localFactIntent(question(text)), undefined, text);
  assert.equal(
    localFactIntent(
      question("当前组合EV多少", { selection: { seat: 0, combo: "AsKd" } }),
    ),
    undefined,
  );
  const fixture = stub();
  try {
    await fixture.ask(question(texts[7]));
    assert.equal(fixture.numProvider(), 1);
    const fixed = await fixture.ask(
      question("What is the selected combo EV?", { fixedReasoning: true }),
    );
    assert.equal(fixture.numProvider(), 2);
    assert.equal(fixed.result.trace?.budget?.effectiveEffort, "high");
    assert.equal(fixture.requests.at(-1)?.reasoning_effort, "high");
  } finally {
    fixture.close();
  }
});

test("missing, blocked, zero reach, wrong unit, incompatible seat or stale evidence falls back rather than inventing zero", async () => {
  const revision = randomUUID(),
    data = receipt(revision);
  const q = question("当前组合EV多少");
  const invalid = [
    { ...data, revision: randomUUID() },
    { ...data, node: { ...data.node, units: { ...units, ev: "cbb" } } },
    { ...data, node: { ...data.node, actor: 1 } },
    { ...data, node: { ...data.node, studyId: gameId } },
    { ...data, facts: { ...data.facts, board: ["2c", "3d", "4c"] } },
    ...[
      { ev: null },
      { blocked: true },
      { jointMass: 0 },
      { reach: 0 },
      { combo: "AhKd" },
    ].map((change) => ({
      ...data,
      facts: { ...data.facts, combo: { ...row, ...change } },
    })),
  ];
  for (const value of invalid)
    assert.equal(localFactAnswer(q, value, revision), undefined);
  assert.equal(
    localFactAnswer(question("当前组合跟注频率多少"), data, revision),
    undefined,
  );
  const fixture = stub((v) => ({
    ...v,
    facts: { ...v.facts, combo: { ...row, ev: null } },
  }));
  try {
    const { result } = await fixture.ask(q);
    assert.equal(fixture.numProvider(), 1);
    assert(!result.answer.includes("已核验数据"));
  } finally {
    fixture.close();
  }
});

test("fixed per-turn override keeps the selected supported effort while Auto still routes investigation budget", async () => {
  assert.equal(
    routeResearch(config, "Read current pot").config.reasoning,
    "low",
  );
  assert.equal(
    routeResearch(config, "Read current pot", true).config.reasoning,
    "high",
  );
  const configurations = [
    { ...config, reasoning: "max" as const },
    {
      ...config,
      provider: "openai" as const,
      model: "gpt-6.3-astra",
      reasoning: "xhigh" as const,
    },
    {
      ...config,
      provider: "openai" as const,
      model: "gpt-6.3-astra",
      reasoning: "max" as const,
    },
  ];
  for (const c of configurations) {
    const routed = routeResearch(c, "Read current pot", true);
    assert.equal(routed.config.reasoning, c.reasoning);
    assert.equal(routed.effective, "quick");
    const wire = providerRequest(routed.config, [
      { role: "user", content: "fixture" },
    ]);
    if (c.provider === "openai") {
      assert("reasoning" in wire);
      assert.deepEqual(wire.reasoning, { effort: c.reasoning });
    } else {
      assert("reasoning_effort" in wire);
      assert.equal(wire.reasoning_effort, c.reasoning);
    }
  }
  assert.equal(
    askAgent.safeParse({
      ...question("current pot"),
      fixedReasoning: true,
      config: { ...config, reasoning: "default" },
    }).success,
    false,
  );
  assert.equal(
    askAgent.safeParse({
      ...question("current pot"),
      fixedReasoning: true,
      config: { ...config, reasoning: undefined },
    }).success,
    false,
  );
});

test("a missing current decision never dispatches a model or silently opens the previous root", async () => {
  const app = stub();
  try {
    const q = question("我现在这个节点，77怎么打？", {
      focus: null,
      history: [
        { question: "77?", answer: "previous", context: JSON.stringify(focus) },
      ],
    });
    const { result } = await app.ask(q);
    assert.equal(app.numProvider(), 0);
    assert.equal(app.numReads(), 0);
    assert.match(result.answer, /没有选中/);
    assert.deepEqual(result.trace?.events, []);
    assert.equal(
      unboundCurrentNode({ ...q, question: "回到刚才那个节点，77怎么打？" }),
      undefined,
    );
    assert.equal(
      unboundCurrentNode({ ...q, question: "如果转牌是 Ac，这个节点怎么打？" }),
      undefined,
    );
    assert.match(
      unboundCurrentNode({
        ...q,
        uiLocale: "en",
        question: "Should I call at this node?",
      })!,
      /No current decision/,
    );
  } finally {
    app.close();
  }
});
