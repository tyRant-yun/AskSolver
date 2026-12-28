import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";
import { askAgent } from "../../contracts/research-agent.ts";
import { operations } from "../../contracts/research.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";

const q = askAgent.parse({
  turn: randomUUID(),
  config: {
    provider: "deepseek",
    model: "example",
    key: "private-test-credential",
    grant: { read:"library", plans:true }, // exercises discovery and explicit previews
  },
  history: [{ question: "之前问过的牌", answer: "旧答案", context: "旧证据" }],
  focus: null,
  question: "查找并展示这手牌",
});
const signal = new AbortController().signal;
const studyId = "f".repeat(64);
const node = { studyId, path: [] };
const call = (id: string, name: string, input: unknown = {}) => ({
  type: "function",
  id,
  function: { name, arguments: JSON.stringify(input) },
});
const reply = (message: unknown) => Response.json({ choices: [{ message }] });
const requestBody = z.object({
  model: z.string(),
  tools: z.array(
    z.object({
      function: z.object({
        name: z.string(),
        parameters: z.object({ type: z.literal("object") }),
      }),
    }),
  ),
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.string().nullable(),
      reasoning_content: z.string().optional(),
      tool_call_id: z.string().optional(),
    }),
  ),
});

test("DeepSeek chains lookups and display, returning tool results by id and keeping reasoning within the turn", async () => {
  const executed: unknown[] = [];
  let round = 0;
  const answer = await runAgent(
    q,
    null,
    async (name, input) => {
      executed.push([name, input]);
      if (name === "study.list")
        return { ok: true, data: { entries: [{ studyId }] } };
      if (name === "view.show")
        return { ok: true, data: { status: "shown", evidence: node } };
      return { ok: true, data: { ...node, actor: 0 } };
    },
    signal,
    async (url, init) => {
      const req = new Request(url, init);
      assert.equal(req.url, "https://api.deepseek.com/chat/completions");
      assert.equal(req.redirect, "error");
      assert.equal(req.headers.get("authorization"), "Bearer " + q.config.key);
      const body = await req.text();
      assert(!body.includes(q.config.key));
      assert.match(body, /"thinking":\{"type":"disabled"\}/);
      const { model, tools, messages } = requestBody.parse(JSON.parse(body));
      assert.equal(model, q.config.model);
      assert.deepEqual(
        tools.map((t) => t.function.name).sort(),
        Object.keys(operations)
          .filter((k) => !k.endsWith(".submit"))
          .map((k) => k.replace(".", "_"))
          .sort(),
      );
      assert.deepEqual(messages.slice(1, 4), [
        {
          role: "user",
          content: JSON.stringify({
            question: "之前问过的牌",
            context: "旧证据",
          }),
        },
        { role: "assistant", content: "旧答案" },
        {
          role: "user",
          content: JSON.stringify({ question: q.question, evidence: null }),
        },
      ]);
      round++;
      if (round === 1)
        return reply({
          content: null,
          reasoning_content: "this turn only",
          tool_calls: [
            call("a", "study_list", { limit: 10 }),
            call("b", "capabilities_get"),
          ],
        });
      assert.equal(messages[4].reasoning_content, "this turn only");
      assert.equal(messages[5].tool_call_id, "a");
      assert(messages[5].content?.includes(studyId));
      assert.equal(messages[6].tool_call_id, "b");
      if (round === 2)
        return reply({ tool_calls: [call("c", "node_inspect", node)] });
      if (round === 3)
        return reply({
          tool_calls: [call("d", "view_show", { ...node, panel: "strategy" })],
        });
      assert(messages.at(-1)?.content?.includes("shown"));
      return reply({ content: " 已展示 ", reasoning_content: "hidden" });
    },
  );
  assert.equal(answer, "已展示");
  assert.deepEqual(executed, [
    ["study.list", { limit: 10 }],
    ["capabilities.get", {}],
    ["node.inspect", node],
    ["view.show", { ...node, panel: "strategy" }],
  ]);
});

test("OpenAI receives current evidence, refuses invented writes, and forwards validated proposal requests only", async () => {
  const focus = { ...node, panel: "strategy", seat: 0 as const };
  const evidence = { focus, node, facts: { potBb: 11 } };
  const jobId = randomUUID();
  const plan = {
    ...node,
    root: [],
    path: [1],
    mode: "equilibrium",
    rounds: 80,
    rule: { kind: "aggregate", action: "fold", deltaPp: 10 },
  };
  const executed: unknown[] = [];
  let round = 0;
  const answer = await runAgent(
    { ...q, focus, config: { ...q.config, provider: "openai" } },
    evidence,
    async (name, input) => {
      executed.push([name, input]);
      return { ok: true, data: { pending: true } };
    },
    signal,
    async (url, init) => {
      assert.equal(String(url), "https://api.openai.com/v1/chat/completions");
      const { messages } = requestBody.parse(JSON.parse(String(init?.body)));
      assert.equal(
        messages[3].content,
        JSON.stringify({ question: q.question, evidence }),
      );
      if (!round++)
        return reply({
          reasoning_content: "ignored",
          tool_calls: [
            call("a", "solve_submit"),
            call("b", "experiment_submit"),
            call("c", "solve.submit"),
            call("d", "job_cancel", { jobId, accept: true }),
            call("e", "study_list", { limit: 101 }),
            {
              type: "function",
              id: "f",
              function: { name: "view_show", arguments: "{" },
            },
            call("g", "constraint_preview", plan),
            call("h", "job_cancel", { jobId }),
          ],
        });
      assert.equal(messages[4].reasoning_content, undefined);
      for (const m of messages.slice(5, 8))
        assert.match(m.content ?? "", /INFORMATION_RESTRICTED/);
      for (const m of messages.slice(8, 11))
        assert.match(m.content ?? "", /INVALID_INPUT/);
      return reply({ content: "等待确认" });
    },
  );
  assert.equal(answer, "等待确认");
  assert.deepEqual(executed, [
    ["constraint.preview", plan],
    ["job.cancel", { jobId }],
  ]);
});

test("compatible local endpoint omits credentials and provider settings and rejects remote HTTP", async () => {
  const config = {
    provider: "compatible" as const,
    endpoint: "http://127.0.0.1:11434/v1/chat/completions",
    model: "local",
    key: "",
  };
  const sent: Request[] = [];
  const send: typeof fetch = async (url, init) => {
    sent.push(new Request(url, init));
    return reply({ content: "本机回答" });
  };
  const noTools = async (): Promise<never> => assert.fail("unexpected tool");
  assert.equal(
    await runAgent({ ...q, config }, null, noTools, signal, send),
    "本机回答",
  );
  await assert.rejects(
    runAgent(
      {
        ...q,
        config: {
          ...config,
          endpoint: "http://example.com/chat/completions",
          key: q.config.key,
        },
      },
      null,
      noTools,
      signal,
      send,
    ),
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, config.endpoint);
  assert.equal(sent[0].redirect, "error");
  assert(!sent[0].headers.has("Authorization"));
  assert.doesNotMatch(
    await sent[0].text(),
    /"thinking"|"reasoning_content"|"max_completion_tokens"/,
  );
});

test("compatible capability prefetch skips withheld grants, explicit refusals and unrelated requests", async () => {
  for (const [question, plans] of [
    ["建树预检", false], ["不要预检，只解释术语", true],
    ["Don't preview a solve.", true], ["List available studies.", true],
  ] as const) {
    await runAgent({...q, question, history: [], config: {
      provider:"compatible", model:"local", endpoint:"http://127.0.0.1:11434/v1/chat/completions",
      key:"", grant:{read:"library", plans},
    }}, null, async () => assert.fail("unexpected read"), signal, async (_, init) => {
      assert(!String(init?.body).includes("prefetchedCapabilities"));
      return reply({content:"OK"});
    });
  }
});

test("abort between batched tools prevents subsequent work and model calls", async () => {
  const controller = new AbortController();
  const log: string[] = [];
  await assert.rejects(
    runAgent(
      q,
      null,
      async (name) => {
        log.push(name);
        controller.abort(q.config.key);
        return { ok: true, data: null };
      },
      controller.signal,
      async () => {
        log.push("send");
        return reply({
          tool_calls: [call("a", "study_list"), call("b", "job_list")],
        });
      },
    ),
    /已停止/,
  );
  assert.deepEqual(log, ["send", "study.list"]);
});

test("transport, malformed, excessive and non-text responses fail safely", async () => {
  for (const send of [
    async () => new Response(q.config.key, { status: 401 }),
    async () => {
      throw new DOMException(q.config.key, "TimeoutError");
    },
    async () => new Response(q.config.key),
    async () => new Response(q.config.key.repeat(30000)),
    async () => reply({ content: "a".repeat(96001) }),
    async () => reply({ content: null, reasoning_content: q.config.key }),
    async () => reply({ tool_calls: [call("x", "job_list")] }),
  ]) {
    await assert.rejects(
      runAgent(
        q,
        null,
        async () => {
          throw Error(q.config.key);
        },
        signal,
        send,
      ),
      (err: unknown) =>
        err instanceof Error && !err.message.includes(q.config.key),
    );
  }
});

test("round and tool budgets reserve final synthesis and reject further tools", async () => {
  for (const width of [1, 8]) {
    let executed = 0,
      sent = 0;
    const result = await runAgent(
      q,
      null,
      async () => {
        executed++;
        return { ok: true, data: {} };
      },
      signal,
      async (_, init) => {
        sent++;
        if (sent === 4)
          assert.equal(JSON.parse(String(init?.body)).tool_choice, "none");
        return reply({
          tool_calls: Array.from({ length: width }, (_, i) =>
            call(sent + "-" + i, "job_list"),
          ),
        });
      },
    );
    assert.match(result, /本机阶段性结果/);
    assert.equal(executed, width === 1 ? 3 : 24);
    assert.equal(sent, 4);
  }
});
test("a combo report alone cannot confirm a requested display", async () => {
  const row = { ...node, seat: 0, combo: "7h7c" };
  let round = 0;
  const result = await runAgent(
    { ...q, question: "请调出 EV 构成" },
    null,
    async (name) => ({
      ok: true,
      data:
        name === "view.show"
          ? { status: "shown", panel: "ev", evidence: row }
          : {},
    }),
    signal,
    async () => {
      round++;
      if (round === 1)
        return reply({ tool_calls: [call("a", "combo_contributions", row)] });
      if (round === 3)
        return reply({
          tool_calls: [
            call("b", "view_show", { ...row, combo: "7c7h", panel: "ev" }),
          ],
        });
      return reply({ content: "核对" });
    },
  );
  assert.equal(round, 4);
  assert.equal(result, "核对");
});
