import { bindEvidence, evidenceTrace } from "../../runtime/research/evidence.ts";
import { equitySnapshot } from "../../runtime/research/workflows/equity-snapshot.ts";
import { lessonProjection } from "../../contracts/research-lesson.ts";
import { savedTurn } from "../../contracts/research-notebook.ts";
import { restore, savedTurns } from "../../src/modules/analysis/agent-history.ts";
import assert from "node:assert/strict";
import { evidenceNotes } from "../../runtime/research/workflows/observations.ts";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { askAgent } from "../../contracts/research-agent.ts";
import { operations } from "../../contracts/research.ts";
import { type OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { hash } from "../../runtime/store.ts";
import { viewEvidence } from "../../runtime/research/context.ts";
import { observations } from "../../runtime/research/observe.ts";
import { researchService } from "../../runtime/research/service.ts";
import { codeCoach } from "../../runtime/research/code-coach.ts";
import { valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import { runAnalysis } from "../../runtime/research/workflows/analysis.ts";
import type { Analysis, WorkflowContext, WorkflowPlan } from "../../runtime/research/workflows/protocol.ts";
import { syntheticStudy, focus } from "./local-harness-fixture.ts";

// The two synthetic rows enter through the product observer, ledger and
// research service. Explicit edits below are receipt fault injections.
const question = "这手动作 EV 和权益有什么区别？";
const values: WorkflowPlan = { intent: "values.compare" };
const metric = (a: Analysis, m: string, subject?: string, action?: string) =>
  a.facts.find(
    (f) => f.metric === m && (!subject || f.subject === subject) && (!action || f.action === action),
  )?.value;
function consistent(a: Analysis) {
  const ids = new Set(a.facts.map((f) => f.id));
  assert.equal(ids.size, a.facts.length);
  for (const f of a.facts) {
    assert.equal(f.scopeKey, a.scopeKey);
    assert.ok(f.source.path && f.source.op && f.source.ref && f.source.quality);
    if (typeof f.value === "number") assert.ok(Number.isFinite(f.value));
  }
  for (const d of a.displays) {
    assert.ok(operations["view.show"].safeParse(d.target).success);
    assert.ok(d.factIds.length > 0 && d.factIds.every((id) => ids.has(id)));
  }
}
async function fixture(t: TestContext, text = question) {
  const study = syntheticStudy();
  study.state.allowValues = true;
  const host = study.host as unknown as OfflineStudies;
  const service = researchService(host, () => true);
  t.after(() => service.close());
  const revision = randomUUID();
  const ask = askAgent.parse({
    turn: randomUUID(),
    focus,
    question: text,
    history: [],
    config: {
      provider: "compatible",
      key: "",
      endpoint: "http://127.0.0.1:12/v1/chat/completions",
      model: "unused",
    },
  });
  const view = {
    revision,
    focus: structuredClone(focus),
    ...(await viewEvidence(observations(host))(focus)),
  };
  const calls: { op: string; input: unknown }[] = [];
  const controller = new AbortController();
  const read = async (op: string, input: unknown) => {
    assert.ok(operations[op as keyof typeof operations].safeParse(input).success);
    calls.push({ op, input });
    const r = await service.call(op, input, false);
    if (!r.ok) throw Object.assign(Error(), { code: r.code });
    return r.data;
  };
  const policy = valuePolicy(text);
  const ctx: WorkflowContext = {
    scopeKey: randomUUID(),
    view,
    ask,
    policy,
    question: text,
    locale: "zh-CN",
    read,
    signal: controller.signal,
    isCurrent: async () => true,
  };
  const run = async (plan: WorkflowPlan = values, changes: Partial<WorkflowContext> = {}) => {
    const a = await runAnalysis(plan, { ...ctx, ...changes });
    consistent(a);
    return a;
  };
  const v1 = (r: WorkflowContext["read"] = read) => codeCoach(ask, view, revision, policy, r);
  return { run, ctx, v1, controller, read, policy, calls, view, ask, study };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
function policySource(view: Fixture["view"], ready = false) {
  const id = view.node.harnessIdentity!;
  const evaluatorSha256 = "a".repeat(64);
  const node = Object.assign(view.node, {
    policyLayout: "policy-lossless-1",
    valueStatus: ready ? "ready" : "deferred",
    evaluation: ready
      ? { method: "fixed-subtree-native/1", archiveSha256: id.studyId, evaluatorSha256, cacheHit: true }
      : undefined,
    valueMethod: "fixed-policy-only-not-re-solved",
  });
  Object.assign(id, {
    archiveKind: "policy-lossless-1",
    valueAvailability: ready ? "fixed-policy-ready" : "deferred",
    evaluatorSha256: ready ? evaluatorSha256 : null,
  });
  return node;
}
function supplement(f: Fixture) {
  policySource(f.view);
  const node = policySource(structuredClone(f.view), true);
  return {
    ...f.view.facts.combo!,
    seat: focus.seat,
    node,
    cardFacts: f.view.facts.cardFacts,
    ev: 1.55 as number | null,
    eq: 0.43 as number | null,
    actionEv: [1.9, 1.4] as (number | null)[],
  };
}

test("stored-deferred resolves once, archived-ready reuses the authenticated view", async (t) => {
  const f = await fixture(t);
  const a = await f.run();
  assert.equal(a.status, "ok");
  assert.deepEqual(
    f.calls.map((c) => c.op),
    ["combo.inspect"],
  );
  assert.equal(metric(a, "evBb"), 1.2);
  assert.equal(metric(a, "eqPct"), 48);
  assert.equal(metric(a, "actionEvDeltaBb"), 0);
  f.view.node.harnessIdentity!.valueAvailability = "archived-ready";
  delete f.view.node.valueStatus;
  Object.assign(f.view.facts.combo!, { ev: -2.25, eq: 0.1, actionEv: [-4, -1.5] });
  const b = await f.run();
  assert.equal(metric(b, "evBb"), -2.25);
  assert.equal(metric(b, "actionEvDeltaBb"), -2.5);
  assert.equal(b.facts.find((x) => x.metric === "evBb")?.source.path, "facts.combo.ev");
  assert.equal(f.calls.length, 1);
  assert.match((await f.v1())!, /组合 EV -2.25 bb/);
  assert.equal(f.calls.length, 1);
});

test("fixed policy: deferred and already materialized values both require the native receipt", async (t) => {
  const f = await fixture(t),
    data = supplement(f);
  let reads = 0;
  const read = async (op: string, q: unknown) => {
    assert.equal(op, "combo.inspect");
    assert.equal((q as { includeValues: boolean }).includeValues, true);
    reads++;
    return data;
  };
  const a = await f.run(values, { read });
  assert.equal(a.status, "ok");
  assert.equal(metric(a, "evBb"), 1.55);
  assert.equal(metric(a, "eqPct"), 43);
  assert.equal(metric(a, "actionEvDeltaBb"), 0.5);
  assert.equal(metric(a, "cacheHit"), true);
  assert.equal(reads, 1);
  assert.match((await f.v1(read))!, /组合 EV 1.55 bb.*43%.*1.9 bb.*1.4 bb.*过牌 的记录 EV 高 0.5 bb/s);
  assert.equal(reads, 2);
  policySource(f.view, true);
  Object.assign(f.view.facts.combo!, { ev: 1.55, eq: 0.43, actionEv: [1.9, 1.4] });
  const b = await f.run(values, { read });
  assert.equal(metric(b, "evBb"), 1.55);
  assert.equal(b.facts.find((x) => x.metric === "eqPct")?.source.op, "view.current");
  assert.match((await f.v1(read))!, /组合 EV 1.55 bb/);
  assert.equal(reads, 2);
  Object.assign(f.view.node.evaluation!, { evaluatorSha256: "c".repeat(64) });
  assert.equal((await f.run(values, { read })).status, "stale");
  assert.doesNotMatch((await f.v1(read))!, /1.55 bb|43%/);
  assert.equal(reads, 2);
});

test("facts point to real receipt hashes even after presentation offers have been attached", async (t) => {
  const f = await fixture(t),
    data = supplement(f);
  const offers = { presentationEvidence: [{ id: "not-part-of-the-read" }] };
  const a = await f.run(values, {
    view: { ...f.view, ...offers },
    read: async () => ({ ...data, ...offers }),
  });
  assert.equal(a.status, "ok");
  assert.equal(a.facts.find((x) => x.metric === "evBb")?.source.ref, hash(data));
  assert.equal(a.facts.find((x) => x.metric === "board")?.source.ref, hash(f.view));
  const b = await f.run(values, { read: async () => data });
  assert.deepEqual(a, b);
});

test("a new source, evaluator, menu, row, reach or strategy invalidates the entire batch", async (t) => {
  const f = await fixture(t),
    raw = supplement(f);
  for (const change of [
    (d: typeof raw) => (d.node.harnessIdentity!.contextId = "3".repeat(64)),
    (d: typeof raw) => (d.node.evaluation!.archiveSha256 = "4".repeat(64)),
    (d: typeof raw) => (d.node.evaluation!.evaluatorSha256 = "5".repeat(64)),
    (d: typeof raw) => Object.assign(d.node.evaluation!, { method: "unverified" }),
    (d: typeof raw) => Object.assign(d.node.lockReference, { sourcePolicySha256: "6".repeat(64) }),
    (d: typeof raw) => d.node.actions.reverse(),
    (d: typeof raw) => (d.node.harnessIdentity!.seat = 1),
    (d: typeof raw) => (d.node.harnessSourceQuality = "not-evaluated"),
    (d: typeof raw) => (d.combo = "QcJc"),
    (d: typeof raw) => (d.jointMass = 0.7),
    (d: typeof raw) => (d.strategy = [0.4, 0.6]),
  ]) {
    const d = structuredClone(raw);
    change(d);
    const read = async () => d;
    const a = await f.run(values, { read });
    assert.equal(a.status, "stale", String(change));
    assert.deepEqual(a.facts, []);
    assert.doesNotMatch((await f.v1(read))!, /1.55 bb|43%/, String(change));
  }
});

test("metric gaps are independent; an unavailable EV or EQ is not zero", async (t) => {
  const f = await fixture(t),
    raw = supplement(f);
  const part = { ...raw, ev: null, actionEv: [null, 1.4] };
  const a = await f.run(values, { read: async () => part });
  assert.equal(a.status, "partial");
  assert.equal(metric(a, "eqPct"), 43);
  assert.equal(metric(a, "evBb"), undefined);
  assert.equal(metric(a, "actionEvDeltaBb"), undefined);
  assert.equal(metric(a, "actionEvBb", undefined, "bet-to:600"), 1.4);
  const b = await f.v1(async () => ({ ...raw, eq: null }));
  assert.match(b!, /过牌 的记录 EV 高 0.5 bb/);
  assert.match(b!, /EQ 未完整核实/);
  assert.doesNotMatch(b!, /EQ 约/);
});

test("changing focus or cancelling before/during/after a read discloses no stale facts", async (t) => {
  const f = await fixture(t);
  let fresh = true;
  const a = await f.run(values, {
    isCurrent: async () => fresh,
    read: async (op, q) => {
      const value = await f.read(op, q);
      fresh = false;
      return value;
    },
  });
  assert.equal(a.status, "stale");
  assert.deepEqual(a.facts, []);
  assert.deepEqual(a.displays, []);
  const b = await f.run(values, { isCurrent: async () => false });
  assert.equal(b.status, "stale");
  assert.equal(f.calls.length, 1);
  const c = await f.run(values, {
    read: async (op, q) => {
      const value = await f.read(op, q);
      f.controller.abort();
      return value;
    },
  });
  assert.equal(c.status, "stale");
  assert.equal(c.gaps[0].reason, "CANCELLED");
  assert.equal((await f.run()).status, "stale");
  assert.equal(f.calls.length, 2);
});

test("permission applies to all reads, including a ready archive and nominally harmless display hints", async (t) => {
  const f = await fixture(t);
  const denied = await f.run(values, {
    ask: { ...f.ask, config: { ...f.ask.config, grant: { read: "dialogue", plans: false } } },
  });
  assert.equal(denied.status, "unavailable");
  assert.deepEqual(denied.facts, []);
  assert.equal((await f.run(values, { policy: null })).status, "unavailable");
  assert.equal((await f.run(values, { policy: valuePolicy("禁止读取 EV 和 EQ") })).status, "unavailable");
  assert.equal((await f.run(values, { policy: valuePolicy("只展示频率") })).status, "unavailable");
  const bad = await f.run({ intent: "strategy.compare", subjects: ["J♠Th", "current"] });
  assert.equal(bad.gaps[0].reason, "BOARD_BLOCKED");
  const conflict = await f.run(values, { ask: { ...f.ask, selection: { seat: 1, combo: "QdJd" } } });
  assert.equal(conflict.gaps[0].reason, "SELECTION_MISMATCH");
  assert.equal(f.calls.length, 0);
  const freq = await f.run({ intent: "strategy.compare" }, { policy: valuePolicy("不要用已有EV") });
  assert.equal(freq.displays.length, 0);
  assert.ok(freq.facts.every((x) => x.unit !== "bb" || ["actionToBb", "potBb"].includes(x.metric)));
  assert.ok(f.calls.every((c) => !(c.input as { includeValues: boolean }).includeValues));
});

test("no tool or calculation for zero mass, unsupported street, invented plan parameters or counterfactual", async (t) => {
  const f = await fixture(t);
  for (const [intent, reason] of [
    ["chance.compare", "CHANCE_NODE_REQUIRED"],
    ["ev.contributions", "TURN_OR_RIVER_REQUIRED"],
    ["counterfactual.preview", "PAIRED_SOLUTION_REQUIRED"],
  ] as const) {
    const a = await f.run({ intent });
    assert.equal(a.gaps[0].reason, reason);
    assert.ok(!a.facts.length);
  }
  const malicious = { intent: "values.compare", studyId: "b".repeat(64), path: [1] } as WorkflowPlan;
  assert.equal((await f.run(malicious)).gaps[0].reason, "INVALID_PLAN");
  assert.equal((await f.run({ ...values, street: "river" })).gaps[0].reason, "DIFFERENT_STREET");
  Object.assign(f.view.facts.combo!, { jointMass: 0, reach: 0 });
  assert.equal((await f.run()).gaps[0].reason, "ZERO_COMBO_REACH");
  assert.doesNotMatch((await f.v1())!, /EQ 约|记录 EV 高/);
  assert.deepEqual(f.calls, []);
});

test("one grouped strategy read, even for swapped cards, overlapping classes and repeated subjects", async (t) => {
  const f = await fixture(t, "比较这手、同牌类和全范围的下注频率");
  const a = await f.run({
    intent: "strategy.compare",
    subjects: ["current", "JdQd", "class", "QJs", "range", "range"],
  });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].op, "range.analyze");
  const q = operations["range.analyze"].parse(f.calls[0].input);
  assert.equal(q.groups.length, 3);
  assert.equal(q.includeValues, false);
  assert.equal(q.sampleLimit, 0);
  assert.equal(a.status, "partial", JSON.stringify(a.gaps));
  assert.equal(metric(a, "frequencyPct", "JdQd", "bet-to:600"), 70);
  assert.equal(metric(a, "frequencyPct", "range", "bet-to:600"), 35);
  assert.equal(metric(a, "frequencyDeltaPp", "JdQd - range", "bet-to:600"), 35);
  assert.equal(metric(a, "archivedLegal", "QJs"), 1);
  assert.equal(metric(a, "actionSizePct"), 50);
  assert.ok(a.gaps.some((g) => g.metric === "QJs.coverage"));
  assert.equal(metric(a, "evBb"), undefined);
  assert.equal(metric(a, "eqPct"), undefined);
  assert.equal((await f.run(values)).status, "unavailable");
  assert.equal(f.calls.length, 1);
  for (const change of ["proof", "query", "group", "quality"]) {
    const changed = await f.run(
      { intent: "strategy.compare", subjects: ["current", "class", "range"] },
      {
        read: async (op, input) => {
          const data = (await f.read(op, input)) as {
            proof: { identity: { contextId: string }; querySha256: string; sourceQuality: string };
            groups: { id: string }[];
          };
          if (change === "proof") data.proof.identity.contextId = "c".repeat(64);
          if (change === "query") data.proof.querySha256 = "a".repeat(64);
          if (change === "group") data.groups.reverse();
          if (change === "quality") data.proof.sourceQuality = "met";
          return data;
        },
      },
    );
    assert.equal(changed.status, "stale", change);
    assert.equal(changed.facts.length, 0);
  }
});

test("the actual-action mixture must recover group EV and a single row must agree on both action denominators", async (t) => {
  const f = await fixture(t, "比较当前组合与全范围的 EV 和 EQ");
  const p = { ...values, subjects: ["current", "range"] };
  const ok = await f.run(p);
  assert.equal(ok.status, "ok", JSON.stringify(ok.gaps));
  assert.equal(metric(ok, "evBb", "range"), 1.2);
  for (const change of ["mix", "selected", "range"]) {
    const bad = await f.run(p, {
      read: async (op, input) => {
        const data = structuredClone(await f.read(op, input)) as {
          groups: {
            evBb: { value: number };
            actions: {
              fixedActionEvBb: { value: number };
              observedRangeContribution: { value: number };
            }[];
          }[];
        };
        if (change === "mix") data.groups[1].evBb.value += 0.2;
        if (change === "selected") data.groups[0].actions[0].fixedActionEvBb.value -= 0.2;
        if (change === "range") data.groups[0].actions[0].observedRangeContribution.value = 0.5;
        return data;
      },
    });
    assert.equal(bad.status, "stale", change);
    assert.deepEqual(bad.facts, []);
  }
});

test("fixed-policy equity-only requests never trigger subtree EV, including reader errors and optional language", async (t) => {
  const f = await fixture(t, "这手权益是多少？禁止读取EV");
  policySource(f.view);
  const ops: string[] = [];
  const unavailable = async (op: string) => {
    ops.push(op);
    throw Object.assign(Error("private transport details"), { code: "POLICY_EQUITY_UNAVAILABLE" });
  };
  const a = await f.run(values, { read: unavailable });
  assert.deepEqual(ops, ["range.equity"]);
  assert.deepEqual(a.gaps, [{ metric: "range.equity", reason: "POLICY_EQUITY_UNAVAILABLE" }]);
  assert.doesNotMatch(JSON.stringify(a), /transport/);
  await f.run(values, { policy: valuePolicy("只查缓存的权益"), read: unavailable });
  await f.run(values, { policy: valuePolicy("必要时查权益"), read: unavailable });
  assert.deepEqual(ops, ["range.equity"]);
});

test("timeout never retries a failed evaluator or issues an unrelated query", async (t) => {
  const f = await fixture(t);
  policySource(f.view);
  let count = 0;
  const result = await f.run(values, {
    read: async () => {
      count++;
      throw Object.assign(Error(), { code: "POLICY_VALUE_WAIT_EXPIRED" });
    },
  });
  assert.equal(count, 1);
  assert.ok(result.gaps.some((g) => g.reason === "POLICY_VALUE_WAIT_EXPIRED"));
  assert.equal(metric(result, "evBb"), undefined);
  assert.equal(metric(result, "eqPct"), undefined);
});

test("policy view with no value capability and stale focus are never promoted to ready", async (t) => {
  const f = await fixture(t);
  policySource(f.view);
  f.view.node.harnessIdentity!.valueAvailability = "absent";
  assert.equal((await f.run()).status, "unavailable");
  f.view.focus.path = [1];
  assert.equal((await f.run()).status, "stale");
  assert.equal(f.calls.length, 0);
});

test("a leading cache-only restriction is not lost before the metric", () => {
  for (const q of [
    "只读缓存，给我 EV 和 EQ",
    "Only cached values. What is the EV?",
    "不要重新计算。看这手权益",
  ]) {
    const p = valuePolicy(q);
    assert.equal(p.ev.access, "existing", q);
    assert.equal(p.eq.access, "existing", q);
  }
  assert.equal(valuePolicy("EV，别重算。").eq.access, "on-demand");
});

test("only an enforced cache qualifier can lead to v1 stored reads, and a dialogue grant cannot", async (t) => {
  const f = await fixture(t, "仅用已有结果，当前组合的行动 EV 和权益分别是多少？");
  assert.equal(f.policy.ev.access, "existing");
  assert.equal(f.policy.eq.access, "existing");
  const normal = valuePolicy(question);
  assert.equal(await codeCoach(f.ask, f.view, f.view.revision, normal, f.read), undefined);
  assert.equal(f.calls.length, 0);
  assert.match((await f.v1())!, /组合 EV 1.2 bb.*EQ 约 48%/s);
  assert.equal(f.calls.length, 1);
  f.ask.config.grant = { read: "dialogue", plans: false };
  assert.equal(await f.v1(), undefined);
  assert.equal(f.calls.length, 1);
  const no = await fixture(t, "不要读取档案，只讲权益分布的理论");
  policySource(no.view);
  assert.equal((await no.run({ intent: "equity.distribution" })).status, "unavailable");
  assert.equal(no.calls.length, 0);
});

test("a mixed EV inconsistent with its physical row is rejected; a group need not satisfy that identity", async (t) => {
  const f = await fixture(t),
    bad = supplement(f);
  bad.ev = 9;
  const read = async () => bad;
  assert.equal((await f.run(values, { read })).status, "stale");
  assert.doesNotMatch((await f.v1(read))!, /9 bb|43%/);
  const denied = await f.run({ ...values, action: "bet-to:2300" }, { read });
  assert.equal(denied.gaps[0].reason, "ACTION_NOT_IN_MENU");
});

test("the independent distribution is a full-range histogram and weighted x-axis, not the requested hand's curve", async (t) => {
  const f = await fixture(t, "看全范围权益分布");
  policySource(f.view);
  const id = f.view.node.harnessIdentity!;
  const reply = {
    version: id.version,
    kind: "reached-equity-only",
    identity: id,
    evaluation: {
      method: "fixed-reached-equity-native/1",
      archiveSha256: id.studyId,
      evaluatorSha256: "c".repeat(64),
      cacheHit: false,
      estimatedBytes: 0,
    },
    coverage: {
      targetLegalRows: 1176,
      targetAbsentLegalRows: 1174,
      targetArchivedRows: 2,
      positiveRows: 2,
      jointMass: 10,
      observedRangeJointMass: 10,
      knownJointMass: 10,
    },
    equity: { state: "ready", value: 0.65 },
    distribution: {
      decileShares: [0, 0, 0.25, 0, 0, 0, 0, 0, 0.75, 0],
      equityAtRangePercentile: { p10: 0.2, p25: 0.2, p50: 0.8, p75: 0.8, p90: 0.8 },
      hands: [],
    },
    note: "synthetic",
  };
  const p: WorkflowPlan = { intent: "equity.distribution", subjects: ["range"] };
  let recorded: unknown;
  const read = async (op: string, query: unknown) => {
    assert.equal(op, "range.equity");
    recorded = { ...reply, query };
    return { ...reply, query };
  };
  const a = await f.run(p, { read });
  assert.equal(a.status, "ok");
  assert.equal(metric(a, "eqPct"), 65);
  assert.equal(metric(a, "equityPercentilePct", "range", "p50"), 80);
  assert.equal(metric(a, "equityBinSharePct", "range", "EQ [80,90)"), 75);
  const trace = evidenceTrace(f.ask.turn);
  const ctx = { ...f.ctx, scopeKey: f.ask.turn };
  const query = (recorded as { query: unknown }).query;
  trace.record("view.current", Date.now(), { ok: true, data: f.view },
    bindEvidence("view.current", {}, f.view), f.view.revision);
  assert.equal(await equitySnapshot(ctx, recorded, trace.snapshot()), undefined);
  trace.record("range.equity", Date.now(), { ok: true, data: recorded },
    bindEvidence("range.equity", query, recorded), f.view.revision);
  const lesson = await equitySnapshot(ctx, recorded, trace.snapshot());
  assert.ok(lesson);
  const curve = lessonProjection(lesson).cards[0];
  assert.equal(curve.canOpen, false);
  assert.equal(curve.rows.find(r => r.percentile === 50)?.display, "80%");
  const [saved] = savedTurns([{
    id: 1, question: f.ask.question, source: "archive", snapshot: "", location: "", steps: [],
    outcome: { context: "", answer: "中位数 80%", trace: trace.snapshot(), lesson },
  }]);
  const restored = savedTurn.parse(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(restore(restored, 2).outcome?.lesson, restored.lesson);
  assert.ok(restored.lesson);
  restored.lesson.revision = randomUUID();
  assert.equal(restore(restored, 3).outcome?.lesson, undefined);
  assert.equal(await equitySnapshot({ ...ctx, view: { ...f.view, revision: randomUUID() } }, recorded, trace.snapshot()), undefined);
  assert.equal(await equitySnapshot({ ...ctx, scopeKey: randomUUID() }, recorded, trace.snapshot()), undefined);
  assert.equal(await equitySnapshot({ ...ctx, isCurrent: async () => false }, recorded, trace.snapshot()), undefined);
  assert.equal(f.calls.length, 0);
  reply.distribution.decileShares[0] = 0.05;
  assert.equal(await equitySnapshot(ctx, recorded, trace.snapshot()), undefined);
  assert.equal((await f.run(p, { read })).status, "stale");
  reply.distribution.decileShares[0] = 0;
  reply.coverage.knownJointMass = 9;
  assert.equal((await f.run(p, { read })).status, "stale");
});

test("two independent EQ receipts must share the same evaluator and observed range mass", async (t) => {
  const f = await fixture(t, "比较这手和全范围权益，不要读取 EV");
  policySource(f.view);
  const id = f.view.node.harnessIdentity!;
  const plan = { ...values, subjects: ["current", "range"] };
  for (const fault of ["none", "evaluator", "mass"]) {
    let count = 0;
    const result = await f.run(plan, {
      read: async (op, query) => {
        assert.equal(op, "range.equity");
        const group = count++ === 1;
        const total = group && fault === "mass" ? 3 : 2;
        const mass = group ? total : 1;
        return {
          version: id.version,
          kind: "reached-equity-only",
          identity: id,
          query,
          evaluation: {
            method: "fixed-reached-equity-native/1",
            archiveSha256: id.studyId,
            evaluatorSha256: (group && fault === "evaluator" ? "d" : "c").repeat(64),
            cacheHit: group,
            estimatedBytes: 0,
          },
          coverage: {
            targetLegalRows: group ? 1176 : 1,
            targetAbsentLegalRows: group ? 1174 : 0,
            targetArchivedRows: group ? 2 : 1,
            positiveRows: group ? 2 : 1,
            jointMass: mass,
            observedRangeJointMass: total,
            knownJointMass: mass,
          },
          equity: { state: "ready", value: group ? 0.5 : 0.25 },
          note: "synthetic",
        };
      },
    });
    assert.equal(count, 2);
    if (fault === "none") {
      assert.equal(result.status, "ok");
      assert.equal(metric(result, "eqDeltaPp"), -25);
      const range = result.facts.find((f) => f.metric === "eqPct" && f.subject === "range")!;
      assert.ok(
        result.facts.find((f) => f.metric === "eqDeltaPp")!.source.path.includes(range.source.ref!),
      );
    } else {
      assert.equal(result.status, "stale");
      assert.deepEqual(result.facts, []);
    }
  }
});

test("lineage is scoped to the original prefix, denominator and seat, with no automatic value read", async (t) => {
  const f = await fixture(t, "当前行动线到达率是多少？");
  const p: WorkflowPlan = { intent: "line.explain" };
  const a = await f.run(p);
  assert.equal(a.status, "ok", JSON.stringify(a.gaps));
  assert.equal(metric(a, "actionLineReachPct"), 100);
  assert.equal(metric(a, "sharePct"), 50);
  assert.equal(f.calls.length, 1);
  const q = operations["range.lineage"].parse(f.calls[0].input);
  assert.equal(q.includeActionReach, true);
  assert.equal(q.includeValues, false);
  const b = await f.run(p, {
    read: async (op, input) => {
      const r = (await f.read(op, input)) as { actionLine: { denominator: number } };
      r.actionLine.denominator *= 2;
      return r;
    },
  });
  assert.deepEqual(b.facts, []);
  assert.equal(b.status, "stale");
});

test("chance uses physical probabilities and action keys even on reordered child menus", async (t) => {
  const f = await fixture(t, "转牌 As 和 3c 下注率分别是多少？");
  const { node, facts } = f.view;
  const id = node.harnessIdentity!;
  const parent = { kind: "chance", actor: null, actions: [], frequencies: null };
  Object.assign(node, parent);
  Object.assign(facts, parent);
  Object.assign(id, { kind: "chance", actor: null, actions: [] });
  delete f.view.focus.combo;
  delete f.ask.focus!.combo;
  delete f.view.facts.combo;
  const cards = [..."23456789TJQKA"]
    .flatMap((r) => [..."cdhs"].map((s) => r + s))
    .filter((c) => !node.board.includes(c))
    .map((card) => ({
      card,
      probability: card === "As" ? 0.25 : card === "3c" ? 0.75 : 0,
      actions: card === "As" ? ["check", "bet-to:600"] : ["bet-to:300", "check"],
      frequencies: card === "As" ? [0.3, 0.7] : [0.1, 0.9],
    }));
  const p: WorkflowPlan = { intent: "chance.compare", subjects: ["As", "3c"] };
  const result = { key: "study-" + node.studyId, path: "", cards };
  const read = async () => ({ node, result });
  const a = await f.run(p, { read });
  assert.equal(a.status, "ok", JSON.stringify(a.gaps));
  assert.equal(metric(a, "weightedFrequencyPct"), 25);
  const conditional = evidenceNotes(a, p);
  assert.match(conditional, /As 后合计下注 70%.*3c 后合计下注 10%/);
  assert.doesNotMatch(conditional, /25%|75%/);
  assert.equal(metric(a, "frequencyDeltaPp"), 60);
  assert.equal(metric(a, "dealProbabilityPct", "As"), 25);
  assert.equal(metric(a, "frequencyPct", "As"), 70);
  const b = await f.run({ ...p, action: "bet-to:600" }, { read });
  assert.equal(metric(b, "weightedFrequencyPct"), undefined);
  assert.ok(b.gaps.some((g) => g.reason === "INCOMPLETE_CHILD_MENU"));
  const only = await f.run(p, {
    read: async () => ({
      node,
      result: {
        ...result,
        coverage: "physical-deals",
        probabilityStatus: "known",
        cards: cards.map(({ card, probability }) => ({ card, probability })),
      },
    }),
  });
  assert.equal(metric(only, "dealProbabilityPct", "As"), 25);
  assert.equal(metric(only, "frequencyPct"), undefined);
  assert.equal(only.displays.length, 0);
  cards[0].card = cards[1].card;
  assert.equal((await f.run(p, { read })).status, "stale");
});

test("contribution EV already includes outcome probability; do not multiply twice or cross identities", async (t) => {
  const f = await fixture(t, "这手 EV 构成是多少？");
  const node = policySource(f.view),
    id = node.harnessIdentity!;
  const board = [...id.board, "2h"];
  Object.assign(node, {
    board,
    reportCapabilities: { contributions: true, chance: true, evBreakdown: true },
  });
  Object.assign(id, { board, rootBoard: board });
  f.view.facts.board = board;
  const combo = f.view.facts.combo!.combo;
  const result = {
    version: "coach-contributions/1",
    key: "study-" + id.studyId,
    path: "",
    physicalPath: [],
    board,
    seat: 0,
    combo,
    actions: id.actions,
    weights: [0.3, 0.7],
    fixed: true,
    parts: [
      { action: 0, outcome: "showdown", probability: 0.3, ev: 0.75 },
      { action: 1, outcome: "opponentFold", probability: 0.6, ev: 2.1 },
      { action: 1, outcome: "showdown", probability: 0.1, ev: -0.5 },
    ],
    nodeEv: 2.35,
    totalEv: 2.35,
  };
  const read = async () => ({ node, result, seat: 0, combo, jointMass: 1, strategy: [0.3, 0.7] });
  const plan: WorkflowPlan = { intent: "ev.contributions" };
  const a = await f.run(plan, { read });
  assert.equal(a.status, "ok", JSON.stringify(a.gaps));
  assert.equal(metric(a, "actionContributionBb", undefined, "bet-to:600"), 1.6);
  assert.equal(metric(a, "totalContributionBb"), 2.35);
  const note = evidenceNotes(a, plan);
  assert.match(note, /摊牌 0\.25 bb.*对手弃牌 2\.1 bb.*贡献合计 2\.35 bb/);
  assert.match(note, /过牌 贡献 0\.75 bb.*下注 6 bb 贡献 1\.6 bb/);
  const missing = { ...a, facts: a.facts.filter((f) => f.source.path !== "result.parts[2].ev") };
  assert.doesNotMatch(evidenceNotes(missing, plan), /按结局拆分/);
  assert.equal(metric(a, "actionEvBb"), undefined);
  result.parts[0].ev = 0.5;
  assert.equal((await f.run(plan, { read })).status, "stale");
  result.parts[0].ev = 0.75;
  result.combo = "QcJc";
  assert.equal((await f.run(plan, { read })).status, "stale");
});

test("a current combo and its acting range cost no read, but requesting raw coverage uses the matrix", async (t) => {
  const f = await fixture(t, "我这手和全范围下注频率相差多少？");
  const p: WorkflowPlan = { intent: "strategy.compare", subjects: ["current", "range"] };
  const a = await f.run(p);
  assert.equal(a.status, "ok");
  assert.equal(metric(a, "frequencyDeltaPp", "JdQd - range", "bet-to:600"), 35);
  assert.equal(metric(a, "jointMass", "range"), undefined);
  assert.ok(a.facts.every((x) => x.source.op === "view.current"));
  assert.equal(f.calls.length, 0);
  const b = await f.run({ ...p, metrics: ["frequency", "coverage"] });
  assert.equal(metric(b, "jointMass", "range"), 2);
  assert.equal(f.calls.length, 1);
});

test(
  "an abort detaches from a shared subscription without waiting for a late worker",
  { timeout: 2000 },
  async (t) => {
    const f = await fixture(t);
    const read = async () => {
      queueMicrotask(() => f.controller.abort());
      return new Promise<unknown>(() => {});
    };
    const a = await f.run(values, { read });
    assert.equal(a.status, "stale");
    assert.equal(a.gaps[0].reason, "CANCELLED");
    assert.equal(a.facts.length, 0);
  },
);
test("revision changed underneath a host read invalidates facts even if the host guard is delayed", async (t) => {
  const f = await fixture(t);
  const a = await f.run(values, {
    read: async (op, input) => {
      const data = await f.read(op, input);
      f.view.revision = randomUUID();
      return data;
    },
  });
  assert.equal(a.status, "stale");
  assert.deepEqual(a.facts, []);
});

test("a future public card cannot borrow current frequencies, and changing a row without a revision is stale", async (t) => {
  const future = await fixture(t, "转牌是 As 的下注频率是多少？");
  const out = await future.run({ intent: "strategy.compare" });
  assert.equal(out.gaps[0].reason, "DIFFERENT_STREET");
  assert.deepEqual(out.facts, []);
  assert.equal(future.calls.length, 0);
  const f = await fixture(t);
  const changed = await f.run(values, {
    read: async (op, input) => {
      const r = await f.read(op, input);
      f.view.facts.combo!.jointMass += 0.1;
      return r;
    },
  });
  assert.equal(changed.status, "stale");
  assert.deepEqual(changed.facts, []);
});
