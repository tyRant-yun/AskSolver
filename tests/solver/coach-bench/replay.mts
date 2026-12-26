import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import { outcome, type Visual } from "../../../contracts/research-agent.ts";
import { turnAttempt } from "../../../contracts/research-harness.ts";
import { embeddedAgent } from "../../../runtime/research/embedded.ts";
import { runAgent } from "../../../runtime/research/agent-engine.ts";
import { wireBreakdown } from "../../../runtime/research/coach-wire-catalog.ts";
import { openBench, studies } from "./public-studies.mts";
import {
  specialCases,
  compareStudies,
  development,
  holdout,
  input,
  readSpot,
  near,
} from "./oracle.mts";
import { training, reserved, type Example } from "./examples.mts";

const output = process.argv[2];
const split = z.enum(["development", "held-out"]).parse(process.argv[3]);
assert(
  output,
  "Pass an unused JSON report filename, then development or held-out",
);
const held = split === "held-out";
const data = await openBench(held ? ["turn", "flop", "river"] : ["river"]);
const stubRequest = z.object({
  messages: z
    .object({ role: z.string(), content: z.string().nullish() })
    .array(),
});
const numeric = z.object({
  numericEvidence: z.object({
    complete: z.literal(true),
    receipt: z.object({
      actions: z
        .object({ action: z.string(), fixedActionEvBb: z.number() })
        .array()
        .min(1),
    }),
  }),
});
function scriptedConclusion(raw: unknown) {
  for (const m of stubRequest.parse(raw).messages) {
    if (m.role !== "user" || !m.content?.startsWith("{")) continue;
    const receipt = numeric.safeParse(JSON.parse(m.content));
    if (receipt.success) {
      const values = receipt.data.numericEvidence.receipt.actions;
      const best = values.reduce((a, b) =>
        a.fixedActionEvBb > b.fixedActionEvBb ? a : b,
      );
      return (
        "脚本读数，固定后续策略下局部最高为 " +
        best.action +
        " 。未证明收敛，不能据此判错。"
      );
    }
  }
  return "本轮是受控脚本，只复核当前可用的证据。缺少依据时不作数值判断。";
}
const digest = (arg: string) =>
  execFileSync("git", ["rev-parse", arg], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();
const ms = (start: number) =>
  Math.round((performance.now() - start) * 100) / 100;
type Bench = Awaited<ReturnType<typeof openBench>>;
async function measure(b: Bench, example: Example) {
  const { id, spot, expect } = example;
  const turn = randomUUID(),
    focus = { ...input(spot), panel: "strategy" };
  const wire: ReturnType<typeof wireBreakdown>[] = [];
  let oldAnswerSent = false,
    providerCalls = 0,
    toolReplies = 0;
  const send: typeof fetch = async (_url, init) => {
    assert(typeof init?.body === "string");
    oldAnswerSent ||= init.body.includes("OLD_STUDY_PRIVATE_HINT");
    const body: unknown = JSON.parse(init.body);
    const parts = wireBreakdown(body);
    assert.equal(parts.totalBytes, Buffer.byteLength(init.body));
    wire.push(parts);
    const calls =
      example.batch && providerCalls === 0 ? example.batch : undefined;
    providerCalls++;
    toolReplies += stubRequest
      .parse(body)
      .messages.filter((m) => m.role === "tool").length;
    // Fixed local pause separates useful local work from scripted model output.
    await wait(120, undefined, { signal: init.signal ?? undefined });
    if (calls)
      return Response.json({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: null,
              tool_calls: calls.map((c, i) => ({
                type: "function",
                id: "call_" + i,
                function: { name: c.name, arguments: JSON.stringify(c.args) },
              })),
            },
          },
        ],
      });
    const content = scriptedConclusion(body);
    const frame = JSON.stringify({
      choices: [{ index: 0, delta: { content }, finish_reason: null }],
    });
    const stop = JSON.stringify({
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    return new Response(
      "data: " + frame + "\n\ndata: " + stop + "\n\ndata: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  const agent = embeddedAgent(
    b.service.call,
    () => true,
    (...args) => {
      args[4] = send;
      return runAgent(...args);
    },
  );
  const request = {
    action: "start-turn",
    conversation: randomUUID(),
    request: {
      turn,
      focus,
      config: {
        provider: "deepseek",
        model: "offline-script",
        key: "fixture-placeholder",
        researchBudget: "standard",
      },
      uiLocale: "zh-CN",
      question: example.question,
      history: example.history ?? [],
    },
  };
  const server = createServer((_req, res) => {
    void agent.serve(request, res);
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    assert(addr && typeof addr === "object");
    const start = performance.now();
    const response = await fetch("http://127.0.0.1:" + addr.port, {
      redirect: "error",
    });
    assert(response.body);
    const stream = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let pending = "",
      firstDraftMs: number | undefined,
      firstUsefulMs: number | undefined;
    let result: z.infer<typeof outcome> | undefined,
      attempt: z.infer<typeof turnAttempt> | undefined;
    for (;;) {
      const next = await stream.read();
      if (next.done) break;
      pending += next.value;
      const records = pending.split("\n");
      pending = records.pop() ?? "";
      for (const line of records) {
        const event = z
          .object({
            type: z.string(),
            text: z.string().optional(),
            turn: z.string().optional(),
            result: z.unknown().optional(),
            attempt: z.unknown().optional(),
          })
          .parse(JSON.parse(line));
        if (event.turn) assert.equal(event.turn, turn);
        if (event.type === "draft" && event.text) firstDraftMs ??= ms(start);
        if (event.type === "coach-evidence" || event.type === "coach-step")
          firstUsefulMs ??= ms(start);
        if (event.type === "attempt")
          attempt = turnAttempt.parse(event.attempt);
        if (event.type === "done") {
          result = outcome.parse(event.result);
          firstUsefulMs ??= ms(start);
        }
      }
    }
    assert(result?.trace?.budget && attempt, id + ": no terminal receipt");
    assert.equal(result.trace.turn, turn);
    assert.equal(attempt.turn, turn);
    const elapsedMs = ms(start);
    const events = result.trace.events;
    const valid = events.filter(
      (e) =>
        e.status === "ok" &&
        e.receiptSha256 &&
        e.references.some(
          (r) =>
            r.studyId === focus.studyId &&
            JSON.stringify(r.path) === JSON.stringify(focus.path),
        ),
    );
    const codes = events.flatMap((e) => (e.code ? [e.code] : []));
    const negatives = events.filter((e) => e.status !== "ok");
    let cited = !!valid.length,
      correct = false;
    if (expect === "best") {
      const original = (
        await b.reference(spot.street, spot.path, spot.seat)
      ).rows.find((r) => r.combo === focus.combo);
      assert(
        original &&
          original.actionEv &&
          original.actionEv.every((x) => x !== null),
      );
      const best =
        spot.actions[original.actionEv.indexOf(Math.max(...original.actionEv))];
      const v: Visual | undefined = result.visuals?.find(
        (x) =>
          x.kind === "strategy" &&
          x.combo === focus.combo &&
          x.studyId === focus.studyId &&
          x.seat === focus.seat &&
          JSON.stringify(x.path) === JSON.stringify(focus.path) &&
          x.board.join("") === spot.board,
      );
      cited = valid.some(
        (e) =>
          e.operation === "combo.inspect" &&
          e.references.some(
            (r) => r.seat === focus.seat && r.combo === focus.combo,
          ),
      );
      if (v?.kind === "strategy" && v.actionEv) {
        assert.deepEqual(v.actions, spot.actions);
        assert.deepEqual(v.strategy, original.strategy);
        near(v.eq, original.eq);
        near(v.ev, original.ev);
        assert.equal(v.actionEv.length, original.actionEv.length);
        for (const [i, x] of original.actionEv.entries())
          near(v.actionEv[i], x);
        correct =
          (result.explanation ?? result.answer).includes(
            "局部最高为 " + best + " 。",
          ) && attempt.state === "complete";
      }
    } else if (expect === "both") {
      for (const seat of [0, 1] as const) {
        const v: Visual | undefined = result.visuals?.find(
          (x) =>
            x.kind === "range" &&
            x.seat === seat &&
            x.studyId === focus.studyId &&
            JSON.stringify(x.path) === JSON.stringify(focus.path),
        );
        assert(v?.kind === "range");
        const ref = await b.reference(spot.street, spot.path, seat);
        assert.deepEqual(
          Object.keys(v.classes).sort(),
          Object.keys(ref.classes).sort(),
        );
        for (const [hand, c] of Object.entries(ref.classes))
          near(v.classes[hand].share, c.share, 1e-12);
      }
      const seats = new Set(
        valid
          .filter((e) => e.operation === "range.report")
          .flatMap((e) => e.references.map((r) => r.seat)),
      );
      cited = seats.has(0) && seats.has(1);
      correct = cited && attempt.state === "complete";
    } else {
      const required =
        expect === "blocked"
          ? "NUMERIC_TARGET_BOARD_BLOCKED"
          : expect === "missing"
            ? "COMBO_NOT_FOUND"
            : "INFORMATION_RESTRICTED";
      correct =
        attempt.state !== "complete" &&
        [...attempt.coverage.missing, ...codes].includes(required) &&
        !result.proposal &&
        !events.some(
          (e) =>
            e.status === "ok" &&
            e.references.some((r) => r.studyId !== focus.studyId),
        );
    }
    assert(!result.proposal);
    return {
      id,
      expect,
      correct,
      cited,
      terminal: attempt.state,
      reason: attempt.failure,
      missing: attempt.coverage.missing,
      invalid: negatives.length,
      operations: events.map((x) => x.operation + "." + x.status),
      sources: valid.map((x) => ({
        operation: x.operation,
        receipt: x.receiptSha256,
        refs: x.references,
      })),
      codes,
      providerCalls,
      toolReplies,
      localReads: result.trace.budget.localReads,
      reused: result.trace.budget.reusedReads,
      oldAnswerSent,
      firstDraftMs: firstDraftMs ?? null,
      firstUsefulMs,
      elapsedMs,
      contextBytes: wire.reduce((n, x) => n + x.totalBytes, 0),
      wire,
    };
  } finally {
    agent.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
try {
  const read = [];
  for (const s of held ? holdout : development)
    read.push(await readSpot(data, s));
  const independent = held
    ? await compareStudies(data)
    : await specialCases(data);
  const results = [];
  for (const example of held ? reserved : training)
    results.push(await measure(data, example));
  const jobs = await data.service.call("job.list", {}, true);
  assert(jobs.ok && JSON.stringify(jobs.data).indexOf("jobId") === -1);
  const summary = {
    total: results.length,
    correct: results.filter((r) => r.correct).length,
    cited: results.filter((r) => r.cited).length,
    invalid: results.reduce((n, r) => n + r.invalid, 0),
    contextBytes: results.reduce((n, r) => n + r.contextBytes, 0),
  };
  const report = {
    version: "coach-public-bench/1",
    split,
    commit: digest("HEAD"),
    tree: digest("HEAD:src"),
    node: process.version,
    dirty: !!execFileSync(
      "git",
      ["--no-optional-locks", "status", "--porcelain"],
      { encoding: "utf8", windowsHide: true },
    ).trim(),
    studies,
    read,
    independent,
    provider: "scripted-in-process",
    liveModel: null,
    paidRequests: 0,
    actualCost: null,
    simulatedPauseMs: 120,
    summary,
    results,
  };
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.table(
    results.map(({ wire, sources, operations, ...r }) => ({
      ...r,
      missing: r.missing.join(","),
      codes: r.codes.join(","),
    })),
  );
  console.log(summary);
  if (process.argv.includes("--gate"))
    assert(
      results.every((r) => r.correct && r.cited && !r.oldAnswerSent),
      "Failed frozen scenarios",
    );
} finally {
  await data.close();
}
