import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { agentConfig, askAgent } from "../../contracts/research-agent.ts";
import { turnBudget } from "../../runtime/research/turn-budget.ts";
import { providerRequest } from "../../runtime/research/provider-transport.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { profiles } from "../../runtime/research/profiles.ts";

const prices = { currency: "CNY" as const, input: 10, cached: 2, output: 40 };
const config = {
  provider: "compatible" as const,
  endpoint: "http://127.0.0.1:9201/chat/completions",
  model: "offline",
  key: "",
};
test("cache billing uses only complete counts, never double-charges reasoning or assigns zero on missing usage", () => {
  const b = turnBudget({ ...config, prices }, "test");
  assert.ok(b.begin(false));
  b.finish({ input: 1000, completion: 500, reasoning: 200, cacheHit: 300 });
  assert.ok(b.begin(false));
  b.finish({ input: 2000, completion: 100, reasoning: 40, cacheMiss: 1300 });
  const r = b.receipt();
  assert.equal(r.cacheHitTokens, 1000);
  assert.equal(r.cacheMissTokens, 2000);
  assert.equal(r.usageReports, 2);
  assert.deepEqual(r.estimatedCost, {
    currency: "CNY",
    low: 0.046,
    high: 0.046,
  });
  assert.ok(b.begin(false));
  b.finish();
  const missing = b.receipt();
  assert.equal(missing.cacheHitTokens, null);
  assert.equal(missing.estimatedCost, null);
  assert.equal(missing.usageReports, 2);
  assert.equal(missing.inputTokens, null);
});
test("unknown or inconsistent cache counts produce a range and old provider defaults stay unchanged", () => {
  for (const partial of [
    {},
    { cacheHit: 1001 },
    { cacheHit: 300, cacheMiss: 800 },
  ]) {
    const b = turnBudget({ ...config, prices }, "test");
    b.begin(false);
    b.finish({ input: 1000, completion: 100, reasoning: null, ...partial });
    const r = b.receipt();
    assert.equal(r.cacheHitTokens, null);
    assert.deepEqual(r.estimatedCost, {
      currency: "CNY",
      low: 0.006,
      high: 0.014,
    });
  }
  const flat = turnBudget(
    { ...config, prices: { currency: "USD", input: 5, output: 10 } },
    "test",
  );
  flat.begin(false);
  flat.finish({ input: 1000, completion: 250, reasoning: null });
  assert.deepEqual(flat.receipt().estimatedCost, {
    currency: "USD",
    low: 0.0075,
    high: 0.0075,
  });
  assert.equal("stream" in providerRequest(config, []), false);
  assert(
    !agentConfig.safeParse({ ...config, prices: { ...prices, input: -1 } })
      .success,
  );
  assert(
    !agentConfig.safeParse({
      ...config,
      provider: "deepseek",
      key: "fixture",
      endpoint: undefined,
      compatibleStream: "events",
    }).success,
  );
});
test("a user-invoked compatible localhost probe makes one isolated request; streamed split tools and charges belong to the original turn", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coach-probe-"));
  const bodies: any[] = [];
  const stream = createServer(async (req, res) => {
    let src = "";
    for await (const chunk of req) src += chunk;
    const raw = JSON.parse(src);
    bodies.push(raw);
    const probe =
      raw.tools?.length === 1 && raw.tools[0].function.name === "coach_probe";
    const done = raw.messages.some((m: any) => m.role === "tool");
    const emit = (data: unknown) =>
      res.write("data: " + JSON.stringify(data) + "\n\n");
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
    if (!done) {
      emit({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "r1",
                  type: "function",
                  function: {
                    name: probe ? "coach_" : "study_",
                    arguments: "{",
                  },
                },
              ],
            },
          },
        ],
      });
      emit({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  function: { name: probe ? "probe" : "list", arguments: "}" },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
      });
    } else {
      emit({ choices: [{ index: 0, delta: { content: "核对完成。" } }] });
      emit({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
    }
    emit({
      choices: [],
      usage: {
        prompt_tokens: 1000,
        completion_tokens: 100,
        prompt_tokens_details: { cached_tokens: 400 },
      },
    });
    res.end("data: [DONE]\n\n");
  });
  stream.listen(0, "127.0.0.1");
  await once(stream, "listening");
  t.after(() => {
    stream.closeAllConnections();
    stream.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const port = (stream.address() as { port: number }).port;
  const enabled = {
    ...config,
    endpoint: "http://127.0.0.1:" + port + "/chat/completions",
    prices,
    compatibleStream: "events-usage",
    grant: { read: "library", plans: false },
  };
  const report = await profiles(dir).control({
    action: "test-tools",
    config: enabled,
  });
  assert.deepEqual(report, {
    connected: true,
    observed: { stream: true, tool: true, usage: true, cache: true },
  });
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].tools.length, 1);
  assert.doesNotMatch(
    JSON.stringify(bodies[0]),
    /study_list|studyId|prices|grant|memory|library/,
  );
  const q = askAgent.parse({
    config: enabled,
    focus: null,
    question: "列出研究库，不查本地理论",
    history: [],
    turn: randomUUID(),
  });
  const b = turnBudget(q.config, q.question);
  const calls: string[] = [];
  const drafts: string[] = [];
  const answer = await runAgent(
    q,
    null,
    async (name) => {
      calls.push(name);
      return { ok: true, data: { entries: [] } };
    },
    new AbortController().signal,
    fetch,
    b,
    undefined,
    undefined,
    (x) => drafts.push(x),
  );
  assert.match(answer, /核对完成/);
  assert.deepEqual(calls, ["study.list"]);
  assert.equal(bodies.length, 3);
  assert.ok(
    bodies.every((m) => m.stream === true && m.stream_options?.include_usage),
  );
  assert.ok(bodies.every((m) => !("prices" in m) && !("grant" in m)));
  assert(!JSON.stringify(drafts).includes("study_list"));
  const usage = b.receipt();
  assert.equal(usage.inputTokens, 2000);
  assert.equal(usage.cacheHitTokens, 800);
  assert.equal(usage.completionTokens, 200);
  assert.equal(usage.estimatedCost?.low, 0.0216);
  const simple = providerRequest(
    { ...q.config, compatibleStream: "events" },
    [],
    undefined,
    false,
    { outputTokens: 128, stream: true, final: false },
  );
  assert.equal(simple.stream, true);
  assert(!("stream_options" in simple));
});
