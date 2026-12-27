import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import {
  agentDevTrace,
  agentTraceFolder,
  traceSanitizer,
  inspectAgentDevTraces,
  maintainAgentDevTraces,
} from "../../runtime/research/dev-trace.ts";
import { startRuntime } from "../../runtime/server.ts";
import type { AgentConfig } from "../../contracts/research-agent.ts";

const credential = "synthetic-real-provider-credential";
const hidden =
  "PRIVATE hidden reasoning marker with no place in persisted logs";
const otherSecret = "sk-test_SENSITIVE_FAKE_123";
const nestedSecret = "nested-password-fixture-42";
const q = (turn = randomUUID()) => ({
  turn,
  config: {
    provider: "deepseek",
    model: "deepseek-v4-pro",
    grant: { read: "library", plans: false }, // scripted list tool
    key: credential,
    reasoning: "high",
  } as AgentConfig,
  question: "Hello",
  focus: null,
  history: [
    {
      question: "PRIVATE user history fixture",
      answer: "PRIVATE previous answer fixture",
      context: "PRIVATE previous context fixture",
    },
  ],
});
function call(id: string, name: string, args: string) {
  return { type: "function", id, function: { name, arguments: args } };
}
const response = (message: unknown, finish_reason = "stop", n = 1) =>
  Response.json({
    choices: [{ message, finish_reason }],
    usage: {
      prompt_tokens: n * 100,
      completion_tokens: n * 10,
      prompt_cache_hit_tokens: 20,
    },
  });
const files = (dir: string) => readdirSync(join(dir, agentTraceFolder)).sort();
const read = (dir: string, file: string) =>
  readFileSync(join(dir, agentTraceFolder, file), "utf8");
type Row = Record<string, any>;
const rows = (dir: string, file: string) =>
  read(dir, file)
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Row);
function assertNoSecrets(raw: string, ...values: string[]) {
  for (const value of values)
    assert(!raw.includes(value), "trace contained sensitive fixture text");
}

test("opt-in trace binds exact provider rounds and actual tool payload delivery while withholding private content", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asks-agent-trace-"));
  try {
    const first = q();
    let request = 0;
    let delivered: Record<string, string> = {};
    const args = '{ "limit" : 1 }';
    const secretArgs = JSON.stringify({
      unknown: {
        api_key: otherSecret,
        anything: "Bearer OTHER_FAKE_CREDENTIAL_567",
        reasoning_content: hidden,
      },
    });
    const execute = async (name: string) => {
      if (name === "study.list")
        return {
          ok: true as const,
          data: { entries: [{ studyId: "a".repeat(64) }] },
        };
      return {
        ok: true as const,
        data: {
          ordinary: "kept value",
          metadata: {
            a: credential,
            password: nestedSecret,
            inner: JSON.stringify({ api_key: otherSecret, good: 23 }),
          },
          reasoning_content: hidden,
        },
      };
    };
    const fake: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert(
        !body.messages.some(
          (x: Row) => x.role === "user" && x.content === credential,
        ),
      );
      request++;
      if (request === 1)
        return response(
          {
            content: "Provisional response. " + hidden,
            reasoning_content: hidden,
            tool_calls: [
              call("a", "study_list", args),
              call("b", "capabilities_get", "{}"),
              call("c", "unknown_tool", secretArgs),
            ],
          },
          "tool_calls",
        );
      delivered = Object.fromEntries(
        body.messages
          .filter((x: Row) => x.role === "tool")
          .map((x: Row) => [x.tool_call_id, x.content]),
      );
      return response(
        { content: "Visible final conclusion.", reasoning_content: hidden },
        "stop",
        2,
      );
    };
    const answer = await runAgent(
      first,
      null,
      execute,
      new AbortController().signal,
      fake,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      agentDevTrace(dir, true),
    );
    assert.equal(answer, "Visible final conclusion.");
    assert.equal(request, 2);
    const stored = files(dir);
    assert.equal(stored.length, 1);
    const raw = read(dir, stored[0]),
      log = rows(dir, stored[0]);
    assertNoSecrets(
      raw,
      credential,
      hidden,
      otherSecret,
      nestedSecret,
      "OTHER_FAKE_CREDENTIAL_567",
      "PRIVATE user history fixture",
      "PRIVATE previous answer fixture",
      "PRIVATE previous context fixture",
    );
    assert(log.every((row) => row.turnId === first.turn));
    assert.deepEqual(
      log.filter((x) => x.event === "provider-request").map((x) => x.round),
      [1, 2],
    );
    assert.deepEqual(
      log
        .filter((x) => x.event === "provider-response")
        .map((x) => [x.round, x.stop, x.usage.input]),
      [
        [1, "tool_calls", 100],
        [2, "stop", 200],
      ],
    );
    for(const row of log.filter((x)=>x.event==="provider-request")){
      const {totalBytes,...bins}=row.wireBytes;
      assert.equal(totalBytes,row.bodyBytes);
      assert.equal(Object.values(bins).reduce<number>((a,b)=>a+Number(b),0),totalBytes);
      assert(Object.values(bins).every(n=>typeof n==="number"));
      assert(bins.toolSchemas>0);
      if(row.round===2)assert(bins.toolReplies>0);
    }
    const calls = log.filter((x) => x.event === "tool-call");
    assert.equal(calls[0].arguments.text, args);
    assert.equal(calls[0].arguments.representation, "original");
    assert(calls[2].arguments.redacted);
    assert.equal(calls[2].name, "unknown_tool");
    const replies = log.filter((x) => x.event === "tool-reply-prepared");
    assert.equal(replies.length, 3);
    assert.equal(replies[0].payload.text, delivered.a);
    assert.equal(replies[0].payload.representation, "original");
    assert.equal(replies[1].payload.redacted, true);
    assert(
      delivered.b.includes(credential),
      "fixture injected a nested credential in the actual delivered tool reply",
    );
    assert(replies[1].payload.text.includes("kept value"));
    assert.equal(replies[2].ok, false);
    assert.deepEqual(
      log.find((x) => x.event === "provider-request" && x.round === 2)
        ?.includedToolReplies,
      [
        { callId: "a", round: 1, index: 0 },
        { callId: "b", round: 1, index: 1 },
        { callId: "c", round: 1, index: 2 },
      ],
    );
    assert.equal(
      log.find((x) => x.event === "provider-response" && x.round === 1)
        ?.publicText.redacted,
      true,
    );
    assert.equal(
      log.find((x) => x.event === "provider-response" && x.round === 2)
        ?.publicText.text,
      "Visible final conclusion.",
    );
    assert.deepEqual(
      [log.at(-1)?.event, log.at(-1)?.status, log.at(-1)?.providerRequests],
      ["turn-end", "complete", 2],
    );
    const second = q();
    await runAgent(
      second,
      null,
      execute,
      new AbortController().signal,
      async () =>
        response({
          content: "Second conversation output.",
          reasoning_content: hidden,
        }),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      agentDevTrace(dir, true),
    );
    const both = files(dir);
    assert.equal(both.length, 2);
    const secondLog = rows(dir, both.find((f) => f.includes(second.turn))!);
    assert(secondLog.every((r) => r.turnId === second.turn));
    assert.equal(
      secondLog.find((r) => r.event === "provider-request")?.round,
      1,
    );
    assert(
      !read(dir, both.find((f) => f.includes(second.turn))!).includes(
        "Visible final conclusion.",
      ),
    );
    assert.equal(
      secondLog.find((r) => r.event === "provider-request")?.includedToolReplies
        .length,
      0,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("default off is zero files; cancellation and provider failures report honest partial or absent payload", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asks-agent-trace-off-"));
  try {
    const noop = async () => ({ ok: true as const, data: {} });
    await runAgent(
      q(),
      null,
      noop,
      new AbortController().signal,
      async () => response({ content: "Visible answer." }),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      agentDevTrace(dir, false),
    );
    assert.equal(existsSync(join(dir, agentTraceFolder)), false);
    const controller = new AbortController(),
      cancelled = q();
    await assert.rejects(
      runAgent(
        cancelled,
        null,
        async () => {
          controller.abort();
          return {
            ok: true as const,
            data: { result: "prepared, never delivered" },
          };
        },
        controller.signal,
        async () =>
          response(
            {
              reasoning_content: hidden,
              tool_calls: [call("cancel-call", "study_list", "{}")],
            },
            "tool_calls",
          ),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        agentDevTrace(dir, true),
      ),
    );
    const cancelLog = rows(
      dir,
      files(dir).find((f) => f.includes(cancelled.turn))!,
    );
    assert.equal(
      cancelLog.filter((r) => r.event === "provider-request").length,
      1,
    );
    assert.equal(
      cancelLog
        .find((r) => r.event === "tool-reply-prepared")
        ?.payload.text.includes("prepared, never delivered"),
      true,
    );
    assert.equal(cancelLog.at(-1)?.status, "cancelled");
    const errored = q();
    await assert.rejects(
      runAgent(
        errored,
        null,
        noop,
        new AbortController().signal,
        async () => {
          throw Error("Authorization: Bearer " + credential);
        },
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        agentDevTrace(dir, true),
      ),
    );
    const file = files(dir).find((f) => f.includes(errored.turn))!;
    const fail = rows(dir, file);
    assertNoSecrets(read(dir, file), credential, "Authorization");
    assert.equal(
      fail.find((r) => r.event === "provider-response")?.status,
      "error",
    );
    assert.equal(
      fail.find((r) => r.event === "provider-response")?.publicText,
      null,
    );
    assert.equal(fail.at(-1)?.status, "error");
    const refused = q();
    await assert.rejects(
      runAgent(
        refused,
        null,
        noop,
        new AbortController().signal,
        async () => new Response("secret body " + credential, { status: 429 }),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        agentDevTrace(dir, true),
      ),
    );
    const refusedFile = files(dir).find((f) => f.includes(refused.turn))!;
    assertNoSecrets(read(dir, refusedFile), credential, "secret body");
    assert.equal(
      rows(dir, refusedFile).find((r) => r.event === "provider-response")
        ?.httpStatus,
      429,
    );
    const partial = q();
    const stream = new Response(
      new ReadableStream({
        start(c) {
          const emit = (value: unknown) =>
            c.enqueue(
              new TextEncoder().encode(
                "data: " + JSON.stringify(value) + "\n\n",
              ),
            );
          emit({
            choices: [
              {
                index: 0,
                delta: { reasoning_content: hidden },
                finish_reason: null,
              },
            ],
          });
          emit({
            choices: [
              {
                index: 0,
                delta: { content: "Partial public text." },
                finish_reason: null,
              },
            ],
          });
          c.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
    await assert.rejects(
      runAgent(
        partial,
        null,
        noop,
        new AbortController().signal,
        async () => stream,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        agentDevTrace(dir, true),
      ),
    );
    const partialFile = files(dir).find((f) => f.includes(partial.turn))!;
    assertNoSecrets(read(dir, partialFile), hidden);
    const partialRow = rows(dir, partialFile).find(
      (r) => r.event === "provider-response",
    );
    assert.equal(partialRow?.partial, true);
    assert.equal(partialRow?.publicText.text, "Partial public text.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("redaction covers escaped JSON, nested strings and plain credential values; limits retain only explicit prefixes", () => {
  const s = traceSanitizer(
    credential,
    ["INTERNAL_SYSTEM_TEST fixture line which must never be in the log"],
    24,
  );
  const exact = s.payload('{ "x" : 10 }', true);
  assert.equal(exact.text, '{ "x" : 10 }');
  assert.equal(exact.redacted, false);
  const escaped = '{"api\\u005fkey":"' + otherSecret + '"}';
  assertNoSecrets(s.payload(escaped, true).text, otherSecret);
  const deep = JSON.stringify({
    value: JSON.stringify({ credential, nested: { password: nestedSecret } }),
  });
  assertNoSecrets(s.payload(deep, true).text, credential, nestedSecret);
  assert(
    s.payload(
      "SYSTEM copied: INTERNAL_SYSTEM_TEST fixture line which must never be in the log",
    ).redacted,
  );
  assert(s.payload("ordinary " + credential).redacted);
  assert(s.payload("Bearer " + otherSecret).redacted);
  const structural = s.payload(
    JSON.stringify({
      messages: [
        { role: "system", content: "UNRECOGNIZED INTERNAL PROMPT" },
        { type: "reasoning", text: "HIDDEN THOUGHT FIXTURE" },
      ],
      ordinary: "ok",
    }),
    true,
  );
  assertNoSecrets(
    structural.text,
    "UNRECOGNIZED INTERNAL PROMPT",
    "HIDDEN THOUGHT FIXTURE",
  );
  const large = s.payload("中".repeat(100));
  assert(large.truncated);
  assert.equal(large.representation, "prefix");
  assert.equal(large.retainedBytes, 24);
  assert(!large.text.includes("�"));
});
test("bounded per-turn bytes/events, rotation, retention and write failure are isolated from answers", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asks-agent-trace-limit-"));
  try {
    const make = agentDevTrace(dir, true, {
      files: 2,
      bytes: 4096,
      events: 3,
      payloadBytes: 64,
      ageMs: 1000,
    });
    const context = {
      model: "fixture",
      provider: "deepseek",
      secret: credential,
      internalPrompt: "private system prompt",
    };
    const older = make(randomUUID(), context)!;
    older.close({ event: "turn-end" });
    const old = join(dir, agentTraceFolder, files(dir)[0]);
    utimesSync(old, new Date(0), new Date(0));
    const active = make(randomUUID(), context)!;
    assert(!existsSync(old));
    for (let i = 0; i < 40; i++)
      active.append({
        event: "tool-reply-prepared",
        round: 1,
        payload: active.sanitize.payload("x".repeat(3000)),
      });
    active.close({ event: "turn-end", status: "complete" });
    const latest = make(randomUUID(), context)!;
    latest.close({ event: "turn-end" });
    const third = make(randomUUID(), context)!;
    third.close({ event: "turn-end" });
    assert.equal(files(dir).length, 2);
    for (const f of files(dir))
      assert(statSync(join(dir, agentTraceFolder, f)).size <= 4096);
    const protectedFile = join(dir, agentTraceFolder, "unrelated.txt");
    writeFileSync(protectedFile, "preserve");
    assert.equal(inspectAgentDevTraces(dir, true).removed, 2);
    assert(existsSync(protectedFile));
    const expired = make(randomUUID(), context)!;
    expired.close({ event: "turn-end" });
    const expiredPath = join(
      dir,
      agentTraceFolder,
      files(dir).find((f) => f.endsWith(".jsonl"))!,
    );
    utimesSync(expiredPath, new Date(0), new Date(0));
    maintainAgentDevTraces(dir);
    assert(!existsSync(expiredPath));
    assert(existsSync(protectedFile));
    // An unwritable/invalid target is telemetry failure, not a model failure.
    const obstructed = join(dir, "blocked");
    mkdirSync(obstructed);
    writeFileSync(join(obstructed, agentTraceFolder), "not a directory");
    const answer = await runAgent(
      q(),
      null,
      async () => ({ ok: true, data: {} }),
      new AbortController().signal,
      async () => response({ content: "Answer survives failure." }),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      agentDevTrace(obstructed, true),
    );
    assert.equal(answer, "Answer survives failure.");
    const budgetDir = join(dir, "content-budget");
    const bounded = agentDevTrace(budgetDir, true, {
      files: 1,
      bytes: 8192,
      events: 32,
      payloadBytes: 2048,
    })(randomUUID(), context)!;
    for (let i = 0; i < 8; i++)
      bounded.append({
        event: "tool-reply-prepared",
        round: 1,
        payload: bounded.sanitize.payload("q".repeat(1500)),
      });
    bounded.append({
      event: "provider-response",
      round: 2,
      status: "ok",
      publicText: bounded.sanitize.payload("Visible answer"),
    });
    bounded.close({ event: "turn-end", status: "complete" });
    const boundedRows = rows(budgetDir, files(budgetDir)[0]);
    assert(boundedRows.some((r) => r.event === "payload-limit"));
    assert(
      boundedRows.some(
        (r) =>
          r.event === "tool-reply-prepared" &&
          r.payload.representation === "omitted",
      ),
    );
    assert(
      boundedRows.some((r) => r.event === "provider-response" && r.round === 2),
    );
    assert.equal(boundedRows.at(-1)?.event, "turn-end");
    const sinkDir = join(dir, "sink-allowlist");
    const sink = agentDevTrace(sinkDir, true)(randomUUID(), context)!;
    sink.append({
      event: "tool-call",
      round: 1,
      callId: "safe-call",
      name: "fixture",
      arguments: { text: credential },
      rawRequest: credential,
      reasoning_content: hidden,
    });
    sink.append({ event: "raw-provider-dump", raw: credential });
    sink.close({ event: "turn-end", status: "complete", systemPrompt: hidden });
    const raw = read(sinkDir, files(sinkDir)[0]);
    assertNoSecrets(
      raw,
      credential,
      hidden,
      "rawRequest",
      "reasoning_content",
      "raw-provider-dump",
      "systemPrompt",
    );
    assert(raw.includes("unsafe-unbound-payload"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real authenticated embedded-Agent endpoint writes traces only with the explicit runtime environment flag", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asks-agent-trace-runtime-"));
  const previous = process.env.ASKSOLVER_AGENT_DEV_TRACE;
  let providerRequests = 0;
  const provider = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk.toString();
    const body = JSON.parse(text);
    const hasReply = body.messages.some((m: Row) => m.role === "tool");
    providerRequests++;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify(
        hasReply
          ? {
              choices: [
                {
                  finish_reason: "stop",
                  message: { content: "Controlled final answer." },
                },
              ],
            }
          : {
              choices: [
                {
                  finish_reason: "tool_calls",
                  message: {
                    content: null,
                    tool_calls: [
                      call("real-capability", "capabilities_get", "{}"),
                    ],
                  },
                },
              ],
            },
      ),
    );
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  const endpoint =
    "http://127.0.0.1:" +
    (provider.address() as { port: number }).port +
    "/chat/completions";
  try {
    for (const enabled of [false, true]) {
      if (enabled) process.env.ASKSOLVER_AGENT_DEV_TRACE = "1";
      else delete process.env.ASKSOLVER_AGENT_DEV_TRACE;
      const workspace = join(dir, enabled ? "enabled" : "disabled");
      const runtime = startRuntime({
        directory: workspace,
        workspaceId: "agent-trace-fixture",
        port: 0,
      });
      try {
        if (!runtime.server.listening) await once(runtime.server, "listening");
        const base =
          "http://127.0.0.1:" +
          (runtime.server.address() as { port: number }).port;
        const session = await (
          await fetch(base + "/api/analysis/session")
        ).json();
        assert.equal(session.agentDevTrace === true, enabled);
        const turn = randomUUID();
        const result = await fetch(base + "/api/research/agent", {
          method: "POST",
          headers: {
            Origin: base,
            "X-Riverline-Session": session.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            turn,
            config: {
              provider: "compatible",
              model: "fixture",
              key: credential,
              endpoint,
            },
            focus: null,
            question: "Hello",
            history: [],
          }),
        });
        assert.equal(result.status, 200);
        const events = (await result.text())
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        assert.equal(
          events.at(-1)?.type,
          "done",
          JSON.stringify(events.at(-1)),
        );
        assert.equal(events.at(-1)?.result.answer, "Controlled final answer.");
        if (!enabled) assert(!existsSync(join(workspace, agentTraceFolder)));
        else {
          const file = files(workspace).find((f) => f.includes(turn))!;
          const log = rows(workspace, file);
          assertNoSecrets(read(workspace, file), credential, endpoint);
          assert.equal(
            log.filter((r) => r.event === "provider-request").length,
            2,
          );
          assert.equal(
            log.find((r) => r.event === "tool-reply-prepared")?.name,
            "capabilities_get",
          );
          assert.equal(log.at(-1)?.status, "complete");
          assert(
            !JSON.stringify(events.at(-1)).includes("tool-reply-prepared"),
            "debug trace is not ordinary evidence",
          );
        }
      } finally {
        await runtime.close();
      }
    }
    assert.equal(providerRequests, 4);
  } finally {
    if (previous === undefined) delete process.env.ASKSOLVER_AGENT_DEV_TRACE;
    else process.env.ASKSOLVER_AGENT_DEV_TRACE = previous;
    await new Promise<void>((done) => provider.close(() => done()));
    rmSync(dir, { recursive: true, force: true });
  }
});
