import { test } from "node:test";
import assert from "node:assert/strict";
import { harnessVersion } from "../../contracts/research-harness.ts";
import { validPresentation } from "../../contracts/research-agent.ts";
import { valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import {
  composeLesson,
  composeWithOptions,
} from "../../runtime/research/workflows/teaching.ts";
import {
  compileLessonPresentation,
  lessonSnapshot,
  openingRequest,
  openingStatus,
} from "../../runtime/research/workflows/presentation.ts";
import {
  actionText,
  geometry,
  position,
  readings,
} from "../../runtime/research/workflows/lesson-evidence.ts";
import {
  example,
  fact,
  fixture,
  registryFixture,
  revision,
  nextRevision,
  requestId,
  scripted,
  slot,
  turn,
  type Material,
} from "./workflow-lesson-fixtures.ts";
import type { WorkflowPlan } from "../../runtime/research/workflows/protocol.ts";
const plan: WorkflowPlan = { intent: "strategy.compare", action: "bet-to:600" };
const only =
  (...lines: string[]) =>
  async () =>
    JSON.stringify({ lines });
const response =
  (fn: (m: Material) => object) => async (_i: string, raw: string) =>
    JSON.stringify(fn(JSON.parse(raw)));
const start = (f: ReturnType<typeof fixture>, generate = scripted) =>
  composeLesson(plan, f.data, f.ctx, generate);

test("actual composer, product classifier, registry and Outcome compile a Chinese lesson", async () => {
  const { done, snapshot } = await example();
  assert.match(done.answer, /70%.*35%.*高 35 个百分点/);
  assert.match(done.answer, /顶对.*后门方片同花/);
  assert.match(done.answer, /0.0002 bb/);
  assert.match(done.answer, /可能的解释.*不能证明原因/s);
  assert.match(done.answer, /严格无差异/);
  assert.match(done.answer, /输入范围/);
  assert.ok(validPresentation(done.presentation!, done.trace, done.visuals));
  assert.deepEqual(
    done.presentation?.plan.blocks.map((b) => b.kind === "evidence" && b.view),
    ["frequency", "ev"],
  );
  assert.deepEqual(
    snapshot.cards.map((c) => c.kind),
    ["frequency", "action-ev", "equity"],
  );
  assert.equal(snapshot.cards[0].rows[1].raw, 35);
  assert.equal(snapshot.cards[0].rows[1].unit, "pct");
  assert.equal(snapshot.cards[2].rows[2].value, 0.485);
  assert.equal(geometry("QhQd", ["Jh", "9d", "2d"])?.made, "口袋超对");
  assert.equal(geometry("As4s", ["Jh", "9d", "4d"])?.made, "底对");
  assert.equal(geometry("8s7s", ["Js", "8d", "4c"])?.made, "中对");
});

test("model controls topic, order and teaching path, never the facts or navigation", async () => {
  const f = fixture();
  const a = await start(f);
  const b = await start(
    f,
    response((m) => ({
      lines: [
        "先看" + slot(m, /的 EV 是/, "对照") + "。",
        slot(m, /同一手牌/, "验证方法") + "。",
      ],
      cards: ["d2", "d1"],
    })),
  );
  assert.match(b.text, /^先看.*2.0103/);
  assert.doesNotMatch(b.text, /后门/);
  assert.deepEqual(
    b.displays.map((d) => d.kind),
    ["action-ev", "frequency"],
  );
  assert.notEqual(a.text, b.text);
  assert.equal(openingRequest(b, 0, false, true), undefined);
  assert.equal(openingRequest(b, 0, true, false), undefined);
  assert.equal(openingRequest(b, 999, true, true), undefined);
  assert.equal(openingRequest(b, 0, true, true)?.input.panel, "strategy");
});

for (const hallucination of [
  "其实这是底对",
  "后门红桃同花",
  "组合比范围更低",
  "一定是纯策略",
  "所有位置都是这样",
  "EV 严格无差异",
  "因此证明是阻断导致",
  "已经完成 Node Lock",
  "已打开工作台",
  "输入范围就是均衡",
  "<script>alert(1)</script>",
  "【s99】",
  "【s1】所以必须弃牌",
]) {
  test("rejects forged claim · " + hallucination, async () => {
    const f = fixture();
    const result = await start(f, only("先看【s1】。", hallucination + "。"));
    assert.ok(!result.text.includes(hallucination));
    assert.match(result.text, /未通过校验/);
    assert.match(result.text, /70%.*35%/);
    assert.ok(result.factIds.includes("bet"));
    assert.ok(!result.supplement);
  });
}

test("model and transport failures keep only the bounded verified subset", async () => {
  for (const raw of [
    "",
    "not json",
    "x".repeat(8000),
    ...[
      { lines: ["【s1】。"], cards: ["d8"] },
      { lines: ["【s1】。"], need: "g1" },
      { lines: ["【s1】。"], cards: ["d1"], op: "view.show" },
      { lines: ["【s1】。"], args: { url: "file:///bad" } },
      { lines: ["【s1】。【s1】。"] },
      { lines: ["接着上个问题，【s1】。"] },
    ].map((x) => JSON.stringify(x)),
  ]) {
    const f = fixture();
    const l = await start(f, async () => raw);
    assert.match(l.text, /未通过校验/);
    assert.doesNotMatch(l.text, /view\.show|file:|not json/);
    assert.equal(l.supplement, undefined);
  }
  const failed = await start(fixture(), async () => {
    throw Error("private failure detail");
  });
  assert.doesNotMatch(failed.text, /private/);
  assert.match(failed.text, /70%/);
});

test("future turn cannot mutate old answer, cards, references or repurpose restored text", async () => {
  const f = fixture();
  const a = await start(f);
  const snap = lessonSnapshot(a)!;
  const before = JSON.stringify([a, snap]);
  f.data.facts[0].value = 0;
  f.view.focus.combo = "AcKd";
  f.view.node.board[0] = "6d";
  f.combo.strategy[1] = 0;
  const second = await example(true);
  assert.match(second.done.answer, /口袋超对.*0.3%.*很少出现/s);
  assert.equal(JSON.stringify([a, lessonSnapshot(a)]), before);
  assert.ok(
    Object.isFrozen(snap) &&
      Object.isFrozen(snap.cards[0].rows[0]) &&
      Object.isFrozen(a.displays),
  );
  assert.equal(lessonSnapshot(structuredClone(a)), undefined);
  assert.equal(openingRequest(structuredClone(a), 0, true, true), undefined);
});

test("history bound by host only, ask config, raw receipt URLs and old answers excluded", async () => {
  const f = fixture();
  f.data.facts[0].source.path = "hidden/DO_NOT_SEND";
  for (const scopeKey of [f.ctx.scopeKey, "foreign"]) {
    let sent = "";
    const result = await composeWithOptions(
      { ...plan, followUp: true },
      f.data,
      f.ctx,
      async (i, s) => {
        sent = i + s;
        const m: Material = JSON.parse(s);
        return JSON.stringify({
          lines: [
            "接着上个问题，" + slot(m, /当前范围/, "对照") + "。",
            slot(m, /换花色/, "验证方法") + "。",
          ],
        });
      },
      { previous: { scopeKey, question: "上次问过如何验证后门" } },
    );
    assert.doesNotMatch(
      sent,
      /DO_NOT_FORWARD|UNVERIFIED_ANSWER|DO_NOT_SEND|synthetic-test-scope|studyId/,
    );
    assert.equal(sent.includes("上次问过"), scopeKey === f.ctx.scopeKey);
    assert.match(result.text, /接着上个问题.*换花色/s);
  }
});

test("current scope checked on both sides of generation, including cancellation and in-place mutation", async () => {
  const f = fixture();
  let calls = 0;
  const count = async () => {
    calls++;
    return "{}";
  };
  for (const data of [
    { ...f.data, scopeKey: "foreign" },
    { ...f.data, status: "stale" as const },
  ]) {
    assert.deepEqual(
      (await composeLesson(plan, data, f.ctx, count)).factIds,
      [],
    );
  }
  f.ctx.isCurrent = async () => false;
  assert.equal((await start(f, count)).factIds.length, 0);
  assert.equal(calls, 0);
  f.ctx.isCurrent = async () => true;
  const moved = await start(f, async () => {
    f.view.revision = nextRevision;
    return '{"lines":["【s1】。"]}';
  });
  assert.deepEqual(moved.factIds, []);
  const c = new AbortController();
  f.ctx.signal = c.signal;
  const cancelled = await start(f, async () => {
    c.abort();
    return "{}";
  });
  assert.match(cancelled.text, /已取消/);
  assert.deepEqual(cancelled.displays, []);
});

test("menu mismatch, foreign seat, invalid selection, duplicate IDs, unit and numeric inconsistencies are rejected", async () => {
  const f = fixture();
  const p = position(f.ctx)!;
  for (const patch of [
    { scopeKey: "other" },
    { value: Number.NaN },
    { value: Infinity },
    { value: 1.4 },
    { value: 0.3 },
    { action: "bet-to:601" },
    { unit: "bb" },
    { subject: "Js9d" },
    { metric: "magic" },
    { subject: "IP" },
    { source: { op: "view.show", path: "v" } },
    { source: { op: "combo.inspect", path: "v", quality: "blocked" } },
    { denominator: "root" },
    { metric: "frequencyPct" },
  ]) {
    const invalid = readings(
      { ...f.data, facts: [{ ...f.data.facts[0], ...patch }] },
      p,
    );
    assert.equal(invalid.length, 0, JSON.stringify(patch));
  }
  assert.equal(
    readings({ ...f.data, facts: [f.data.facts[0], f.data.facts[0]] }, p)
      .length,
    0,
  );
  f.ctx.ask = {
    ...(f.ctx.ask as object),
    selection: { board: ["Ac", "Ad", "As"], seat: 0 },
  };
  assert.equal(position(f.ctx), undefined);
  f.ctx.ask = { turn };
  f.identity.seat = 1;
  assert.equal(position(f.ctx), undefined);
});

test("partial support and rounding never imply purity, dead combo and zero reach block action claims", () => {
  const f = fixture();
  const almost = 1 - 1e-11;
  f.combo.strategy = [1 - almost, almost];
  f.data.facts[0].value = almost;
  f.data.facts[4].value = 1 - almost;
  const p = position(f.ctx)!;
  const rs = readings(f.data, p);
  assert.equal(rs.find((r) => r.id === "bet")?.display, ">99.999%");
  f.data.facts[0].value = 1;
  assert.ok(!readings(f.data, p).some((r) => r.id === "bet"));
  f.node.absoluteReach = 0;
  assert.ok(!readings(f.data, position(f.ctx)!).some((r) => r.action));
  f.node.absoluteReach = 0.4;
  f.combo.blocked = true;
  assert.ok(
    !readings(f.data, position(f.ctx)!).some(
      (r) => r.subject === f.focus.combo,
    ),
  );
});

test("EV/eq restrictions cover model material, fallback, snapshots and overflow visuals", async () => {
  const f = fixture("只看频率，不要读 EV 和权益");
  let sent = "";
  const l = await start(f, async (_i, s) => {
    sent = s;
    return '{"lines":["【s1】。"],"cards":["d1"]}';
  });
  assert.doesNotMatch(sent, /2.0103|0.485|行动 EV|权益分布/);
  assert.doesNotMatch(l.text, /EV|权益/);
  assert.equal(lessonSnapshot(l)?.cards.length, 1);
  const { registry, trace, visuals } = registryFixture(f);
  assert.deepEqual(
    compileLessonPresentation(l, registry, trace, visuals).visuals,
    [],
  );
  const no = fixture("不要图表，只讲频率");
  assert.equal((await start(no, only("【s1】。"))).displays.length, 0);
});

test("supplement is a single host-owned legal analysis of a concrete gap, no implicit reads or retry", async () => {
  const f = fixture("继续看这手过牌和下注的 EV");
  f.data.status = "partial";
  f.data.gaps = [{ metric: "actionEv", reason: "not-read" }];
  f.data.facts = f.data.facts.filter((r) => r.unit !== "bb");
  let calls = 0;
  f.ctx.read = async () => {
    calls++;
    return {};
  };
  const choose = response((m) => ({
    lines: ["【s1】。"],
    need: m.gaps[0]?.id ?? null,
  }));
  const first = await start(f, choose);
  assert.deepEqual(first.supplement, {
    intent: "values.compare",
    subjects: ["QdJd"],
    metrics: ["actionEv"],
  });
  assert.match(first.text, /证据还不全/);
  const second = await composeWithOptions(plan, f.data, f.ctx, choose, {
    allowSupplement: false,
  });
  assert.equal(second.supplement, undefined);
  assert.match(second.text, /70%/);
  for (const reason of [
    "denied",
    "budget",
    "failed",
    "not available",
    "missing;view.show",
  ]) {
    f.data.gaps[0].reason = reason;
    assert.equal((await start(f, choose)).supplement, undefined);
  }
  f.data.gaps[0].reason = "deferred";
  f.ctx.policy = valuePolicy("只看频率");
  assert.equal((await start(f, choose)).supplement, undefined);
  assert.equal(calls, 0);
});

test("a preview cannot create a lock result, even with an apparent target or a matching-game reference", async () => {
  const f = fixture();
  f.data.facts.push(
    fact("fake", "lockedEv", "range", 9, "bb", undefined, "node.compare"),
  );
  f.ctx.view = {
    ...f.view,
    node: {
      ...f.node,
      mode: "response",
      metricFacts: { quality: { lock: { targetCount: 1 } } },
    },
  };
  const lesson = await composeLesson(
    { intent: "counterfactual.preview" },
    f.data,
    f.ctx,
    only("【s1】。"),
  );
  assert.match(lesson.text, /没有可核验的 Node Lock/);
  assert.doesNotMatch(lesson.text, /重解记录为|9 bb/);
  assert.ok(!lesson.factIds.includes("fake"));
});

test("only a same-path single aggregate lock with matching archived outcome may be described", async () => {
  const f = fixture();
  const target = {
    path: [],
    kind: "aggregate",
    action: "bet-to:600",
    reference: 0.28,
    target: 0.36,
    onReference: 0.35,
    achieved: 0.35,
    targetDeltaPp: 8,
    targetErrorPp: -1,
    strategyDeltaPp: 7,
    reweightingDeltaPp: 0,
    actualDeltaPp: 7,
  };
  const quality = {
    scope: "complete-subtree",
    mode: "response",
    rootPotBb: 12,
    scoreBasis: "physical",
    archiveAudited: true,
    targetMet: true,
    targetCbb: null,
    halfNashConvCbb: null,
    halfNashConvBb: null,
    halfNashConvPctRootPot: null,
    meaning: "model-scope-not-local-ev-error-bound",
    lock: {
      targetCount: 1,
      targets: [target],
      restrictedPctRootPot: 0.2,
      unlockedPctRootPot: 0.4,
      unlockedMeaning: "same-derived-strategy-reevaluated-without-constraint",
    },
  };
  const actions = f.node.actions.map((action, index) => ({
    index,
    action,
    amountBasis: "not-encoded",
    toCbb: null,
    toBb: null,
    rangeFrequency: f.node.frequencies[index],
  }));
  f.ctx.view = {
    ...f.view,
    node: {
      ...f.node,
      harnessIdentity: { ...f.identity, scope: "complete-subtree" },
      mode: "response",
      source: { referenceStudyId: "f".repeat(64), referenceRoot: [] },
      metricFacts: { version: 1, quality, actions },
    },
  };
  const task: WorkflowPlan = { intent: "counterfactual.preview" };
  const ok = await composeLesson(task, f.data, f.ctx, only("【s1】。"));
  assert.match(ok.text, /原为 28%.*目标 36%.*重解记录为 35%/);
  assert.deepEqual(ok.factIds, ["range"]);
  target.achieved = 0.9;
  assert.match(
    (await composeLesson(task, f.data, f.ctx, only("【s1】。"))).text,
    /没有可核验/,
  );
});

test("raise-to labels require verified street commitments and use pot after calling", () => {
  const f = fixture();
  const p = position(f.ctx)!;
  p.actor = 1;
  p.actions = ["call", "raise-to:1800"];
  p.pot = 18;
  assert.equal(actionText(p, p.actions[1]), "加注到 18 bb");
  p.ledger = {
    version: 1,
    status: "verified",
    potBb: 18,
    actor: 1,
    streetCommitmentsBb: [6, 0],
    cumulativeStudyCommitmentsBb: null,
    remainingStacksBb: null,
    effectiveRemainingBb: null,
    currentRemainingStackToPot: null,
    streetStartSpr: null,
    outstandingBb: 6,
    callCostBb: 6,
    history: [],
    basis: "study-relative-commitments; actual-node-menu; no-new-solve",
    actions: p.actions.map((action, index) => ({
      action,
      index,
      toBb: 18,
      addedBb: 18,
      increaseAboveCallBb: 12,
      relativePotFraction: 0.5,
      relativePotBasis: "pot-after-call",
      allIn: false,
    })),
  };
  assert.equal(
    actionText(p, p.actions[1]),
    "加注到 18 bb（加额为跟注后底池的 50%）",
  );
  p.ledger.actions[1].relativePotFraction = 0.75;
  assert.equal(actionText(p, p.actions[1]), "加注到 18 bb");
});

test("no cross-window, tampered, unbound or wrong receipt visual, no forged display target", async () => {
  const f = fixture();
  const lesson = await start(f);
  const { registry, trace, visuals } = registryFixture(f);
  const compile = () =>
    compileLessonPresentation(lesson, registry, trace, visuals);
  assert.equal(compile().visuals.length, 1);
  assert.equal(
    compileLessonPresentation(lesson, registry, trace, structuredClone(visuals))
      .visuals.length,
    0,
  );
  assert.equal(
    compileLessonPresentation(
      lesson,
      registry,
      { ...trace, turn: requestId },
      visuals,
    ).visuals.length,
    0,
  );
  trace.events[0].receiptSha256 = "f".repeat(64);
  assert.equal(compile().visuals.length, 0);
  trace.events[0].receiptSha256 = "e".repeat(64);
  visuals[0].kind === "strategy" && visuals[0].board.splice(0, 1, "As");
  assert.equal(compile().visuals.length, 0);
  for (const d of f.data.displays)
    d.target = { panel: "strategy", url: "https://invalid.test" };
  const invalid = await start(f, only("【s1】。"));
  assert.deepEqual(invalid.displays, []);
});

test("real contract validates ACK plus independent revised position, not status shown", async () => {
  const f = fixture();
  const l = await start(f);
  const req = openingRequest(l, 0, true, true)!;
  const ack = {
    version: harnessVersion,
    requestId,
    turn,
    viewRevision: revision,
    target: req.proof,
    actual: req.proof,
    status: "rendered",
  };
  const fresh = { ...f.view, revision: nextRevision };
  assert.equal(openingStatus(req, requestId, ack, fresh), "rendered");
  const updated = { ...ack, viewRevision: nextRevision };
  for (const [hand, state] of [["QJs","rendered"],["QJo","stale"],["AA","stale"]]) {
    const workbench = { ...fresh, focus: { ...f.focus, combo: "JdQd", hand } };
    assert.equal(openingStatus(req, requestId, updated, workbench, revision), state);
  }
  assert.equal(openingStatus(req, requestId, ack, fresh, revision), "stale");
  assert.equal(openingStatus(req, requestId, updated, fresh, nextRevision), "stale");
  assert.equal(
    openingStatus(req, requestId, { status: "shown" }, fresh),
    "failed",
  );
  assert.equal(openingStatus(req, requestId, ack, null), "failed");
  assert.equal(openingStatus(req, requestId, ack, f.view), "stale");
  assert.equal(openingStatus(req, nextRevision, ack, fresh), "stale");
  assert.equal(
    openingStatus(req, requestId, { ...ack, turn: nextRevision }, fresh),
    "stale",
  );
  assert.equal(
    openingStatus(
      req,
      requestId,
      { ...ack, viewRevision: nextRevision },
      fresh,
    ),
    "stale",
  );
  assert.equal(
    openingStatus(req, requestId, ack, {
      ...fresh,
      focus: { ...f.focus, combo: "AsKd" },
    }),
    "stale",
  );
  assert.equal(
    openingStatus(
      req,
      requestId,
      { ...ack, actual: { ...req.proof, panel: "ev" } },
      fresh,
    ),
    "failed",
  );
  assert.equal(
    openingStatus(
      req,
      requestId,
      { ...ack, status: "cancelled", actual: null },
      null,
    ),
    "cancelled",
  );
});

test("product observation, real viewEvidence and study ledger on the existing synthetic archive", async () => {
  const { syntheticStudy, focus } = await import("./local-harness-fixture.ts");
  const { observations } = await import("../../runtime/research/observe.ts");
  const { viewEvidence } = await import("../../runtime/research/context.ts");
  const { host, reads } = syntheticStudy();
  const reader = viewEvidence(
    observations(host as unknown as Parameters<typeof observations>[0]),
  );
  for (const facing of [false, true]) {
    const here = {
      ...focus,
      path: facing ? [1] : [],
      seat: facing ? (1 as const) : (0 as const),
    };
    const view = { ...(await reader(here)), focus: here, revision };
    const f = fixture("只看频率");
    f.ctx.ask = { focus: here, turn };
    f.ctx.view = view;
    const index = facing ? 2 : 1;
    const action = view.node.actions[index];
    const row = view.facts.combo;
    assert.ok(row?.strategy && view.node.frequencies);
    f.data.facts = [
      fact(
        "bet",
        "comboFrequency",
        here.combo!,
        row.strategy[index],
        "fraction",
        action,
        "view.current",
        "facts.combo.strategy",
      ),
      fact(
        "range",
        "rangeFrequency",
        "range",
        view.node.frequencies[index],
        "fraction",
        action,
        "view.current",
        "node.frequencies",
      ),
    ];
    f.data.displays = f.data.displays.slice(0, 1);
    const result = await start(
      f,
      response((m) => ({
        lines: [slot(m, /当前范围/, "对照") + "。"],
        cards: ["d1"],
      })),
    );
    assert.match(
      result.text,
      facing ? /加注到 18 bb.*跟注后底池的 50%.*15%/s : /底池的 50%.*70%.*35%/s,
    );
    assert.equal(result.displays.length, 1);
    assert.ok(openingRequest(result, 0, true, true));
  }
  assert.equal(reads.length, 2);
  assert.ok(reads.every((r) => !r.includeValues));
});

test("percentiles reject contradictory order, decile mass, unrecognized points and mixed source paths", () => {
  const f = fixture();
  const p = position(f.ctx)!;
  const q = f.data.facts.find((r) => r.id === "p50")!;
  q.value = 0.85;
  assert.ok(readings(f.data, p).every((r) => r.measure !== "quantile"));
  q.value = 0.5;
  for (const path of [
    "distribution.decileShares.5",
    "distribution.equityAtRangePercentile.p25",
  ]) {
    q.source.path = path;
    assert.ok(!readings(f.data, p).some((r) => r.id === "p50"));
  }
  q.source.path = "distribution.equityAtRangePercentile.p12";
  q.metric = "eq.p12";
  assert.ok(!readings(f.data, p).some((r) => r.id === "p50"));
});
test("a chance card stays at a physical deal node and never invents a strategy from the menu", async () => {
  const f = fixture();
  const identity = { ...f.identity, kind: "chance", actor: null, actions: [] };
  const focus = {
    studyId: f.focus.studyId,
    seat: 0,
    path: [],
    panel: "report",
  };
  f.ctx.ask = { turn, focus };
  f.ctx.view = {
    revision,
    focus,
    node: {
      ...f.node,
      actor: null,
      actions: [],
      frequencies: null,
      harnessIdentity: identity,
    },
  };
  f.data.facts = ["As", "2h", "Js"].map((c, i) =>
    fact(
      c,
      "dealProbability",
      c,
      [0.02, 0.015, 0.1][i],
      "fraction",
      undefined,
      "chance.report",
      "cards.probability",
    ),
  );
  f.data.displays = [{ kind: "chance", factIds: ["As", "2h"] }];
  const result = await composeLesson(
    { intent: "chance.compare" },
    f.data,
    f.ctx,
    response((m) => ({
      lines: [slot(m, /发到/, "对照") + "。"],
      cards: ["d1"],
    })),
  );
  assert.match(result.text, /As.*2%.*2h.*1.5%.*0.5 个百分点/);
  assert.doesNotMatch(result.text, /已打开|Js|下注/);
  assert.deepEqual(openingRequest(result, 0, true, true)?.input, {
    studyId: focus.studyId,
    path: [],
    panel: "report",
  });
});
test("contributions are a separate weighted quantity, disallowed on the flop and for the wrong operation", async () => {
  const f = fixture();
  f.data.facts = [
    fact(
      "part",
      "contribution.showdown",
      "QdJd",
      -0.805,
      "bb",
      "check",
      "combo.contributions",
      "parts.showdown",
    ),
  ];
  f.data.displays = [{ kind: "contributions", factIds: ["part"] }];
  assert.equal(readings(f.data, position(f.ctx)!).length, 0);
  const board = [...f.node.board, "7c"];
  f.ctx.view = {
    ...f.view,
    node: {
      ...f.node,
      board,
      harnessIdentity: { ...f.identity, board, rootBoard: board },
    },
  };
  const result = await composeLesson(
    { intent: "ev.contributions" },
    f.data,
    f.ctx,
    response((m) => ({
      lines: [
        slot(m, /摊牌/, "观测") + "。",
        slot(m, /出现机会/, "阅读口径") + "。",
      ],
      cards: ["d1"],
    })),
  );
  assert.match(result.text, /摊牌的 EV 贡献.*-0.805 bb.*不能把这笔贡献/s);
  assert.equal(openingRequest(result, 0, true, true)?.input.panel, "ev");
  f.data.facts[0].source.op = "node.inspect";
  assert.equal(readings(f.data, position(f.ctx)!).length, 0);
});

test("reversing the numbers, equal values and unrounded tiny percentages have different meanings", async () => {
  for (const [rate, pattern] of [
    [0.12, /12%.*35%.*低 23 个百分点/],
    [0.35, /在这份记录里读数相同/],
    [0.99999999, />99.999%.*35%.*高/],
  ] as const) {
    const f = fixture();
    f.data.facts[0].value = rate;
    f.data.facts[4].value = 1 - rate;
    f.combo.strategy = [1 - rate, rate];
    const result = await start(
      f,
      response((m) => ({ lines: [slot(m, /当前范围/, "对照") + "。"] })),
    );
    assert.match(result.text, pattern);
    assert.doesNotMatch(result.text, /纯策略|只走|严格相等|已证明/);
  }
});
test("pure action descriptions need every legal action and exact zero support elsewhere", async () => {
  const f = fixture();
  f.combo.strategy = [0, 1];
  f.data.facts[0].value = 1;
  f.data.facts[4].value = 0;
  let captured: Material | undefined;
  const inspect = response((m) => {
    captured = m;
    return { lines: ["【s1】。"] };
  });
  await start(f, inspect);
  assert.ok(
    captured!.claims.some((c) => c.phrase.includes("其余行动的记录频率都是零")),
  );
  f.data.facts = f.data.facts.filter((r) => r.id !== "check");
  await start(f, inspect);
  assert.ok(!captured!.claims.some((c) => c.phrase.includes("只走")));
});
test("fallback addresses hand strength even when model makes an unsupported qualitative claim", async () => {
  const l = await start(fixture(), only("这是底对，已经是纯下注。"));
  assert.match(l.text, /顶对.*后门方片同花/s);
  assert.doesNotMatch(l.text, /底对|纯下注/);
});
test("missing view reach still carries the authenticated low-reach qualifier and reference", async () => {
  const f = fixture();
  f.ctx.view = {
    ...f.view,
    node: {
      ...f.node,
      absoluteReach: undefined,
      harnessSourceQuality: "not-evaluated",
    },
  };
  f.data.facts.push(
    fact(
      "reach",
      "absoluteReach",
      "node",
      0.0007,
      "fraction",
      undefined,
      "node.inspect",
    ),
  );
  const l = await start(f, only("【s1】。"));
  assert.match(l.text, /0.07%.*别把局部频率外推.*没有全局精度评估/s);
  assert.ok(l.factIds.includes("reach"));
});
test("registry retains neither a modified non-selected field nor an unrelated automatic overflow", async () => {
  const f = fixture();
  const lesson = await start(f);
  const { registry, trace, visuals } = registryFixture(f);
  const v = visuals[0];
  assert.equal(v.kind, "strategy");
  assert.ok(v.strategy);
  v.strategy[1] = 0.1;
  assert.equal(
    compileLessonPresentation(lesson, registry, trace, visuals).visuals.length,
    0,
  );
});
test("ambiguous bare size and conflict between actual action and incoming denominator are not compared", () => {
  const f = fixture();
  const p = position(f.ctx)!;
  p.actions.push("bet-to:900");
  const candidate = fact(
    "multi",
    "comboFrequency",
    "AsKd",
    0.3,
    "fraction",
    "bet",
  );
  assert.equal(readings({ ...f.data, facts: [candidate] }, p).length, 0);
  candidate.action = "bet-to:900";
  assert.equal(readings({ ...f.data, facts: [candidate] }, p).length, 1);
  candidate.denominator = "study-root-including-chance";
  assert.equal(readings({ ...f.data, facts: [candidate] }, p).length, 0);
});

test("a generic combo label cannot bypass blocked cards or switch a decision into a deal", () => {
  const f = fixture();
  f.focus.combo = "JsJd";
  f.combo.combo = f.focus.combo;
  f.data.facts = [
    fact("dead", "strategy", "combo", 0.7, "fraction", "bet-to:600"),
    fact(
      "child",
      "probability",
      "As",
      0.03,
      "fraction",
      undefined,
      "chance.report",
    ),
  ];
  assert.deepEqual(readings(f.data, position(f.ctx)!), []);
});
test("a mismatched readback board is stale even when the ACK claims success", async () => {
  const f = fixture();
  const lesson = await start(f);
  const request = openingRequest(lesson, 0, true, true)!;
  const ack = {
    version: harnessVersion,
    requestId,
    turn,
    viewRevision: revision,
    target: request.proof,
    actual: request.proof,
    status: "rendered",
  };
  assert.equal(
    openingStatus(request, requestId, ack, {
      ...f.view,
      revision: nextRevision,
      node: { ...f.node, board: ["Ks", "8d", "4c"] },
    }),
    "stale",
  );
});
