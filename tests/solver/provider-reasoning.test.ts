import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  agentConfig,
  askAgent,
  type AgentConfig,
} from "../../contracts/research-agent.ts";
import {
  reasoningChoices,
  reasoningBudget,
} from "../../contracts/provider-reasoning.ts";
import {
  providerEndpoint,
  providerRequest,
} from "../../runtime/research/provider-transport.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";

const deepseek: AgentConfig = {
  provider: "deepseek",
  model: "deepseek-v4-pro",
  key: "test-synthetic-only",
};
const openai: AgentConfig = {
  provider: "openai",
  model: "gpt-6.3-astra",
  key: "test-synthetic-only",
};
const messages = [{ role: "user", content: "test" }];
const options = (config: AgentConfig): Record<string, unknown> =>
  providerRequest(agentConfig.parse(config), messages);
const controller = new AbortController();
const question = (config: AgentConfig) =>
  askAgent.parse({
    config: {...config,grant:{read:"library",plans:false}},
    turn: randomUUID(),
    focus: null,
    question: "查找档案",
    history: [{ question: "旧问题", answer: "旧回答", context: "旧证据" }],
  });
const call = {
  type: "function",
  id: "c1",
  function: { name: "study_list", arguments: '{"limit":1}' },
};
const noTools = async (): Promise<never> => assert.fail("unexpected tool");
const chat = (message: unknown, finish_reason = "stop") =>
  Response.json({ choices: [{ message, finish_reason }] });

test("known provider/model reasoning selection preserves legacy costs and fails closed", () => {
  assert.deepEqual(options(deepseek), {
    model: deepseek.model,
    messages,
    max_tokens: 8192,
    thinking: { type: "disabled" },
  });
  assert.deepEqual(
    options({ ...deepseek, reasoning: "none" }),
    options(deepseek),
  );
  for (const reasoning of ["low", "high", "max"] as const) {
    const body = options({ ...deepseek, reasoning });
    assert.equal(body.reasoning_effort, reasoning);
    assert.deepEqual(body.thinking, { type: "enabled" });
    assert.equal(
      body.max_tokens,
      reasoningBudget({ ...deepseek, reasoning }).outputTokens,
    );
  }
  assert(!agentConfig.safeParse({ ...deepseek, reasoning: "xhigh" }).success);
  assert(
    !agentConfig.safeParse({ ...deepseek, model: "other", reasoning: "high" })
      .success,
  );
  assert.equal(
    providerEndpoint(openai),
    "https://api.openai.com/v1/chat/completions",
  );
  for (const reasoning of ["low", "medium", "high", "xhigh", "max"] as const) {
    const cfg = { ...openai, reasoning };
    assert.equal(providerEndpoint(cfg), "https://api.openai.com/v1/responses");
    assert.deepEqual(options(cfg).reasoning, { effort: reasoning });
    assert.equal(options(cfg).store, false);
    assert.deepEqual(options(cfg).include, ["reasoning.encrypted_content"]);
  }
  assert(!agentConfig.safeParse({ ...openai, reasoning: "none" }).success);
  assert(
    !agentConfig.safeParse({ ...openai, model: "gpt-4o", reasoning: "high" })
      .success,
  );
  assert(
    !agentConfig.safeParse({
      ...openai,
      model: "gpt-6.3-astra-preview-not-verified",
      reasoning: "high",
    }).success,
  );
  assert.deepEqual(reasoningChoices({ ...openai, model: "gpt-4o" }), []);
  assert.equal(
    options({ ...openai, model: "gpt-4o" }).max_completion_tokens,
    8192,
  );
  const compatible: AgentConfig = {
    provider: "compatible",
    model: "gpt-6.3-astra",
    endpoint: "http://127.0.0.1:18080/chat/completions",
    key: "",
  };
  assert.equal(options(compatible).reasoning_effort, undefined);
  assert.equal(
    providerEndpoint({ ...compatible, reasoning: "high" }),
    compatible.endpoint,
  );
  assert.equal(
    options({ ...compatible, reasoning: "high" }).reasoning_effort,
    "high",
  );
  assert(!agentConfig.safeParse({ ...compatible, reasoning: "max" }).success);
});

test("DeepSeek thinking tool continuations are complete within one user turn; visible old history is not protocol-generated assistant items", async () => {
  let rounds = 0;
  const q = question({ ...deepseek, reasoning: "high" });
  const answer = await runAgent(
    q,
    null,
    async () => ({ ok: true, data: { entries: [] } }),
    controller.signal,
    async (_, init) => {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.thinking, { type: "enabled" });
      assert.equal(body.reasoning_effort, "high");
      assert(
        !body.messages.some(
          (m: any) => m.role === "assistant" && m.content === "旧回答",
        ),
      );
      assert(
        body.messages.some(
          (m: any) => m.role === "user" && m.content?.includes("旧回答"),
        ),
      );
      if (!rounds++)
        return chat(
          {
            content: null,
            reasoning_content: "synthetic-one-turn",
            tool_calls: [call],
          },
          "tool_calls",
        );
      assert.equal(
        body.messages.at(-2).reasoning_content,
        "synthetic-one-turn",
      );
      assert.equal(body.messages.at(-1).tool_call_id, "c1");
      return chat({
        content: "可见回答",
        reasoning_content: "synthetic-never-save",
      });
    },
  );
  assert.equal(rounds, 2);
  assert.equal(answer, "可见回答");
  const later = await runAgent(
    {
      ...q,
      history: [
        ...q.history,
        { question: "上一轮", answer, context: "本机证据" },
      ],
    },
    null,
    noTools,
    controller.signal,
    async (_, init) => {
      assert(!String(init?.body).includes("synthetic-one-turn"));
      assert(!String(init?.body).includes("synthetic-never-save"));
      return chat({ content: "新回答", reasoning_content: "new" });
    },
  );
  assert.equal(later, "新回答");
});

const reasoningItem = {
  type: "reasoning",
  id: "rs_example",
  encrypted_content: "opaque-synthetic-reasoning",
  summary: [],
};
const fnItem = {
  type: "function_call",
  id: "fc_example",
  call_id: "c1",
  name: "study_list",
  arguments: '{"limit":1}',
  status: "completed",
};
const finalItem = {
  type: "message",
  id: "msg_example",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text: "实际工具完成", annotations: [] }],
};
function responseItems(output: unknown[], status = "completed") {
  return Response.json({ status, output });
}

test("OpenAI Responses high uses stateless encrypted reasoning and typed function output, no raw reasoning in future questions", async () => {
  const q = question({ ...openai, reasoning: "high" });
  const calls: unknown[] = [];
  let rounds = 0;
  const answer = await runAgent(
    q,
    null,
    async (name, input) => {
      calls.push([name, input]);
      return { ok: true, data: { entries: [] } };
    },
    controller.signal,
    async (url, init) => {
      assert.equal(String(url), "https://api.openai.com/v1/responses");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.store, false);
      assert.deepEqual(body.include, ["reasoning.encrypted_content"]);
      assert.equal(body.max_output_tokens, 16384);
      assert.deepEqual(body.reasoning, { effort: "high" });
      assert(!("messages" in body));
      assert.equal(body.input[0].role, "developer");
      assert(
        body.tools.some(
          (x: any) =>
            x.type === "function" &&
            x.name === "study_list" &&
            x.strict === false &&
            !x.function,
        ),
      );
      if (!rounds++) return responseItems([reasoningItem, fnItem]);
      assert.deepEqual(body.input.slice(-3, -1), [reasoningItem, fnItem]);
      assert.equal(body.input.at(-1).type, "function_call_output");
      assert.equal(body.input.at(-1).call_id, "c1");
      assert(body.input.at(-1).output.includes("entries"));
      return responseItems([reasoningItem, finalItem]);
    },
  );
  assert.equal(rounds, 2);
  assert.equal(answer, "实际工具完成");
  assert.deepEqual(calls, [["study.list", { limit: 1 }]]);
  await runAgent(
    {
      ...q,
      history: [...q.history, { question: "上一轮", answer, context: "证据" }],
    },
    null,
    noTools,
    controller.signal,
    async (_, init) => {
      assert(!String(init?.body).includes(reasoningItem.encrypted_content));
      return responseItems([finalItem]);
    },
  );
});

test("missing reasoning continuation, HTTP 400 and incomplete response fail without paying for retries or running tools", async () => {
  const cases = [
    {
      config: { ...deepseek, reasoning: "high" as const },
      response: () => chat({ tool_calls: [call] }, "tool_calls"),
    },
    {
      config: { ...openai, reasoning: "high" as const },
      response: () => responseItems([fnItem], "incomplete"),
    },
    {
      config: { ...openai, reasoning: "high" as const },
      response: () => new Response("unsupported", { status: 400 }),
    },
    {
      config: { ...openai, reasoning: "high" as const },
      response: () =>
        responseItems([
          { ...reasoningItem, encrypted_content: undefined },
          fnItem,
        ]),
    },
  ];
  for (const { config, response } of cases) {
    let count = 0;
    await assert.rejects(
      runAgent(question(config), null, noTools, controller.signal, async () => {
        count++;
        return response();
      }),
    );
    assert.equal(count, 1);
  }
  await assert.rejects(
    runAgent(question(openai), null, noTools, controller.signal, async () =>
      assert.fail("known unsupported chat+tools must fail before network"),
    ),
    /Responses/,
  );
});

// The post-solve interpretation uses the same selected provider policy but never exposes write tools.
test("post-solve interpretation and connection budgets keep selected protocol", async () => {
  const config: AgentConfig = { ...openai, reasoning: "medium" };
  const result = await runAgent(
    { ...question(config), resultJobId: randomUUID() },
    null,
    noTools,
    controller.signal,
    async (url, init) => {
      assert.equal(String(url), "https://api.openai.com/v1/responses");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.tools, undefined);
      assert.deepEqual(body.reasoning, { effort: "medium" });
      return responseItems([finalItem]);
    },
  );
  assert.equal(result, "实际工具完成");
  const probe: Record<string, unknown> = providerRequest(
    config,
    messages,
    undefined,
    true,
  );
  assert.equal(probe.max_output_tokens, 1024);
  assert.equal(probe.store, false);
});

test("model picker uses verified provider routes and keeps custom IDs available", async () => {
  const {chooseModel, modelPresets} = await import("../../src/modules/analysis/model-presets.ts");
  for (const [model] of modelPresets.openai) {
    const next=chooseModel(openai,model,true,false);
    assert.equal(next.reasoning,"default");
    assert.equal(providerEndpoint(next),"https://api.openai.com/v1/responses");
    assert.ok(agentConfig.safeParse(next).success);
  }
  for (const model of ["gpt-6.1-terra","gpt-6-luna"]) {
    const saved = { ...openai, key:"", profileId:randomUUID(), reasoning:"low" as const };
    const next=chooseModel(saved,model,true,true);
    assert.equal(next.profileId,saved.profileId);
    assert.equal(next.reasoning,"low");
    assert.equal(next.key,"");
    assert.ok(agentConfig.safeParse(next).success);
  }
  const manual=chooseModel({...openai,reasoning:"max",maxOutputTokens:24576},"local-unknown",false,true);
  assert.equal(manual.model,"local-unknown");
  assert.equal(manual.reasoning,undefined);
  assert.equal(manual.maxOutputTokens,undefined);
  assert.equal(chooseModel({...deepseek,model:""},"deepseek-v4-flash",true,false).reasoning,"high");
});
