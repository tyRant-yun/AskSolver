// Synthetic archive, scripted compatible provider, and typed substitutes for
// the two services during independent development. Real product transport,
// position, policy, budget, event timeline, planner and read boundary.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { askAgent } from "../../contracts/research-agent.ts";
import { viewEvidence } from "../../runtime/research/context.ts";
import { localHarness } from "../../runtime/research/local-harness.ts";
import { observations } from "../../runtime/research/observe.ts";
import { position } from "../../runtime/research/small-model-position.ts";
import { valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import { turnLatency } from "../../runtime/research/turn-latency.ts";
import { turnBudget } from "../../runtime/research/turn-budget.ts";
import {
  parseChoice,
  planningContext,
  PlanIssue,
  validateChoice,
} from "../../runtime/research/workflows/planner.ts";
import { runWorkflow, type WorkflowServices } from "../../runtime/research/workflows/orchestrator.ts";
import type { Analysis, WorkflowPlan } from "../../runtime/research/workflows/protocol.ts";
import { workflowScope, type WorkflowHost } from "../../runtime/research/workflows/reads.ts";
import { calls, focus, reply, studyId, syntheticStudy, tool } from "./local-harness-fixture.ts";

const endpoint = "http://127.0.0.1:19991/v1/chat/completions";
const config = {
  provider: "compatible",
  endpoint,
  model: "local-scripted",
  key: "",
  maxModelRequests: 4,
  maxOutputTokens: 2048,
} as const;
const env = {
  ASKSOLVER_CODE_COACH: "2",
  ASKSOLVER_LOCAL_HARNESS: "grounded",
  ASKSOLVER_LOCAL_HARNESS_ENDPOINT: endpoint,
};
const at = { studyId, path: [], seat: 0, combo: focus.combo };
const choice = (intent: string = "strategy.compare", slots: object = { subjects: ["combo", "range"] }) =>
  JSON.stringify({ name: "workflow.run", intent, slots });
const routed = (...tools: ReturnType<typeof tool>[]) => ({
  tool_calls: tools.map((c) => ({ ...c, type: "function" as const })),
  content: null,
});
const ok = (content: string) =>
  Response.json({
    choices: [{ finish_reason: "stop", message: { content } }],
    usage: { prompt_tokens: 181, completion_tokens: 36 },
  });
async function fixture(t: TestContext, question = "讲讲这手和整体的打法", changes: object = {}) {
  const prior = Object.keys(env).map((k) => [k, process.env[k]] as const);
  Object.assign(process.env, env);
  t.after(() => {
    for (const [k, v] of prior)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  });
  const stub = syntheticStudy();
  const source = observations(stub.host as unknown as Parameters<typeof observations>[0]);
  const current = async () => ({ focus, revision: randomUUID(), ...(await viewEvidence(source)(focus)) });
  const q = askAgent.parse({ turn: randomUUID(), config, focus, question, history: [], ...changes });
  const signal = new AbortController();
  const wire: string[] = [],
    operations: string[] = [];
  const queue = [ok(choice()), ok("A grounded explanation.")];
  const host: WorkflowHost = {
    q,
    view: await current(),
    policy: valuePolicy(q.question),
    session: "local",
    signal: signal.signal,
    budget: turnBudget(q.config, q.question, undefined, undefined, false, true),
    latency: turnLatency(),
    guard: () => signal.signal.throwIfAborted(),
    sameTarget: () => true,
    activity: () => {},
    recheck: async () => ({ ok: true, data: await current() }),
    execute: async (op) => {
      operations.push(op);
      return { ok: true, data: await current() };
    },
    send: async (input, init) => {
      assert.equal(input, endpoint);
      assert.equal(init?.redirect, "error");
      assert.equal(new Headers(init?.headers).has("authorization"), false);
      wire.push(String(init!.body));
      return queue.shift()!;
    },
  };
  const p = position(host.view, host.policy, focus)!;
  assert.ok(p?.focus);
  const scope = workflowScope(host, host.view, p);
  const ctx = planningContext(q, p, scope);
  const data: Analysis = {
    scopeKey: scope,
    status: "ok",
    gaps: [],
    facts: [
      {
        scopeKey: scope,
        id: "a",
        metric: "frequency",
        subject: "combo",
        unit: "fraction",
        value: 0.7,
        action: "bet-to:600",
        source: { op: "view.current", path: "facts.combo.strategy[1]" },
      },
    ],
    displays: [{ kind: "strategy", factIds: ["a"] }],
  };
  const services: WorkflowServices = {
    runAnalysis: async () => data,
    composeLesson: async (_plan, d, _ctx, generate) => ({
      text: await generate(
        "Explain only these observations",
        JSON.stringify(d.facts.map((f) => [f.id, f.metric, f.value])),
      ),
      factIds: d.facts.map((f) => f.id),
      displays: d.displays,
    }),
  };
  return { stub, host, services, wire, operations, queue, signal, data, scope, ctx };
}

test("B6 v2 pin fails closed before profile or network resolution", () => {
  assert.equal(localHarness(config, env), "grounded");
  assert.throws(() => localHarness(config, { ASKSOLVER_CODE_COACH: "2" }));
  assert.throws(() => localHarness(config, { ...env, ASKSOLVER_LOCAL_HARNESS: "original" }));
  assert.throws(() => localHarness({ ...config, key: "forbidden" }, env));
  assert.throws(() => localHarness({ ...config, endpoint: endpoint.replace("19991", "20002") }, env));
  assert.equal(localHarness(config, {}), undefined);
});

test("B6 real JSON transport sees only the current question and compact slots", async (t) => {
  const { host, services, wire, operations } = await fixture(t, "这个点是怎么回事", {
    history: [{ question: "old question", answer: "old answer", context: "old context" }],
    memory: "memory secret",
  });
  const result = await runWorkflow(host, services);
  assert.equal(result.answer, "A grounded explanation.");
  assert.equal(result.visual, true);
  assert.equal(result.antecedent?.plan.intent, "strategy.compare");
  assert.deepEqual(operations, []);
  assert.equal(wire.length, 2);
  const [first, second] = wire.map((v) => JSON.parse(v));
  assert.equal(first.response_format.json_schema.schema.properties.name.enum[0], "workflow.run");
  assert.equal(first.max_tokens, 448);
  assert.equal(second.max_tokens, 1280);
  assert.equal(second.tools, undefined);
  assert.equal(second.response_format, undefined);
  assert.ok(wire.every((s) => Buffer.byteLength(s) < 16384));
  assert.doesNotMatch(
    wire.join(""),
    /old (answer|context|question)|memory secret|[0-9a-f]{64}|harnessIdentity|ledgerFacts|studyId|rows|submit/,
  );
  const r = host.budget.receipt();
  assert.deepEqual(
    [r.inputTokens, r.completionTokens, r.providerRequests, r.toolRounds, r.semanticCalls],
    [362, 72, 2, 1, 0],
  );
  assert.deepEqual(
    host.latency.snapshot().requests.map((r) => r.phase),
    ["model", "synthesis"],
  );
});

test("B6 selected slots cannot carry arbitrary operations, actions, scope, blocked cards or presentation authority", async (t) => {
  const { ctx } = await fixture(t, "比较 QdJd 和 7s6s");
  const subjects = ["JdQd", "6s7s"];
  assert.ok(validateChoice({ intent: "strategy.compare", subjects }, ctx));
  const toolChoice = routed(tool("workflow.run", { intent: "strategy.compare", slots: { subjects } }));
  assert.equal(parseChoice(toolChoice, ctx).intent, "strategy.compare");
  for (const patch of [
    { subjects: ["combo"] },
    { subjects: [...subjects, "Js8c"] },
    { subjects: [...subjects, "KK"] },
    { action: "call" },
    { street: "turn" },
    { studyId },
    { operation: "solve.submit" },
    { show: ["strategy"] },
    { followUp: true },
    { metrics: ["unsupported"] },
    { intent: "command" },
    { subjects: [...subjects, "all"] },
  ]) {
    assert.throws(() => validateChoice({ intent: "strategy.compare", subjects, ...patch }, ctx), PlanIssue);
  }
  assert.throws(() => parseChoice(routed(tool("view.show", {})), ctx), PlanIssue);
  assert.throws(
    () => parseChoice(routed(tool("workflow.run", {}), tool("job.cancel", {})), ctx),
    PlanIssue,
  );
  assert.throws(() => parseChoice(reply(choice("open", { grant: { read: "library" } })), ctx), PlanIssue);
});

test("B6 read grants enforce exact scope even on a library grant, and no numeric side doors", async (t) => {
  const { host, services, operations, data } = await fixture(t, "只看频率，不要查 EV 和权益", {
    config: { ...config, grant: { read: "library", plans: true } },
  });
  let checked = 0;
  services.runAnalysis = async (_p, c) => {
    const denied: [string, unknown][] = [
      ["solve.submit", {}],
      ["solve.preview", {}],
      ["experiment.submit", {}],
      ["constraint.preview", {}],
      ["view.show", { ...at, panel: "strategy" }],
      ["study.list", {}],
      ["job.cancel", {}],
      ["__proto__", {}],
      ["combo.inspect", { ...at, studyId: "4".repeat(64) }],
      ["combo.inspect", { ...at, path: [0] }],
      ["combo.inspect", { ...at, seat: 1 }],
      ["combo.inspect", { ...at, combo: "AsAd" }],
      ["combo.inspect", { ...at, includeValues: true }],
      ["combo.contributions", at],
      ["range.equity", { studyId, path: [], seat: 0, target: { kind: "range" } }],
    ];
    for (const [op, arg] of denied) {
      await assert.rejects(c.read(op, arg), { code: "INFORMATION_RESTRICTED" });
      checked++;
    }
    await c.read("view.current", {});
    return data;
  };
  const result = await runWorkflow(host, services);
  assert.equal(checked, 15);
  assert.equal(result.answer, "A grounded explanation.");
  assert.equal(host.budget.receipt().rejectedToolAttempts, 15);
  assert.deepEqual(operations, []);
});

test("B6 one additional read after a lesson, canonical dedup, no recursion or data access while teaching", async (t) => {
  const { host, services, data, wire, queue, operations } = await fixture(t);
  queue.push(ok("Supplemented."));
  let passes = 0,
    denied = 0;
  services.runAnalysis = async (_p, c) => {
    passes++;
    await c.read("combo.inspect", at);
    await c.read("combo.inspect", { ...at, combo: "JdQd", includeValues: false });
    if (passes === 1) return data;
    await c.read("range.report", { studyId, path: [], seat: 0 });
    await assert.rejects(c.read("node.inspect", { studyId, path: [] }), {
      code: "RESEARCH_BUDGET_EXHAUSTED",
    });
    denied++;
    return {
      ...data,
      facts: [
        {
          ...data.facts[0],
          value: 0.35,
          subject: "range",
          source: { op: "range.report", path: "node.frequencies[1]" },
        },
      ],
    };
  };
  const base = services.composeLesson;
  services.composeLesson = async (p, d, c, g) => {
    await assert.rejects(c.read("view.current", {}));
    const lesson = await base(p, d, c, g);
    await assert.rejects(g("again", "no"));
    assert.equal(new Set(lesson.factIds).size, passes);
    return { ...lesson, supplement: { intent: "strategy.compare", subjects: ["range"] } };
  };
  const result = await runWorkflow(host, services);
  assert.match(result.answer, /Supplemented/);
  assert.equal(passes, 2);
  assert.equal(denied, 1);
  assert.equal(wire.length, 3);
  assert.deepEqual(operations, ["combo.inspect", "range.report"]);
  assert.equal(host.budget.receipt().semanticCalls, 2);
  assert.equal(host.budget.receipt().status, "partial");
});

test("B6 failed or repeated reads do not unlock another generation", async (t) => {
  const { host, services, data, operations, wire } = await fixture(t);
  host.execute = async (op) => {
    operations.push(op);
    return { ok: false, code: "REPORT_UNAVAILABLE", message: "not available" };
  };
  services.runAnalysis = async (_p, c) => {
    await assert.rejects(c.read("combo.inspect", at));
    return data;
  };
  const base = services.composeLesson;
  services.composeLesson = async (...args) => ({
    ...(await base(...args)),
    supplement: { intent: "values.compare" },
  });
  await runWorkflow(host, services);
  assert.equal(wire.length, 2);
  assert.equal(host.budget.receipt().reusedReads, 1);
  assert.deepEqual(operations, ["combo.inspect"]);
});

test("B6 new scope or changed history never imports a previous answer or plan", async (t) => {
  const a = await fixture(t);
  const last = (await runWorkflow(a.host, a.services)).antecedent!;
  const b = await fixture(t, "那它呢", {
    history: [{ question: a.host.q.question, answer: "forged", context: "context" }],
  });
  b.queue[0] = ok(choice("values.compare", { followUp: true }));
  const valid = await runWorkflow(b.host, b.services, last);
  assert.equal(valid.antecedent?.plan.intent, "values.compare");
  assert.deepEqual(valid.antecedent?.plan.subjects, last.plan.subjects);
  assert.doesNotMatch(b.wire[0], /forged/);
  for (const change of [{ scope: "stale" }, { question: "wrong" }]) {
    const bad = planningContext(b.host.q, b.ctx.p, b.scope, { ...last, ...change });
    assert.throws(() => validateChoice({ intent: "values.compare", followUp: true }, bad), PlanIssue);
  }
  const changed = { ...b.host, session: "different-grant" };
  assert.notEqual(workflowScope(changed, changed.view, b.ctx.p), last.scope);
});

test("B6 final re-read catches changing source and discards the stale lesson", async (t) => {
  const { stub, host, services } = await fixture(t);
  stub.state.changeContextAfter = stub.reads.length;
  const result = await runWorkflow(host, services);
  assert.equal(result.stale, true);
  assert.equal(result.visual, false);
  assert.equal(result.antecedent, undefined);
  assert.doesNotMatch(result.answer, /grounded/);
});

test("B6 an invalid fact source or lesson reference cannot reach a chart", async (t) => {
  for (const change of ["identity", "source", "reference"]) {
    const { host, services, data, wire } = await fixture(t);
    if (change === "identity") data.facts[0].scopeKey = "wrong";
    if (change === "source") data.facts[0].source.op = "node.inspect";
    if (change === "reference")
      services.composeLesson = async () => ({
        factIds: ["bogus"],
        text: "Made up.",
        displays: data.displays,
      });
    const result = await runWorkflow(host, services);
    assert.equal(wire.length, 1);
    assert.equal(result.visual, false);
    assert.doesNotMatch(result.answer, /Made up/);
  }
});

test("B6 malformed plans, HTTP limits, tools during teaching, and input guards never retry or leak", async (t) => {
  for (const issue of ["malformed", "limited", "tool", "private", "length", "too-long"]) {
    const { host, services, queue, wire, operations } = await fixture(t);
    if (issue === "malformed") queue[0] = ok("not JSON");
    if (issue === "limited") queue[0] = new Response("", { status: 429 });
    if (issue === "tool")
      queue[1] = Response.json({
        choices: [{ finish_reason: "tool_calls", message: calls(tool("solve.submit")) }],
      });
    if (issue === "private") host.q.question = "token=forbidden_material";
    if (issue === "length")
      queue[0] = Response.json({ choices: [{ finish_reason: "length", message: reply(choice()) }] });
    if (issue === "too-long")
      services.composeLesson = async (p: WorkflowPlan, d, _c, g) => ({
        text: await g(p.intent, "x".repeat(17000)),
        factIds: [],
        displays: d.displays,
      });
    const result = await runWorkflow(host, services);
    assert.equal(wire.length, issue === "tool" ? 2 : issue === "private" ? 0 : 1, issue);
    assert.equal(host.budget.receipt().status, "partial");
    assert.equal(result.visual, false);
    assert.doesNotMatch(result.answer, /grounded|forbidden_material|solve.submit/);
    assert.deepEqual(operations, []);
  }
});

test("B6 cancellation aborts the in-flight request and prevents all reads", async (t) => {
  const { host, services, signal, operations } = await fixture(t);
  host.send = async (_url, init) => {
    signal.abort();
    init!.signal!.throwIfAborted();
    return ok(choice());
  };
  await assert.rejects(runWorkflow(host, services), { name: "AbortError" });
  assert.deepEqual(host.budget.receipt().providerFinishes, ["cancelled"]);
  assert.deepEqual(operations, []);
});

test("B6 display needs explicit intent, host-bound destination, positive readback and matching identity", async (t) => {
  for (const response of ["shown", "unavailable", "wrong"]) {
    const { host, services, queue, operations } = await fixture(t, "请打开策略图并解释一下");
    queue[0] = ok(choice("strategy.compare", { subjects: ["combo"], show: ["strategy"] }));
    queue[1] = ok("已打开策略图。这里要考虑对手的继续范围。");
    host.execute = async (op, args) => {
      operations.push(op);
      assert.deepEqual(args, { ...at, panel: "strategy" });
      if (response === "unavailable") return { ok: false, code: "VIEW_UNAVAILABLE", message: "missing" };
      const screen = structuredClone(host.view) as { focus: typeof focus };
      if (response === "wrong") screen.focus.panel = "ev";
      return { ok: true, data: { status: "shown", screen } };
    };
    const result = await runWorkflow(host, services);
    assert.deepEqual(operations, ["view.show"]);
    assert.doesNotMatch(result.answer, /已打开策略图/);
    if (response === "shown") assert.equal(result.shown, true);
    if (response === "unavailable") assert.match(result.answer, /未确认/);
    if (response === "wrong") assert.equal(result.stale, true);
  }
});

test("B6 SSE is parsed privately, audits are counts not questions, and timeout charges exactly once", async (t) => {
  const { host, services, queue } = await fixture(t, "private-human-question");
  const logs: string[] = [];
  const previous = console.info;
  const saved = process.env.ASKSOLVER_CODE_COACH_AUDIT;
  t.after(() => {
    console.info = previous;
    if (saved === undefined) delete process.env.ASKSOLVER_CODE_COACH_AUDIT;
    else process.env.ASKSOLVER_CODE_COACH_AUDIT = saved;
  });
  process.env.ASKSOLVER_CODE_COACH_AUDIT = "1";
  console.info = (s: string) => logs.push(s);
  const frames = [{ content: choice().slice(0, 10) }, { content: choice().slice(10) }, {}].map(
    (delta) =>
      "data: " +
      JSON.stringify({
        choices: [{ index: 0, delta, finish_reason: "content" in delta ? null : "stop" }],
      }) +
      "\n\n",
  );
  queue[0] = new Response(frames.join("") + "data: [DONE]\n\n", {
    headers: { "content-type": "text/event-stream" },
  });
  const result = await runWorkflow(host, services);
  assert.equal(result.answer, "A grounded explanation.");
  assert.equal(host.latency.snapshot().requests[0].transport, "sse");
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs[0], /private-human|grounded explanation|[a-f0-9]{64}|QdJd|127\.0\.0\.1/);
  assert.equal(JSON.parse(logs[0]).requests, 2);
  const b = await fixture(t);
  let now = 0;
  b.host.budget = turnBudget(b.host.q.config, b.host.q.question, () => now);
  now = 360000 - 90000 - 35;
  b.host.send = async (_url, init) =>
    await new Promise<Response>((_, reject) => {
      const timer = setTimeout(() => reject(Error("missing deadline")), 1500);
      init!.signal!.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(init!.signal!.reason);
        },
        { once: true },
      );
    });
  await runWorkflow(b.host, b.services);
  const r = b.host.budget.receipt();
  assert.equal(r.providerRequests, 1);
  assert.equal(r.stop, "provider-error");
  assert.equal(r.chargedCompletionUpperBound, 448);
  assert.deepEqual(r.providerFinishes, ["network"]);
  assert.deepEqual(b.operations, []);
});

test("B6 a follow-up cannot exceed configured requests or tool rounds; identity verification may use the final reserve", async (t) => {
  for (const options of [{ maxModelRequests: 2 }, { maxToolRounds: 1 }]) {
    const { host, services, wire } = await fixture(t, "比较这手", { config: { ...config, ...options } });
    const compose = services.composeLesson;
    services.composeLesson = async (...a) => ({
      ...(await compose(...a)),
      supplement: { intent: "line.explain" },
    });
    await runWorkflow(host, services);
    assert.equal(wire.length, 2);
    assert.equal(host.budget.receipt().toolRounds, 1);
  }
  let now = 0;
  const budget = turnBudget(config, "q", () => now);
  now = 325000;
  assert.equal(budget.localRead(), false);
  assert.equal(budget.localRead(true), true);
  now = 360000;
  assert.equal(budget.localRead(true), false);
});

test("B6 missing actor, unbound future deal and duplicated physical card all require clarification", async (t) => {
  const { ctx } = await fixture(t, "我这里怎么走");
  const wrong = { ...ctx, p: { ...ctx.p, id: { ...ctx.p.id, actor: 1 as const } } };
  assert.throws(
    () => validateChoice({ intent: "strategy.compare", subjects: ["combo"] }, wrong),
    PlanIssue,
  );
  assert.throws(() => validateChoice({ intent: "chance.compare" }, ctx), PlanIssue);
  const bad = await fixture(t, "QsQs 是不是可以下注");
  assert.throws(() => validateChoice({ intent: "strategy.compare" }, bad.ctx), PlanIssue);
});
