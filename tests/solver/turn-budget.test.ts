import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { askAgent } from "../../contracts/research-agent.ts";
import {
  turnBudget,
  routeResearch,
} from "../../runtime/research/turn-budget.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";

const config = {
  provider: "deepseek" as const,
  model: "deepseek-v4-pro",
  key: "synthetic-turn-budget",
  reasoning: "high" as const,
  researchBudget: "quick" as const,
};
const q = askAgent.parse({
  config,
  turn: randomUUID(),
  focus: null,
  question: "列出档案",
  history: [],
});
const signal = new AbortController().signal;
const noTools = async (): Promise<never> =>
  assert.fail("tool execution forbidden");
const call = (
  id: string,
  name = "study_list",
  args: unknown = { limit: 1 },
) => ({
  type: "function",
  id,
  function: { name, arguments: JSON.stringify(args) },
});
const chat = (
  message: unknown,
  usage: unknown = {
    prompt_tokens: 100,
    completion_tokens: 30,
    completion_tokens_details: { reasoning_tokens: 20 },
  },
  finish_reason = "stop",
) => Response.json({ choices: [{ message, finish_reason }], usage });

test("Auto routes within explicit ceilings; old settings do not silently enable or increase reasoning", () => {
  const c = {
    ...config,
    reasoning: "max" as const,
    researchBudget: "auto" as const,
  };
  assert.equal(routeResearch(c, "读取频率").effective, "quick");
  assert.equal(routeResearch(c, "读取频率").config.reasoning, "low");
  assert.equal(routeResearch(c, "解释为什么混合策略").effective, "standard");
  assert.equal(routeResearch(c, "解释为什么混合策略").config.reasoning, "high");
  assert.equal(routeResearch(c, "设计Node Lock反事实实验").effective, "deep");
  assert.equal(
    routeResearch(c, "设计Node Lock反事实实验").config.reasoning,
    "max",
  );
  assert.equal(
    routeResearch({ ...c, reasoning: "none" }, "设计反事实实验").config
      .reasoning,
    "none",
  );
  assert.equal(
    routeResearch(
      { ...config, researchBudget: undefined, reasoning: undefined },
      "实验",
    ).effective,
    "legacy",
  );
  assert.equal(
    routeResearch(
      { ...config, researchBudget: undefined, reasoning: undefined },
      "实验",
    ).config.reasoning,
    undefined,
  );
});

test("quick research reserves one synthesis, enforces semantic cap and reports actual provider usage", async () => {
  const b = turnBudget(config, q.question);
  let sent = 0,
    executed = 0;
  const activity: string[] = [];
  const answer = await runAgent(
    q,
    null,
    async () => ({ ok: true, data: { entries: [++executed] } }),
    signal,
    async (_, init) => {
      const body = JSON.parse(String(init?.body));
      sent++;
      if (sent === 3) {
        assert.equal(body.tool_choice, "none");
        assert(body.messages.at(-1).content.includes("最终综合轮"));
        assert(
          body.messages.at(-2).content.includes("RESEARCH_BUDGET_EXHAUSTED"),
        );
        return chat({
          content: "预算内结论",
          reasoning_content: "in-memory-only",
        });
      }
      assert.equal(body.tool_choice, undefined);
      return chat(
        {
          content: null,
          reasoning_content: "temporary",
          tool_calls: [call("a" + sent), call("b" + sent), call("c" + sent)],
        },
        undefined,
        "tool_calls",
      );
    },
    b,
    undefined,
    (state) => activity.push(state.phase),
  );
  assert.deepEqual(activity, ["model", "model", "synthesis"]);
  assert.equal(answer, "预算内结论");
  assert.equal(sent, 3);
  assert.equal(executed, 4);
  const receipt = b.receipt();
  assert.equal(receipt.synthesis, true);
  assert.equal(receipt.stop, "semantic-limit");
  assert.equal(receipt.semanticCalls, 4);
  assert.equal(receipt.providerRequests, 3);
  assert.equal(receipt.completionTokens, 90);
  assert.equal(receipt.reasoningTokens, 60);
  assert.equal(receipt.inputTokens, 300);
  assert.equal(receipt.chargedCompletionUpperBound, 90);
});

test("ordinary direct answer does not spend a reserve call; unknown usage stays unknown", async () => {
  const b = turnBudget(config, q.question);
  let sent = 0;
  const answer = await runAgent(
    q,
    null,
    noTools,
    signal,
    async () => {
      sent++;
      return chat(
        { content: "直接回答", reasoning_content: "temporary" },
        null,
      );
    },
    b,
  );
  assert.equal(answer, "直接回答");
  assert.equal(sent, 1);
  const r = b.receipt();
  assert.equal(r.synthesis, false);
  assert.equal(r.completionTokens, null);
  assert.equal(r.inputTokens, null);
  assert.equal(r.chargedCompletionUpperBound, 16384);
});

test("pure identical requests reuse checked receipt and repeated lack of progress triggers synthesis", async () => {
  const cfg = { ...config, researchBudget: "standard" as const };
  const b = turnBudget(cfg, q.question);
  let sent = 0,
    executed = 0;
  const answer = await runAgent(
    { ...q, config: cfg },
    null,
    async () => {
      executed++;
      return { ok: true, data: { actions: ["check"] } };
    },
    signal,
    async (_, init) => {
      const req = JSON.parse(String(init?.body));
      sent++;
      if (req.tool_choice === "none")
        return chat({
          content: "已核验一次，无需重复",
          reasoning_content: "temporary",
        });
      const args =
        sent % 2
          ? { studyId: "a".repeat(64), path: [] }
          : { path: [], studyId: "a".repeat(64) };
      return chat(
        {
          reasoning_content: "temporary",
          tool_calls: [call("call" + sent, "node_inspect", args)],
        },
        undefined,
        "tool_calls",
      );
    },
    b,
  );
  assert.equal(answer, "已核验一次，无需重复");
  assert.equal(sent, 4);
  assert.equal(executed, 1);
  assert.equal(b.receipt().reusedReads, 2);
  assert.equal(b.receipt().stop, "no-progress");
});

test("time exhaustion before synthesis returns program-stage result without a charged extra request", async () => {
  let time = 100;
  const b = turnBudget(config, q.question, () => time);
  let sent = 0,
    tools = 0;
  const answer = await runAgent(
    q,
    null,
    async () => {
      tools++;
      time += 200000;
      return { ok: true, data: { entries: [] } };
    },
    signal,
    async () => {
      sent++;
      return chat(
        { reasoning_content: "temporary", tool_calls: [call("a")] },
        undefined,
        "tool_calls",
      );
    },
    b,
  );
  assert.match(answer, /本机阶段性结果/);
  assert.equal(sent, 1);
  assert.equal(tools, 1);
  assert.equal(b.receipt().stop, "time-limit");
  assert.equal(b.receipt().status, "partial");
});

test("final Responses synthesis tool call is forbidden, and provider length ends once with bounded program result", async () => {
  for (const failure of ["illegal-tool", "length"]) {
    const cfg = {
      ...config,
      provider: "openai" as const,
      model: "gpt-6.3-astra",
    };
    const b = turnBudget(cfg, q.question);
    let sent = 0,
      executed = 0;
    const answer = await runAgent(
      { ...q, config: cfg },
      null,
      async () => ({ ok: true, data: { entries: [++executed] } }),
      signal,
      async (_, init) => {
        const req = JSON.parse(String(init?.body));
        sent++;
        const fn = {
          type: "function_call",
          call_id: "c" + sent,
          name: "study_list",
          arguments: '{"limit":1}',
        };
        if (sent === 3) {
          assert.equal(req.tool_choice, "none");
          return Response.json({
            status: failure === "length" ? "incomplete" : "completed",
            output: [fn],
            usage: {
              input_tokens: 10,
              output_tokens: 5,
              output_tokens_details: { reasoning_tokens: 2 },
            },
          });
        }
        return Response.json({
          status: "completed",
          output: [fn],
          usage: {
            input_tokens: 10,
            output_tokens: 5,
            output_tokens_details: { reasoning_tokens: 2 },
          },
        });
      },
      b,
    );
    assert.match(answer, /本机阶段性结果/);
    assert.equal(sent, 3);
    assert.equal(executed, 2);
    assert.equal(b.receipt().status, "partial");
    assert.equal(b.receipt().stop, "provider-incomplete");
    assert.equal(b.receipt().completionTokens, 15);
  }
});

test("remaining-time, local, and generation allowances are reserved before dispatch, not after", () => {
  let now = 0;
  const b = turnBudget(config, q.question, () => now);
  for (let i = 0; i < 32; i++) assert(b.localRead());
  assert(!b.localRead());
  assert.equal(b.reason(), "local-limit");
  const b2 = turnBudget(config, q.question, () => now);
  for (let i = 0; i < 2; i++) {
    const req = b2.begin(false);
    assert(req);
    b2.finish();
  }
  assert.equal(b2.reason(), "request-limit");
  b2.startSynthesis("request-limit");
  const final = b2.begin(true);
  assert(final && final.outputTokens > 0);
  b2.finish();
  assert.equal(b2.begin(true), undefined);
  assert(
    b2.receipt().chargedCompletionUpperBound <=
      b2.receipt().limitCompletionTokens,
  );
});

test("user cancellation does not trigger synthesis or any further charged request", async () => {
  const controller = new AbortController();
  const b = turnBudget(config, q.question);
  let sent = 0;
  await assert.rejects(
    runAgent(
      q,
      null,
      async () => {
        controller.abort();
        return { ok: true, data: {} };
      },
      controller.signal,
      async () => {
        sent++;
        return chat(
          { reasoning_content: "temporary", tool_calls: [call("a")] },
          undefined,
          "tool_calls",
        );
      },
      b,
    ),
    /停止/,
  );
  assert.equal(sent, 1);
  assert.equal(b.receipt().synthesis, false);
});
