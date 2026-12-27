import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { readProvider } from "../../runtime/research/provider-transport.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import type { AgentConfig } from "../../contracts/research-agent.ts";

const deepseek: AgentConfig = {
  provider: "deepseek",
  model: "deepseek-v4-pro",
  key: "synthetic-stream-credential",
  reasoning: "high",
};
const openai: AgentConfig = {
  provider: "openai",
  model: "gpt-6.3-astra",
  key: "synthetic-stream-credential",
  reasoning: "high",
};
const chunk = (delta: unknown, finish_reason: string | null = null) => ({
  choices: [{ index: 0, delta, finish_reason }],
});
function sse(events: unknown[], bytes = 17) {
  const wire = events
    .map(
      (e) => "data: " + (e === "[DONE]" ? e : JSON.stringify(e)) + "\r\n\r\n",
    )
    .join("");
  const data = new TextEncoder().encode(wire);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < data.length; i += bytes)
          controller.enqueue(data.slice(i, i + bytes));
        controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
  );
}
test("DeepSeek SSE reconstructs UTF-8 text, private reasoning, split tools and actual usage without exposing reasoning", async () => {
  const text: string[] = [];
  const response = sse(
    [
      chunk({ role: "assistant", reasoning_content: "内部秘密" }),
      chunk({ content: "真实" }),
      chunk({
        content: "回答",
        tool_calls: [
          {
            index: 0,
            id: "call_a",
            type: "function",
            function: { name: "study_list", arguments: '{"li' },
          },
        ],
      }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: 'mit":1}' } }] }),
      {
        ...chunk({}, "tool_calls"),
        usage: {
          prompt_tokens: 90,
          completion_tokens: 20,
          completion_tokens_details: { reasoning_tokens: 9 },
        },
      },
      "[DONE]",
    ],
    3,
  );
  const m = await readProvider(response, deepseek, (value) => text.push(value));
  assert.equal(m.content, "真实回答");
  assert.equal(m.reasoning_content, "内部秘密");
  assert.deepEqual(m.tool_calls, [
    {
      id: "call_a",
      type: "function",
      function: { name: "study_list", arguments: '{"limit":1}' },
    },
  ]);
  assert.equal(m.usage?.reasoning, 9);
  assert.equal(text.at(-1), "真实回答");
  assert(!text.join("").includes("内部秘密"));
});
test("Responses SSE uses completed stateless output and forwards only public output_text", async () => {
  const text: string[] = [];
  const item = {
    type: "reasoning",
    id: "r1",
    encrypted_content: "opaque_encrypted",
    summary: [],
  };
  const response = sse(
    [
      { type: "response.created", response: { status: "in_progress" } },
      { type: "response.reasoning_text.delta", delta: "隐藏内容" },
      { type: "response.output_item.done", item },
      { type: "response.output_text.delta", delta: "第一段。" },
      { type: "response.output_text.delta", delta: "第二段。" },
      {
        type: "response.completed",
        response: {
          status: "completed",
          output: [
            { type: "reasoning", id: "r1", summary: [] },
            {
              type: "message",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: "第一段。第二段。" }],
            },
          ],
          usage: {
            input_tokens: 5,
            output_tokens: 8,
            output_tokens_details: { reasoning_tokens: 2 },
          },
        },
      },
    ],
    7,
  );
  const m = await readProvider(response, openai, (value) => text.push(value));
  assert.equal(m.content, "第一段。第二段。");
  assert.equal(m.usage?.completion, 8);
  assert.equal(
    JSON.stringify(m.continuation).includes("opaque_encrypted"),
    true,
  );
  assert.equal(text.at(-1), "第一段。第二段。");
  assert(
    !text.join("").includes("隐藏内容") &&
      !text.join("").includes("opaque_encrypted"),
  );
});
test("truncated or incomplete SSE cannot become a successful final answer or tool", async () => {
  await assert.rejects(() =>
    readProvider(sse([chunk({ content: "尚未结束" })]), deepseek),
  );
  await assert.rejects(() =>
    readProvider(
      sse([chunk({ content: "截断" }, "length"), "[DONE]"]),
      deepseek,
    ),
  );
  await assert.rejects(() =>
    readProvider(
      sse([
        { type: "response.output_text.delta", delta: "部分" },
        {
          type: "response.incomplete",
          response: { status: "incomplete", output: [] },
        },
      ]),
      openai,
    ),
  );
  await assert.rejects(() =>
    readProvider(
      sse([
        chunk(
          {
            tool_calls: [
              {
                index: 0,
                id: "a",
                type: "function",
                function: { name: "study_list", arguments: "{}" },
              },
            ],
          },
          "stop",
        ),
        "[DONE]",
      ]),
      deepseek,
    ),
  );
});
test("real run requests official SSE, previews only bounded public prose and never stores reasoning or retries", async () => {
  const draft: string[] = [];
  const stages:string[]=[];
  let sends = 0;
  const text = "这是一份用于验证公开正文流式渲染的说明。".repeat(12);
  const q = {
    config: deepseek,
    turn: randomUUID(),
    focus: null,
    question: "你好",
    history: [],
  };
  const answer = await runAgent(
    q,
    null,
    async () => assert.fail("unexpected tool"),
    new AbortController().signal,
    async (_, init) => {
      sends++;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.stream, true);
      return sse([
        chunk({ reasoning_content: "隐藏的模型推理" }),
        chunk({ content: text.slice(0, 120) }),
        chunk({ content: text.slice(120) }),
        {
          ...chunk({}, "stop"),
          usage: { prompt_tokens: 10, completion_tokens: 50 },
        },
        "[DONE]",
      ]);
    },
    undefined,
    undefined,
    (activity)=>{if(activity.phase==="model"||activity.phase==="synthesis")stages.push(activity.progress??"legacy");},
    (preview) => draft.push(preview),
  );
  assert.equal(answer, text);
  assert.equal(sends, 1);
  assert.deepEqual(stages,["waiting","receiving","public-text"]);
  assert(draft.length > 0);
  assert(
    draft.every((t) => t.length < text.length && !t.includes("隐藏的模型推理")),
  );
});

test("all cut points of a secret, a mixed-case fence and a UTF-16 pair stay hidden",async()=>{
  const {visibleDraft}=await import("../../runtime/research/agent-draft.ts");
  for(const token of [deepseek.key,String.fromCharCode(96).repeat(3)+"AskSolver-UI"]){
    for(let i=1;i<token.length;i++)assert.equal(visibleDraft("牌面"+token.slice(0,i),deepseek.key),"牌面");
  }
  assert.equal(visibleDraft("İ牌面" +String.fromCharCode(96).repeat(3)+"AskSolver-UI\n{}",deepseek.key),"İ牌面");
  assert.equal(visibleDraft("先"+"🂡".slice(0,1),deepseek.key),"先");
  assert.equal(visibleDraft("先🂡",deepseek.key),"先🂡");
});

test("a single safe opening glyph is visible before the next SSE frame, layout fences stay private", async () => {
  const drafts:string[]=[];
  const fence=String.fromCharCode(96).repeat(3)+"asksolver-ui";
  const q={config:deepseek,turn:randomUUID(),focus:null,question:"你好",history:[]};
  await runAgent(q,null,async()=>assert.fail("unexpected tool"),new AbortController().signal,
    async()=>sse([chunk({content:"先"}),chunk({content:"看牌面。"}),chunk({content:"\n"+fence.slice(0,6)}),
      chunk({content:fence.slice(6)+"\n{}"}),chunk({},"stop"),"[DONE]"]),
    undefined,undefined,undefined,value=>drafts.push(value));
  assert.equal(drafts[0],"先");
  assert.ok(drafts.every(text=>!text.includes(String.fromCharCode(96))&&!text.includes("{}")));
});

test("split provider credential is never sent in a draft, even before stream terminates", async () => {
  const draft: string[] = [];
  const q = {
    config: deepseek,
    turn: randomUUID(),
    focus: null,
    question: "你好",
    history: [],
  };
  const prefix = "可给用户阅读的正文。".repeat(15);
  await assert.rejects(
    runAgent(
      q,
      null,
      async () => assert.fail("unexpected tool"),
      new AbortController().signal,
      async () =>
        sse([
          chunk({ content: prefix + deepseek.key.slice(0, 8) }),
          chunk({ content: deepseek.key.slice(8) }),
          chunk({}, "stop"),
          "[DONE]",
        ]),
      undefined,
      undefined,
      undefined,
      (value) => draft.push(value),
    ),
  );
  assert(draft.length);
  assert(draft.every((value) => !value.includes(deepseek.key.slice(0, 8))));
});
test("duplicate cross-round stream tool identifiers do not get executed twice", async () => {
  const q = {
    config: {...deepseek,grant:{read:"library" as const,plans:false}},
    turn: randomUUID(),
    focus: null,
    question: "你好",
    history: [],
  };
  let requests = 0,
    executed = 0;
  const answer = await runAgent(
    q,
    null,
    async () => ({ ok: true, data: { count: ++executed } }),
    new AbortController().signal,
    async () => {
      requests++;
      return sse([
        chunk({ reasoning_content: "temporary" }),
        chunk({
          tool_calls: [
            {
              index: 0,
              id: "duplicate",
              type: "function",
              function: {
                name: "study_list",
                arguments: JSON.stringify({ limit: requests }),
              },
            },
          ],
        }),
        chunk({}, "tool_calls"),
        "[DONE]",
      ]);
    },
  );
  assert.equal(requests, 2);
  assert.equal(executed, 1);
  assert.match(answer, /本机阶段性结果/);
});
test("stream cancellation does not release a late final reply or spend another provider request", async () => {
  let requests = 0;
  const controller = new AbortController();
  const q = {
    config: deepseek,
    turn: randomUUID(),
    focus: null,
    question: "你好",
    history: [],
  };
  const request = runAgent(
    q,
    null,
    async () => assert.fail("tool must not execute"),
    controller.signal,
    async () => {
      requests++;
      return new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(
              new TextEncoder().encode(
                "data: " +
                  JSON.stringify(chunk({ reasoning_content: "temporary" })) +
                  "\n\n",
              ),
            );
            controller.signal.addEventListener(
              "abort",
              () => stream.error(new DOMException("aborted", "AbortError")),
              { once: true },
            );
            queueMicrotask(() => controller.abort());
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  );
  await assert.rejects(request, /已停止本次提问/);
  assert.equal(requests, 1);
});
