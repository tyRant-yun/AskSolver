import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import test from "node:test";
import { embeddedAgent } from "../../../runtime/research/embedded.ts";
import { openBench, studies } from "./public-studies.mts";

import { runAgent } from "../../../runtime/research/agent-engine.ts";

test("W1 • frequency first, same-source optional value, user output and access constraints", async (t) => {
  const b = await openBench(["turn"]);
  const studyId = studies.turn.id,
    combo = "7d7h",
    conversation = randomUUID();
  const focus = { studyId, path: [], seat: 0, panel: "strategy", combo };
  const query = { studyId, path: [], seat: 0, combo, includeValues: true };
  const truth = await b.reference("turn", [], 0);
  const oracle = truth.rows.find((r) => [combo, "7h7d"].includes(r.combo));
  assert(oracle?.jointMass && oracle.strategy && oracle.ev != null);
  const logs: any[] = [];
  let events: any[] = [],
    wire: any[] = [],
    reads = 0,
    requested: any = query,
    mode = "normal",
    revoked = false;
  let firstAt = 0,
    calledAt = 0;
  const runner: typeof runAgent = (...args) => {
    args[4] = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      wire.push(body);
      if (mode === "interrupt" && wire.length === 2)
        return Response.json({ error: "rate limited" }, { status: 429 });
      const call = wire.length === 1 && requested;
      const message = call
        ? {
            content: null,
            tool_calls: [
              {
                id: "followup",
                type: "function",
                function: {
                  name: "combo_inspect",
                  arguments: JSON.stringify(requested),
                },
              },
            ],
          }
        : {
            content:
              mode === "hidden"
                ? "EV 991.737 bb must stay hidden."
                : "Review the mixture using the current hand.",
          };
      return Response.json({
        choices: [{ finish_reason: call ? "tool_calls" : "stop", message }],
        usage: { prompt_tokens: 40, completion_tokens: 10 },
      });
    };
    return runAgent(...args);
  };
  const home = await mkdtemp(join(tmpdir(), "coach-frequency-"));
  const agent = embeddedAgent(
    async (name, input, compute, local) => {
      if ((input as any).includeValues) {
        reads++;
        calledAt = performance.now();
        assert(
          firstAt > 0,
          "verified frequency has to precede the additional subscription",
        );
        if (mode === "absent")
          return {
            ok: false,
            code: "POLICY_VALUE_RESOURCE_LIMIT",
            message: "fixture unavailable",
          };
      }
      const r = await b.service.call(name, input, compute, local);
      if (mode === "quality" && name === "combo.inspect" && r.ok) {
        const data = structuredClone(r.data) as any;
        data.node.harnessSourceQuality = "not-evaluated";
        return { ok: true, data };
      }
      if (mode === "basis" && name === "combo.inspect" && r.ok) {
        const data = structuredClone(r.data) as any;
        data.node.lockReference.sourcePolicySha256 = "a".repeat(64);
        return { ok: true, data };
      }
      if (mode === "changed" && name === "combo.inspect" && r.ok) {
        const data = structuredClone(r.data) as any;
        data.node.evaluation.archiveSha256 = "f".repeat(64);
        return { ok: true, data };
      }
      return r;
    },
    () => !revoked,
    runner,
    undefined,
    undefined,
    home,
  );
  t.after(async () => {
    agent.close();
    await b.close();
    assert.equal(dirname(resolve(home)), resolve(tmpdir()));
    await rm(home, { recursive: true, force: true });
  });
  const ask = async (
    question: string,
    target: any = query,
    kind = "normal",
    cid = conversation,
    history: any[] = [],
    parentAttempt?: string,
  ) => {
    requested = target;
    mode = kind;
    events = [];
    wire = [];
    reads = 0;
    firstAt = 0;
    calledAt = 0;
    const started = performance.now();
    await agent.serve(
      {
        ...(parentAttempt
          ? { action: "continue-turn", parentAttempt }
          : { action: "start-turn" }),
        conversation: cid,
        request: {
          turn: randomUUID(),
          config: { provider: "openai", model: "script", key: "fixture" },
          focus,
          history,
          question,
        },
      },
      Object.assign(new EventEmitter(), {
        writeHead() {},
        write(line: string) {
          const e = JSON.parse(line);
          events.push(e);
          if (e.type === "coach-step" && !firstAt) firstAt = performance.now();
        },
        end() {},
        destroyed: false,
        writableEnded: false,
      }) as unknown as ServerResponse,
    );
    const done = events.find((e) => e.type === "done");
    assert(
      done,
      JSON.stringify(
        events.filter((e) => e.type === "error" || e.type === "attempt"),
      ).slice(-1300),
    );
    const first = events.find((e) => e.type === "coach-step");
    assert(first?.hand?.strategy, JSON.stringify(first));
    assert.deepEqual(first.hand.strategy, oracle.strategy);
    const tool = wire[1]?.messages.find(
      (m: any) => m.tool_call_id === "followup",
    );
    const r = tool ? JSON.parse(tool.content) : undefined;
    logs.push({
      question,
      reads,
      firstMs: +(firstAt - started).toFixed(2),
      afterFirstMs: calledAt ? +(calledAt - firstAt).toFixed(2) : null,
      code: r?.code ?? r?.ok,
      quality: first.quality,
    });
    return { r, done: done.result, first };
  };
  const f = await ask(
    "Why does this hand mix here? Explain its frequencies.",
    null,
  );
  assert.equal(reads, 0);
  assert.equal(f.first.hand.ev, null);
  const warm = await ask(
    "Why does this hand mix here? Explain its frequencies.",
  );
  assert.equal(reads, 1, JSON.stringify(logs));
  assert(warm.r?.ok, JSON.stringify(warm.r)?.slice(0, 300));
  assert(
    Math.abs(warm.r.data.ev - oracle.ev) < 2e-6,
    JSON.stringify(warm.r.data).slice(0, 300),
  );
  assert.equal(
    warm.done.trace.budget.status,
    "complete",
    JSON.stringify(warm.done.trace.budget),
  );
  const cached = await ask("解释这里的混频，不要计算 EV。");
  assert.equal(reads, 0);
  assert.equal(cached.r?.ok, true, JSON.stringify(logs));
  assert.equal(cached.r.data.ev, warm.r.data.ev);
  assert(
    events.some(
      (e) => e.type === "coach-step" && e.ref.read === "verified-reuse",
    ),
  );
  const none = await ask(
    "解释这里的混频，禁止读取 EV。",
    query,
    "hidden",
    conversation,
    [{ question: "old", answer: "EV 873.44 bb", context: "" }],
  );
  assert.equal(reads, 0);
  assert.equal(none.r.code, "INFORMATION_RESTRICTED");
  assert(!JSON.stringify(wire).includes("873.44"));
  assert(!JSON.stringify(events).includes("991.737"));
  assert.match(none.done.answer, /28\.2094%/);
  const miss = await ask("Do not calculate EV. Explain the mix.");
  assert.equal(reads, 0);
  assert.equal(miss.r.code, "INFORMATION_RESTRICTED");
  const hidden = await ask("只回答频率，不展示 EV。", query, "hidden");
  assert.equal(reads, 1);
  assert.equal(hidden.r?.ok, true, JSON.stringify(logs));
  assert(!/991\.737|\bEV\b|\bEQ\b/.test(hidden.done.answer));
  assert(!hidden.done.visuals && !hidden.done.presentation);
  assert(
    events
      .filter((e) => e.type === "coach-step")
      .every((e) => e.hand?.ev === null && e.hand.actionEv === null),
  );
  assert.match(hidden.done.answer, /43\.0291%/);
  const quiet = await ask("解释这里为什么混频，不展示 EV。", query, "hidden");
  assert.equal(reads, 1);
  assert(quiet.r.ok);
  assert.equal(
    quiet.done.trace.budget.status,
    "complete",
    JSON.stringify(quiet.done.trace.budget),
  );
  assert.doesNotMatch(quiet.done.answer, /991\.737|\bEV\b/);
  assert.equal(wire.length, 2);
  assert.match(warm.done.explanation, /全局收敛情况未核验|全局目标未达标/);
  const switched = await ask(
    "Do not compute EV. Explain this mix.",
    query,
    "normal",
    randomUUID(),
  );
  assert.equal(reads, 0);
  assert.equal(switched.r?.ok, false);
  for (const patch of [
    { seat: 1 },
    { path: [0] },
    { combo: "AhAd" },
    { studyId: "d".repeat(64) },
  ]) {
    const bad = await ask("Why do we mix here with this hand?", {
      ...query,
      ...patch,
    });
    assert.equal(reads, 0);
    assert.equal(bad.r?.ok, false);
  }
  for (const kind of ["absent", "changed", "basis", "quality"]) {
    const fail = await ask(
      "Why does this hand mix here? Explain its frequency.",
      query,
      kind,
    );
    assert.equal(reads, 1);
    assert.equal(fail.r?.ok, false);
    assert.match(fail.done.answer, /28\.2094%/, fail.done.answer);
  }
  const original = "Why does this hand mix here? Explain frequencies.";
  await ask(original, query, "interrupt");
  const partial = events.filter((e) => e.type === "attempt").at(-1)?.attempt;
  assert.equal(
    partial.recovery,
    "explicit-continue",
    JSON.stringify(partial).slice(-500),
  );
  const restored = await ask(
    original,
    query,
    "normal",
    conversation,
    [],
    partial.attempt,
  );
  assert.equal(reads, 0);
  assert.equal(restored.r?.ok, false);
  assert.match(restored.done.answer, /28\.2094%/);
  t.diagnostic(
    JSON.stringify({
      fixture: {
        board: truth.node.board,
        strategies: oracle.strategy,
        ev: oracle.ev,
      },
      logs,
    }),
  );
});
