import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { askAgent, outcome } from "../../contracts/research-agent.ts";
import {
  turnBudget,
  routeResearch,
} from "../../runtime/research/turn-budget.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";

const config = {
  grant: { read: "library" as const, plans: false },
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
  assert.equal(sent, 3);
  assert.equal(executed, 1);
  assert.equal(b.receipt().reusedReads, 1);
  assert.equal(b.receipt().effectiveEffort, "high");
  assert.equal(b.receipt().stop, "no-progress");
});

test("different study and path are new evidence even when visible payloads match", async () => {
  const cfg = { ...config, researchBudget: "standard" as const };
  const b = turnBudget(cfg, q.question);
  const reads = [
    { studyId: "a".repeat(64), path: [] },
    { studyId: "b".repeat(64), path: [] },
    { studyId: "b".repeat(64), path: [1] },
    { studyId: "b".repeat(64), path: [2] },
  ];
  const executed: unknown[] = [];
  let requests = 0;
  const answer = await runAgent(
    { ...q, config: cfg },
    null,
    async (_operation, input) => {
      executed.push(input);
      return { ok: true, data: { actions: ["check"] } };
    },
    signal,
    async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      assert.notEqual(
        request.tool_choice,
        "none",
        "new study/path should not trip loop detection",
      );
      const n = requests++;
      return n === reads.length
        ? chat({
            content: "Different nodes confirmed.",
            reasoning_content: "temporary",
          })
        : chat(
            {
              reasoning_content: "temporary",
              tool_calls: [call("read" + n, "node_inspect", reads[n])],
            },
            undefined,
            "tool_calls",
          );
    },
    b,
  );
  assert.equal(answer, "Different nodes confirmed.");
  assert.deepEqual(executed, reads);
  assert.equal(requests, 5);
  assert.equal(b.receipt().synthesis, false);
});

test("a display request still gives the model a chance to act after one duplicate read", async () => {
  const cfg = { ...config, researchBudget: "standard" as const };
  const qDisplay = { ...q, config: cfg, question: "展示这个节点" };
  const b = turnBudget(cfg, qDisplay.question);
  let requests = 0;
  let executed = 0;
  const answer = await runAgent(
    qDisplay,
    null,
    async () => {
      executed++;
      return { ok: true, data: { actions: ["check"] } };
    },
    signal,
    async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      assert.notEqual(request.tool_choice, "none");
      const n = ++requests;
      if (n === 3)
        return chat({
          content: "无法确认展示。",
          reasoning_content: "temporary",
        });
      return chat(
        {
          reasoning_content: "temporary",
          tool_calls: [
            call("read" + n, "node_inspect", {
              studyId: "b".repeat(64),
              path: [],
            }),
          ],
        },
        undefined,
        "tool_calls",
      );
    },
    b,
  );
  assert.equal(answer, "无法确认展示。");
  assert.equal(executed, 1);
  assert.equal(requests, 3);
  assert.equal(b.receipt().synthesis, false);
});

test("embedded multi-turn service scopes identical reads to this turn and rejects stale study receipts", async () => {
  const cfg = { ...config, researchBudget: "standard" as const };
  let selected = "a".repeat(64);
  let stale = false;
  const readIds: string[] = [];
  const app = embeddedAgent(
    async (name, input) => {
      assert.equal(name, "node.inspect");
      const at = input as { studyId: string; path: number[] };
      readIds.push(at.studyId);
      const id = stale ? "a".repeat(64) : at.studyId;
      return {
        ok: true,
        data: {
          studyId: id,
          path: at.path,
          evidence: { studyId: id, path: at.path },
          actions: ["check"],
        },
      };
    },
    () => true,
    (...args) => {
      let n = 0;
      args[4] = async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        n++;
        if (body.tool_choice === "none") {
          return chat({
            content: stale ? "No verified node." : "Node confirmed.",
            reasoning_content: "temporary",
          });
        }
        return chat(
          {
            reasoning_content: "temporary",
            tool_calls: [
              call("read" + n, "node_inspect", { studyId: selected, path: [] }),
            ],
          },
          undefined,
          "tool_calls",
        );
      };
      return runAgent(...args);
    },
  );
  const history: typeof q.history = [];
  async function askTurn() {
    const frames: string[] = [];
    const res = Object.assign(new EventEmitter(), {
      destroyed: false,
      writableEnded: false,
      writeHead() {},
      end() {},
      write(chunk: string) {
        frames.push(chunk);
        return true;
      },
    }) as unknown as ServerResponse;
    const question = "Read the root of study " + selected;
    await app.serve(
      { ...q, config: cfg, turn: randomUUID(), history, question },
      res,
    );
    const done = frames
      .map((line) => JSON.parse(line))
      .find((event) => event.type === "done");
    assert(done, frames.join(""));
    const result = outcome.parse(done.result);
    history.push({ question, answer: result.answer, context: result.context });
    return result;
  }
  try {
    for (const id of ["a".repeat(64), "b".repeat(64)]) {
      selected = id;
      const r = await askTurn();
      assert.equal(r.trace?.budget?.providerRequests, 3);
      assert.equal(r.trace?.budget?.reusedReads, 1);
      assert.equal(r.trace?.budget?.stop, "no-progress");
      assert.equal(r.answer, "Node confirmed.");
      const verified = r.trace?.events.filter(
        (event) => event.status === "ok" && event.operation === "node.inspect",
      );
      assert.equal(verified?.length, 1);
      assert.equal(verified?.[0].references[0].studyId, id);
    }
    assert.deepEqual(readIds, ["a".repeat(64), "b".repeat(64)]);
    stale = true;
    const r = await askTurn();
    assert.equal(r.answer, "No verified node.");
    assert.equal(r.trace?.budget?.reusedReads, 0);
    assert(
      !r.trace?.events.some(
        (event) => event.status === "ok" && event.operation === "node.inspect",
      ),
    );
    assert(r.trace?.events.some((event) => event.code === "EVIDENCE_MISMATCH"));
  } finally {
    app.close();
  }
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
