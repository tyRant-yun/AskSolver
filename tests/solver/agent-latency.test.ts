import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { turnLatency } from "../../runtime/research/turn-latency.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { researchLatency } from "../../contracts/research-latency.ts";

const credential = "synthetic-private-key";
const thought = "private thought that must not be in telemetry";
const config = {
  provider: "deepseek" as const,
  grant: { read: "library" as const, plans: false },
  model: "deepseek-v4-pro",
  key: credential,
  reasoning: "high" as const,
};
const chunk = (delta: unknown, finish_reason: string | null = null) => ({
  choices: [{ index: 0, delta, finish_reason }],
});
function sse(events: [number, unknown][]) {
  let index = 0;
  return new Response(
    new ReadableStream({
      async pull(controller) {
        const event = events[index++];
        if (!event) {
          controller.close();
          return;
        }
        await delay(event[0]);
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${event[1] === "[DONE]" ? "[DONE]" : JSON.stringify(event[1])}\n\n`,
          ),
        );
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
test("latency separates two provider calls from actual tool work and first public draft without logging content", async () => {
  const timing = turnLatency();
  let n = 0;
  const final =
    "A public answer with enough text to emit the bounded safe draft before finishing.";
  const q = {
    config,
    turn: randomUUID(),
    focus: null,
    question: "你好",
    history: [],
  };
  const answer = await runAgent(
    q,
    null,
    async () => {
      await delay(35);
      return { ok: true, data: { count: 1 } };
    },
    new AbortController().signal,
    async () => {
      await delay(25);
      n++;
      if (n === 1)
        return sse([
          [25, chunk({ reasoning_content: thought })],
          [
            25,
            chunk({
              tool_calls: [
                {
                  index: 0,
                  id: "fixture-read",
                  type: "function",
                  function: { name: "study_list", arguments: '{"limit":1}' },
                },
              ],
            }),
          ],
          [
            15,
            {
              ...chunk({}, "tool_calls"),
              usage: {
                prompt_tokens: 100,
                completion_tokens: 8,
                completion_tokens_details: { reasoning_tokens: 7 },
                prompt_cache_hit_tokens: 40,
                prompt_cache_miss_tokens: 60,
              },
            },
          ],
          [10, "[DONE]"],
        ]);
      return sse([
        [25, chunk({ reasoning_content: thought })],
        [45, chunk({ content: final })],
        [
          50,
          {
            ...chunk({}, "stop"),
            usage: {
              prompt_tokens: 120,
              completion_tokens: 10,
              completion_tokens_details: { reasoning_tokens: 2 },
              prompt_tokens_details: { cached_tokens: 80 },
            },
          },
        ],
        [10, "[DONE]"],
      ]);
    },
    undefined,
    undefined,
    undefined,
    () => {},
    timing,
  );
  assert.equal(answer, final);
  const p = researchLatency.parse(timing.snapshot());
  assert.equal(p.requests.length, 2);
  const [a, b] = p.requests;
  assert.equal(a.id, 1);
  assert.equal(b.id, 2);
  assert(a.headersMs! - a.startMs >= 20);
  assert(a.firstFrameMs! >= a.headersMs!);
  assert.equal(a.firstPublicTextMs, undefined);
  assert.equal(a.firstDraftMs, undefined);
  assert.equal(a.usage.cacheHit, 40);
  assert.equal(a.usage.cacheMiss, 60);
  assert.equal(b.usage.cacheHit, 80);
  assert.equal(b.usage.cacheMiss, null);
  assert.equal(b.usage.reasoning, 2);
  assert(b.firstPublicTextMs! - b.firstFrameMs! >= 30);
  assert(b.firstDraftMs! >= b.firstPublicTextMs!);
  assert(b.endMs - b.firstDraftMs! >= 35);
  const tool = p.phases.find((x) => x.phase === "tool");
  assert(tool);
  assert.equal(tool.requestId, a.id);
  assert(tool.endMs - tool.startMs >= 25);
  assert(a.endMs <= tool.startMs && tool.endMs <= b.startMs);
  assert(
    p.elapsedMs >=
      a.endMs - a.startMs + (b.endMs - b.startMs) + (tool.endMs - tool.startMs),
  );
  const body = JSON.stringify(p);
  for (const privateText of [
    credential,
    thought,
    final,
    "fixture-read",
    q.question,
  ])
    assert(!body.includes(privateText));
});

test("display ACK delay is separately recorded inside local read without being counted as provider time", async () => {
  const studyId = "a".repeat(64),
    turn = randomUUID();
  const target = {
    studyId,
    path: [],
    panel: "strategy" as const,
    seat: 0 as const,
  };
  const agent = embeddedAgent(
    async (name, _, __, local) => {
      if (name === "view.current")
        return {
          ok: true,
          data: {
            focus: target,
            revision: local?.revision,
            node: {
              studyId,
              path: [],
              evidence: { studyId, path: [], seat: 0 },
              board: ["2c", "3d", "4h"],
              actions: ["check"],
            },
            facts: {},
          },
        };
      assert.equal(name, "view.show");
      const shown = await local!.show(
        {
          study: "study-" + studyId,
          initialPath: "",
          panel: "strategy",
          seat: 0,
        },
        [],
      );
      return {
        ok: true,
        data: {
          ...shown,
          evidence: { studyId, path: [], seat: 0 },
          board: ["2c", "3d", "4h"],
          actions: ["check"],
        },
      };
    },
    () => true,
    async (_, __, execute) => {
      const r = await execute("view.show", target);
      assert(r.ok);
      return "verified";
    },
  );
  const lines: any[] = [];
  const response = () =>
    Object.assign(new EventEmitter(), {
      writeHead() {},
      write(s: string) {
        lines.push(JSON.parse(s));
      },
      end() {},
      destroyed: false,
      writableEnded: false,
    }) as unknown as ServerResponse;
  const res = response();
  const original = res.write.bind(res);
  res.write = ((s: string) => {
    const e = JSON.parse(s);
    original(s);
    if (e.type === "display")
      void delay(45).then(() =>
        agent.serve(
          { action: "ack", turn, id: e.command.id, focus: target },
          response(),
        ),
      );
    return true;
  }) as typeof res.write;
  try {
    await agent.serve(
      {
        turn,
        question: "你好",
        focus: null,
        history: [],
        config: { provider: "openai", model: "fixture", key: credential, grant: { read: "library", plans: false } },
      },
      res,
    );
    const done = lines.find((e) => e.type === "done");
    assert(done, JSON.stringify(lines));
    const p = researchLatency.parse(done.result.trace.latency);
    const ack = p.phases.find((x) => x.phase === "displayAck");
    const local = p.phases.find(
      (x) => x.phase === "local" && x.operation === "view.show",
    );
    assert(ack && local);
    assert.equal(
      ack.displayId,
      lines.find((e) => e.type === "display").command.id,
    );
    assert(ack.endMs - ack.startMs >= 35);
    assert(local.startMs <= ack.startMs && local.endMs >= ack.endMs);
    assert.equal(p.requests.length, 0);
    assert(Number.isInteger(done.serializationMs));
    assert(!JSON.stringify(p).includes(credential));
  } finally {
    agent.close();
  }
});

test("monotonic span close is idempotent and incomplete provider usage stays unknown", () => {
  let clock = 100;
  const t = turnLatency(() => clock);
  const a = t.begin("context");
  clock += 5;
  a();
  clock += 10;
  a("error");
  const r = t.beginProvider();
  clock += 15;
  r.mark("headersMs");
  clock += 30;
  r.finish("cancelled");
  clock += 50;
  r.finish("ok");
  const p = researchLatency.parse(t.snapshot());
  assert.deepEqual(p.phases, [
    { id: 1, phase: "context", startMs: 0, endMs: 5, status: "ok" },
  ]);
  assert.equal(p.requests.length, 1);
  assert.equal(p.requests[0].status, "cancelled");
  assert.equal(p.requests[0].endMs, 60);
  assert.equal(p.requests[0].usage.reasoning, null);
});

import { askAgent as askClient } from "../../src/modules/analysis/agent-client.ts";
test("client records display receipt, confirmed focus and ACK completion as distinct correlated stages", async (t) => {
  const studyId = "b".repeat(64),
    id = randomUUID();
  const focus = { studyId, path: [], seat: 0 as const, panel: "strategy" };
  let current: typeof focus | null = null,
    stream: ReadableStreamDefaultController<Uint8Array> | undefined,
    turn = "";
  const line = (e: unknown) =>
    new TextEncoder().encode(JSON.stringify(e) + "\n");
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init?: RequestInit) => {
      if (url.endsWith("/session"))
        return Response.json({
          token: "fixture-session",
          workspaceId: "fixture",
          revision: 0,
        });
      const q = JSON.parse(String(init?.body));
      if (q.action === "ack") {
        assert.equal(q.id, id);
        assert.deepEqual(q.focus, focus);
        await delay(35);
        stream!.enqueue(
          line({
            type: "done",
            result: {
              answer: "verified",
              context: "",
              trace: {
                version: 1,
                turn,
                events: [],
                latency: {
                  version: 1,
                  elapsedMs: 100,
                  phases: [
                    {
                      id: 1,
                      phase: "displayAck",
                      displayId: id,
                      startMs: 5,
                      endMs: 50,
                      status: "ok",
                    },
                  ],
                  requests: [],
                  omittedPhases: 0,
                },
              },
            },
            serializationMs: 1,
          }),
        );
        stream!.close();
        return Response.json({ ok: true, data: {} });
      }
      turn = q.turn;
      return new Response(
        new ReadableStream({
          start(c) {
            stream = c;
            c.enqueue(
              line({
                type: "display",
                command: {
                  id,
                  study: "study-" + studyId,
                  initialPath: "",
                  panel: "strategy",
                  seat: 0,
                },
              }),
            );
          },
        }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    },
  );
  const done = await askClient(
    { config, focus: null, question: "hello", history: [] },
    new AbortController().signal,
    () => {},
    {
      current: () => current,
      show: async () => {
        await delay(45);
        current = focus;
        return focus;
      },
    },
  );
  const p = researchLatency.parse(done.trace?.latency);
  assert.equal(p.client?.displays?.length, 1);
  const d = p.client!.displays![0];
  assert.equal(d.id, p.phases[0].displayId);
  assert(d.shown);
  assert(d.confirmedMs - d.receivedMs >= 35);
  assert(d.ackCompletedMs - d.confirmedMs >= 25);
  assert(p.client!.doneReceivedMs >= d.ackCompletedMs);
});

import { z } from "zod";
import { traceEvent } from "../../contracts/research-agent.ts";
import { turnBudgetReceipt } from "../../contracts/research-budget.ts";
import {
  savedTurns,
  restore,
} from "../../src/modules/analysis/agent-history.ts";
// Exact strict ResearchTrace v1 shape from release tag v0.3.3 (e759f8b3).
const shippedTrace = z.strictObject({
  version: z.literal(1),
  turn: z.uuid(),
  events: traceEvent.array().max(32),
  budget: turnBudgetReceipt.optional(),
  layoutDecision: z
    .strictObject({
      model: z.enum([
        "absent",
        "invalid-schema",
        "rejected-reference",
        "accepted",
        "suppressed",
      ]),
      selected: z.enum(["model", "application", "none"]),
    })
    .optional(),
});
test("live latency never changes the shipped strict notebook trace or its original evidence on restore", () => {
  const original = {
    version: 1 as const,
    turn: randomUUID(),
    events: [
      {
        seq: 1,
        operation: "theory.search",
        status: "ok" as const,
        durationMs: 5,
        references: [],
      },
    ],
  };
  const live = { ...original, latency: turnLatency(() => 100).snapshot() };
  assert(
    !shippedTrace.safeParse(live).success,
    "previous release must reject unknown trace fields",
  );
  const saved = savedTurns([
    {
      id: 1,
      question: "q",
      source: "fixture",
      snapshot: "",
      location: "",
      steps: [],
      outcome: { answer: "a", context: "", trace: live },
    },
  ]);
  assert.equal(saved.length, 1);
  assert.deepEqual(shippedTrace.parse(saved[0].trace), original);
  assert.deepEqual(restore(saved[0], 1).outcome?.trace, original);
  assert.deepEqual(
    live.latency,
    turnLatency(() => 100).snapshot(),
    "live diagnostic remains independently available",
  );
});
