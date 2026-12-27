import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import test from "node:test";
import { embeddedAgent } from "../../../runtime/research/embedded.ts";
import { runAgent } from "../../../runtime/research/agent-engine.ts";
import { matchesPresentation } from "../../../src/modules/analysis/presentation.ts";
import { openBench, studies } from "./public-studies.mts";

function response(write: (line: string) => void) {
  return Object.assign(new EventEmitter(), {
    writeHead() {},
    write,
    end() {},
    destroyed: false,
    writableEnded: false,
  }) as unknown as ServerResponse;
}

// Only job.get and provider output are scripted. Use the managed W1 root,
// real service, independently opened desktop range and validated display ACK.
test("W1 • a completed solve opens its own strategy without requesting or inventing values", async (t) => {
  const b = await openBench(["turn", "flop"]);
  const jobId = randomUUID(),
    studyId = studies.turn.id;
  const sent: string[] = [],
    ops: string[] = [];
  let reads = 0,
    shows = 0;
  const agent = embeddedAgent(
    async (name, q, compute, local) => {
      ops.push(name);
      if (name === "job.get") {
        assert.deepEqual(q, { jobId });
        return {
          ok: true,
          data: { jobId, status: "succeeded", result: { studyId } },
        };
      }
      if ((q as any)?.includeValues) reads++;
      return b.service.call(name, q, compute, local);
    },
    () => true,
    (...args) => {
      args[4] = async (_url, init) => {
        assert(typeof init?.body === "string");
        sent.push(init.body);
        return Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content:
                  sent.length === 3
                    ? "Do not assume convergence."
                    : "New EV 48.78573 bb, call 95.3%.",
              },
              finish_reason: "stop",
            },
          ],
        });
      };
      return runAgent(...args);
    },
  );
  t.after(async () => {
    agent.close();
    await b.close();
  });
  const ask = async (id: string, uiLocale: "zh-CN" | "en") => {
    const turn = randomUUID(),
      events: any[] = [],
      acks: Promise<void>[] = [];
    const request = {
      uiLocale,
      turn,
      config: {
        provider: "openai",
        model: "fixture",
        key: "fixture-key",
        grant: { read: "current", plans: false },
      },
      question:
        uiLocale === "en"
          ? "Show the completed study and explain the strategy and limits."
          : "展示并讲解本次作业的策略和限制。",
      focus: { studyId: id, path: [], seat: 1, panel: "strategy" },
      history: [],
      resultJobId: jobId,
    };
    await agent.serve(
      { action: "temporary-turn", conversation: randomUUID(), request },
      response((line) => {
        const e = JSON.parse(line);
        events.push(e);
        if (e.type !== "display") return;
        const c = e.command;
        shows++;
        acks.push(
          (async () => {
            const desktop = await b.desktop("study-" + studyId, "", c.seat);
            const good = matchesPresentation(desktop, c);
            await agent.serve(
              {
                action: "ack",
                turn,
                id: c.id,
                focus: good
                  ? { studyId, seat: c.seat, path: [], panel: c.panel }
                  : null,
                actual: good ? c.proofTarget : null,
              },
              response(() => {}),
            );
            assert(good);
          })(),
        );
      }),
    );
    await Promise.all(acks);
    return events;
  };
  const wrong = await ask(studies.flop.id, "en");
  assert(!wrong.some((e) => e.type === "done"));
  assert.equal(sent.length, 0);
  assert.equal(shows, 0);
  for (const locale of ["en", "zh-CN", "en"] as const) {
    const events = await ask(studyId, locale);
    const r = events.find((e) => e.type === "done")?.result;
    assert(r, JSON.stringify(events.filter((e) => e.type === "error")));
    assert(
      events.some(
        (e) => e.type === "presentation-ack" && e.ack.status === "rendered",
      ),
    );
    const body = sent.at(-1)!;
    const evidence = JSON.parse(
      JSON.parse(body)
        .messages.filter((m: any) => m.role === "user")
        .at(-1).content,
    ).evidence;
    t.diagnostic(
      JSON.stringify({
        locale,
        ops,
        shown: shows,
        reads,
        keys: Object.keys(evidence),
        answer: r.answer.slice(0, 300),
      }),
    );
    assert(
      !body.includes(studyId) && !body.includes(jobId),
      "a result explanation must keep both identifiers local",
    );
    assert.equal(evidence.valueStatus, "deferred");
    assert.match(
      r.answer,
      locale === "en" ? /did not request EV/i : /未请求固定策略 EV/,
    );
    assert.doesNotMatch(r.answer, /48\.78573|95\.3%/);
    if (shows < 3) assert.match(r.unverified, /48\.78573/);
    else {
      assert.equal(r.unverified, undefined);
      assert.match(r.answer, /Do not assume convergence/);
      assert.match(r.answer, /Local teaching references.*asksolver-theory/);
    }
    if (locale === "en") assert.doesNotMatch(r.answer, /\p{Script=Han}/u);
  }
  assert.equal(reads, 0);
  assert.equal(shows, 3);
  assert.equal(sent.length, 3);
});
