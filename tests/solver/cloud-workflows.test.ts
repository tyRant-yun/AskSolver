import { routeResearch, turnBudget } from "../../runtime/research/turn-budget.ts";
import { DisplayedActions } from "../../runtime/analysis/displayed-actions.ts";
import type { StudyNode } from "../../contracts/solver/offline-study.ts";
import { bindPrevious, withReachHint, type Anchor } from "../../runtime/research/workflows/cloud/context.ts";
import { valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import { readingCombo } from "../../contracts/research-lesson.ts";
import { currentMade, removalComparison } from "../../runtime/research/workflows/cloud/response.ts";
import { panelSources } from "../../runtime/research/workflows/cloud/interpret.ts";
import { explanationScope } from "../../runtime/research/workflows/cloud/claims.ts";
import { heldPct } from "../../runtime/research/deal-claims.ts";
// The model transport alone is replaced with an in-process fixture. The
// shipped research endpoint, policy, reader and evidence projector are real.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { researchActivityEvent } from "../../contracts/research-progress.ts";
import { outcome, askAgent } from "../../contracts/research-agent.ts";
import { lessonProjection, validLesson, sameLessonPosition } from "../../contracts/research-lesson.ts";
import { startRuntime } from "../../runtime/server.ts";
import { focus, studyId, syntheticStudy } from "./local-harness-fixture.ts";
import { sizes } from "../../runtime/research/workflows/compare.ts";
import { compile, Need, proposal } from "../../runtime/research/workflows/cloud/plan.ts";
import { quoted, resolveTargets, targetProblem } from "../../runtime/research/workflows/cloud/targets.ts";
import { observations, reconciled } from "../../runtime/research/workflows/cloud/report.ts";
import { payoffGroups } from "../../src/modules/analysis/lesson/payoffs.ts";
import type { LessonRow } from "../../src/modules/analysis/lesson/model.ts";
import type { Reading } from "../../runtime/research/workflows/lesson-evidence.ts";
import { annotatePayoffs, projections } from "../../runtime/research/workflows/cloud/projections.ts";
import { compose } from "../../runtime/research/workflows/cloud/teach.ts";
import type { Position } from "../../runtime/research/small-model-position.ts";
import type { Analysis, Fact } from "../../runtime/research/workflows/protocol.ts";

const key = "unit_test_no_credential_" + randomUUID();
const config = {
  provider: "deepseek",
  model: "deepseek-v4-flash",
  key,
  reasoning: "high",
  researchMode: "verified",
  maxModelRequests: 5,
  maxToolRounds: 4,
  maxOutputTokens: 8192,
};
const question = "这手和整体的过牌、下注频率有多大差别？";
const strategy = { name: "strategy.compare", subjects: ["current", "range"], metrics: ["frequency"] };
const values = { name: "values.compare", subjects: ["current"], metrics: ["actionEv", "ev", "eq"] };
const plan = (...tasks: unknown[]) => ({ call: "workflow.run", access: "standard", layout: "inline", tasks });
const teach = {
  call: "teach",
  lead: "看这手和整体的选择。",
  chart: "frequency",
  sections: [{ use: ["r1"], explain: "范围频率按到达权重汇总，不能拿平均值代替选中的组合。" }],
};
const until = (content: unknown) =>
  new Response(
    JSON.stringify({
      choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(content) } }],
      usage: { prompt_tokens: 200, completion_tokens: 70, total_tokens: 270 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

async function trial(fn: (ctx: Awaited<ReturnType<typeof create>>) => Promise<void>) {
  const temp = await realpath(tmpdir()),
    directory = await mkdtemp(join(temp, "asksolver-verified-"));
  const real = globalThis.fetch;
  const app = startRuntime({
    directory,
    workspaceId: "cloud-workflow-fixture",
    port: 0,
    disableFixedReference: true,
  });
  async function create() {
    const fixture = syntheticStudy();
    Object.assign(app.service.real.offlineStudies, fixture.host);
    await once(app.server, "listening");
    const a = app.server.address();
    assert.ok(a && typeof a !== "string");
    const origin = "http://127.0.0.1:" + a.port;
    const { token } = (await (
      await real(origin + "/api/analysis/session", { headers: { origin } })
    ).json()) as { token: string };
    const conversation = randomUUID();
    const sent: string[] = [];
    const previews: { request?: number; rows: string[] }[] = [];
    const queue: unknown[] = [];
    globalThis.fetch = async (url, init) => {
      // No provider traffic, including when an assertion or the test fails.
      assert.match(String(url), /^https:\/\/api\.deepseek\.com\/(?:v1\/)?chat\/completions$/);
      const request = JSON.parse(String(init?.body));
      assert.equal(request.response_format.type, "json_object");
      assert.equal(request.tools, undefined);
      assert.ok(request.max_tokens > 2048);
      assert.ok(!String(init?.body).includes(key));
      assert.ok(!String(init?.body).includes(studyId));
      assert.ok(!String(init?.body).includes("RAW_ANSWER"));
      sent.push(request.messages.at(-1).content);
      const r = queue.shift();
      return r instanceof Response ? r : r ? until(r) : new Response("", { status: 500 });
    };
    const ask = async (steps: unknown[], changes: Record<string, unknown> = {}, chat = conversation) => {
      queue.splice(0, queue.length, ...steps);
      sent.length = 0;
      previews.length = 0;
      const q = askAgent.parse({ turn: randomUUID(), question, history: [], focus, config, ...changes });
      const response = await real(origin + "/api/research/agent", {
        method: "POST",
        headers: { "content-type": "application/json", "x-riverline-session": token, origin },
        body: JSON.stringify({ action: "start-turn", conversation: chat, request: q }),
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, 200);
      const events = (await response.text())
        .trim()
        .split("\n")
        .map((e) => JSON.parse(e));
      assert.equal(
        events.some((e) => e.type === "error"),
        false,
        events.find((e) => e.type === "error")?.message,
      );
      assert.equal(
        events.some((e) => e.type === "display"),
        false,
      );
      for (const event of events) {
        if (event.type !== "activity") continue;
        const { activity } = researchActivityEvent.parse(event);
        if ((activity.phase === "model" || activity.phase === "synthesis") && activity.readings) {
          previews.push({ request: activity.request, rows: activity.readings });
        }
      }
      const result = outcome.parse(events.find((e) => e.type === "done")?.result);
      assert.ok(!JSON.stringify(result).includes(key));
      return result;
    };
    return { ask, fixture, sent, previews };
  }
  try {
    await fn(await create());
  } finally {
    globalThis.fetch = real;
    await app.close();
    assert.equal(dirname(directory), temp);
    assert.ok(basename(directory).startsWith("asksolver-verified-"));
    await rm(directory, { recursive: true, force: true, maxRetries: 3 });
  }
}

test("the official model chooses a workflow and an evidence-backed chart, never the values", () =>
  trial(async ({ ask, sent }) => {
    const out = await ask([plan(strategy), teach]);
    assert.equal(sent.length, 2);
    assert.match(out.answer, /30%/);
    assert.match(out.answer, /65%/);
    assert.equal(out.trace?.budget?.status, "complete");
    assert.equal(out.lesson?.layout, "guided");
    assert.ok(out.lesson && validLesson(out.lesson, out.trace));
    assert.equal(lessonProjection(out.lesson).cards[0].kind, "frequency");
    const packet = JSON.parse(sent[1]);
    assert.ok(packet.quantities.length >= 4);
    assert.ok(packet.evidence.every((e: { id: string }) => /^r\d+$/.test(e.id)));
    assert.ok(!sameLessonPosition(out.lesson.focus, { ...focus, combo: "7s6s" }));
    const copy = structuredClone(out.lesson);
    copy.rows[0].receipt = "0".repeat(64);
    assert.equal(validLesson(copy, out.trace), false);
  }));

test("a failed explanation keeps the fixed-action difference without another model call", () =>
  trial(async ({ ask, fixture, sent, previews }) => {
    fixture.state.allowValues = true;
    const out = await ask(
      [plan({ ...values, metrics: ["ev", "eq"] }, strategy), new Response("", { status: 503 }), teach],
      { question: "我这手和全范围分别多常下注？过牌少拿多少？" },
    );
    assert.equal(sent.length, 2);
    assert.equal(out.trace?.budget?.status, "partial");
    assert.match(out.answer, /固定后续策略下/);
    assert.match(out.answer, /两端读数相同/);
    assert.ok(out.lesson && validLesson(out.lesson, out.trace));
    const packet = JSON.parse(sent[1]);
    assert.ok(previews.length > 0);
    for (const { request, rows } of previews) {
      assert.equal(request, 2);
      assert.ok(rows.some((line) => line.includes("固定后续策略下")));
      for (const line of rows) {
        assert.ok(packet.evidence.some((r: { text: string }) => r.text === line));
        assert.ok(!line.includes(key) && !line.includes(studyId));
      }
    }
    // The explanation failed, not the solver. Its validated measurements
    // remain useful for exactly the next turn in the same study.
    const follow = await ask([{ ...plan(values), previous: true }, teach], {
      history: [
        {
          question: "我这手和全范围分别多常下注？过牌少拿多少？",
          answer: "RAW_ANSWER 9753",
          context: out.context,
        },
      ],
      focus: { ...focus, combo: "7s6s" },
      question: "这手和上一手的权益怎么变了？",
    });
    assert.ok(JSON.parse(sent[0]).previous);
    const oldActions = JSON.parse(sent[1]).evidence.find(
      (r: { kind: string }) => r.kind === "previous-actions",
    );
    assert.equal(oldActions.required, false);
    assert.ok(oldActions.text.includes("1.2 bb"));
    assert.ok(!follow.answer.includes("换牌前 Q♦J♦ 在相同节点的固定行动"));
    assert.match(follow.answer, /从 .* 到 /);
    assert.doesNotMatch(follow.answer, /9753/);
    await ask([{ ...plan(strategy), access: "frequency" }, teach], {
      question: "只展示行动频率，不看 EV 和 EQ。",
    });
    assert.equal(previews.length, 0);
    await ask([new Response("", { status: 401 })]);
    assert.equal(previews.length, 0);
  }));

test("a failed study read cannot survive a later provider error as previous evidence", () =>
  trial(async ({ ask, fixture, sent, previews }) => {
    fixture.state.allowValues = false;
    const out = await ask([plan(strategy, values), new Response("", { status: 503 })]);
    assert.equal(out.trace?.budget?.status, "partial");
    assert.equal(previews.length, 0);
    fixture.state.allowValues = true;
    await ask([{ ...plan(values), previous: true }, teach], {
      history: [{ question, answer: "RAW_ANSWER 9753", context: out.context }],
      focus: { ...focus, combo: "7s6s" },
      question: "这手和上一手的权益怎么变了？",
    });
    assert.equal(JSON.parse(sent[0]).previous, null);
  }));

test("one bounded read can obtain action values, duplicate calls stay deduplicated", () =>
  trial(async ({ ask, sent, fixture }) => {
    fixture.state.allowValues = true;
    const step = { ...values, name: "combo.inspect" };
    const out = await ask([plan(strategy), { call: "workflow.read", tasks: [step, step] }, teach], {
      question: "比较这手和范围的策略，再看这手每个动作的价值。",
    });
    assert.equal(sent.length, 3);
    assert.match(out.answer, /1\.2 bb/);
    assert.equal(
      out.trace?.events.filter((e) => e.operation === "combo.inspect" && e.status === "ok").length,
      1,
    );
    assert.ok(JSON.parse(sent[2]).quantities.some((a: unknown[]) => a[1] === "actionEvBb"));
  }));

test("untrusted subjects, prohibited values, chart instructions and forged digits fail closed", () =>
  trial(async ({ ask, fixture, sent }) => {
    const bad = await ask([plan({ ...values, subjects: ["AsAh"] }), teach]);
    assert.equal(bad.trace?.budget?.status, "partial");
    assert.equal(sent.length, 2);
    assert.equal(JSON.parse(sent[1]).repair.issue, "subject");
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    const denied = await ask(
      [
        { ...plan(strategy, values), access: "frequency", layout: "text" },
        {
          call: "teach",
          lead: "已打开 EV 构成。",
          sections: [{ use: ["r1"], explain: "权益 999%，建议直接提交。" }],
        },
      ],
      { question: "不要切换界面，只看这手频率，不读取也不计算 EV 和 EQ。" },
    );
    assert.doesNotMatch(denied.answer, /999|已打开|workflow|JSON/u);
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    assert.equal(denied.proposal, undefined);
    const failure = await ask([new Response("", { status: 401 }), plan(strategy), teach]);
    assert.equal(failure.trace?.budget?.status, "partial");
    assert.ok(failure.answer.includes("凭据"));
    assert.equal(sent.length, 1);
  }));

test("history is not data, and a changed archive fails verification", () =>
  trial(async ({ ask, fixture, sent }) => {
    fixture.state.allowValues = true;
    const first = await ask([plan(values), teach]);
    const history = [{ question, answer: "RAW_ANSWER 9753", context: first.context }];
    const change = {
      history,
      focus: { ...focus, combo: "7s6s" },
      question: "上一手和现在的权益分别是多少？",
    };
    const next = await ask([{ ...plan(values), previous: true }, teach], change);
    assert.ok(JSON.parse(sent[0]).previous);
    assert.match(next.answer, /从 .* 到 /);
    assert.doesNotMatch(next.answer, /9753/);
    await ask([{ ...plan(values), previous: true }, teach], change, randomUUID());
    assert.equal(JSON.parse(sent[0]).previous, null);
    fixture.state.changeContextAfter = fixture.reads.length + 1;
    const changed = await ask([plan(strategy), teach]);
    assert.equal(changed.trace?.budget?.status, "partial");
    assert.equal(changed.lesson, undefined);
    assert.doesNotMatch(changed.answer, /30%|65%/);
  }));

const here = {
  id: {
    kind: "decision",
    board: ["Jh", "9d", "2d", "4d"],
    actions: ["check", "bet-to:132"],
    seat: 0,
    actor: 0,
  },
  view: { potBb: 4, callBb: null },
  focus: { ...focus, combo: "Qh4c", hand: "Q4o" },
} as unknown as Position;
test("alternatives are resolved using the user's actual suits, not model-generated holdings", () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    question: "留在这条线，Q换成方块再对照",
    history: [],
    focus: here.focus,
    config,
  });
  const t = resolveTargets(q.question, here, [{ value: "Qd4c", quote: "Q换成方块" }]);
  assert.deepEqual(t.combos, ["4cQd"]);
  const c = compile(
    { call: "workflow.run", tasks: [{ name: "values.compare", subjects: ["current", "Qd4c"] }] },
    here,
    q,
    t,
    false,
  );
  assert.equal(c.passes.length, 2);
  assert.throws(
    () =>
      compile(
        { call: "workflow.run", tasks: [{ name: "values.compare", subjects: ["Qh4c", "Qc4c"] }] },
        here,
        q,
        t,
        false,
      ),
    Need,
  );
  assert.ok(resolveTargets("比较 Qd4d", here, [{ value: "Qd4d", quote: "Qd4d" }]).invalid);
  assert.ok(resolveTargets(q.question, here, [{ value: "AsAh", quote: "a made up request" }]).invalid);
  assert.deepEqual(resolveTargets(q.question, here).combos, []);
  assert.ok(quoted(q.question, "再对照"));
  assert.ok(!quoted(q.question, "打开工作台"));
  assert.throws(
    () =>
      compile(
        {
          call: "workflow.run",
          tasks: [{ name: "values.compare", subjects: ["current"] }],
          access: "standard",
          layout: "inline",
          panel: "ev",
          openQuote: "打开工作台",
        },
        here,
        q,
        t,
        false,
      ),
    Need,
  );
});

test("numeric conflicts invalidate a comparison, not just its duplicate row", () => {
  const a: Fact = {
    id: "f1",
    metric: "eqPct",
    subject: "Qh4c",
    scopeKey: "s",
    value: 33,
    unit: "pct",
    source: { op: "view.current", path: "row.eq" },
  };
  const data: Analysis = {
    scopeKey: "s",
    status: "ok",
    gaps: [],
    displays: [],
    facts: [a, { ...a, id: "f2", subject: "4cQh" }],
  };
  assert.equal(reconciled(data).facts.length, 1);
  data.facts[1].value = 10;
  assert.throws(() => reconciled(data));
  data.facts = [a];
  const rows = observations(data, here, {
    passes: [{ plan: { intent: "values.compare" }, values: { ev: false, eq: true } }],
    previous: false,
  });
  const composed = compose(
    { call: "teach", lead: "虚构 55%", sections: [{ use: ["r77"], explain: "假数据" }] },
    rows,
    data,
  );
  assert.match(composed.text, /33%/);
  assert.doesNotMatch(composed.text, /55%|假数据/);
  assert.equal(composed.taught, false);
});

test("one contract repair never reruns verified reads, a second failure is final", () =>
  trial(async ({ ask, sent }) => {
    const malformed = { ...teach, sections: [{ use: ["r99"], explain: "没有这条依据。" }] };
    const result = await ask([plan(strategy), malformed, teach]);
    assert.equal(sent.length, 3);
    assert.deepEqual(JSON.parse(sent[2]).evidence, JSON.parse(sent[1]).evidence);
    assert.doesNotMatch(sent[2], /没有这条依据/);
    assert.equal(result.trace?.budget?.toolRounds, 1);
    assert.equal(result.trace?.budget?.status, "complete");
    const invalid = await ask([
      { ...plan(strategy), command: "solve.submit" },
      plan(strategy),
      malformed,
      malformed,
    ]);
    assert.equal(sent.length, 4);
    assert.equal(invalid.trace?.budget?.status, "partial");
    assert.equal(invalid.proposal, undefined);
    assert.doesNotMatch(invalid.answer, /没有这条依据|solve.submit/);
  }));

test("frequency-only cards contain no hidden metric, and a no-chart turn returns no visuals", () =>
  trial(async ({ ask, fixture }) => {
    const a = await ask([{ ...plan(strategy), access: "frequency" }, teach], {
      question: "这手和范围差别大吗？只看策略频率，别查 EV、EQ，也不要切走。",
    });
    assert.ok(a.lesson && validLesson(a.lesson, a.trace));
    assert.ok(a.lesson.rows.every((r) => r.unit !== "bb" && r.percentile == null));
    assert.ok(a.lesson.cards.every((c) => c.kind === "frequency"));
    assert.equal(a.visuals?.length ?? 0, 0);
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    const b = await ask([{ ...plan(strategy), layout: "text" }, teach], {
      question: "只用文字说这手和范围的策略，不要图表。",
    });
    assert.equal(b.lesson, undefined);
    assert.equal(b.presentation, undefined);
  }));

test("navigation proof outranks a chart hint only when valid, and missing evidence stays local", () => {
  const p = { ...here, id: { ...here.id, path: [], studyId } };
  const ref = "d".repeat(64);
  const reach: Fact = {
    id: "r1",
    subject: "range@0",
    metric: "absoluteReachPct",
    value: 0.6,
    unit: "pct",
    denominator: "study-root-including-chance",
    scopeKey: "k",
    source: { op: "range.lineage", ref, path: "steps[0].absoluteReach" },
  };
  const line: Fact = {
    ...reach,
    id: "r2",
    metric: "actionLineReachPct",
    value: 21,
    subject: "range",
    denominator: "conditioned-on-board; 21/100",
    source: { op: "range.lineage", ref, path: "actionLine.probability" },
  };
  const data: Analysis = {
    scopeKey: "k",
    status: "ok",
    gaps: [],
    facts: [reach, line],
    displays: [
      { kind: "lineage", factIds: ["r1", "r2"], target: { panel: "lineage", studyId, path: [], seat: 0 } },
    ],
  };
  const [card] = projections(data, p);
  assert.equal(card.target?.combo, "Qh4c");
  assert.deepEqual(
    card.rows.map((r) => r.raw),
    [0.6, 21],
  );
  assert.match(card.rows[0].label, /含发牌/);
  assert.match(card.rows[1].label, /固定公共牌/);
  const forged = { ...line, denominator: "selected" };
  assert.throws(() => projections({ ...data, facts: [forged] }, p));
});

test("the child response is separate from the selected holding and cannot submit or navigate", () => {
  const a: Fact = {
    id: "a",
    subject: "range",
    metric: "childResponsePct",
    value: 12,
    unit: "pct",
    action: "fold",
    source: { op: "action.response", ref: "a".repeat(64), path: "actualChildRange.recordedFrequencies[0]" },
    scopeKey: "k",
  };
  const b: Fact = {
    ...a,
    id: "b",
    subject: "Qh4c",
    metric: "responsePct",
    value: 14,
    source: { ...a.source, path: "actualSelectedBet.actions[0].shareOfExpectedCompatibleMass" },
  };
  const data: Analysis = { scopeKey: "k", status: "ok", gaps: [], facts: [a, b], displays: [] };
  const [card] = projections(data, here);
  assert.equal(card.target, undefined);
  assert.deepEqual(
    card.rows.map((r) => r.raw),
    [12, 14],
  );
  assert.match(card.rows[0].label, /面对整体/);
  assert.match(card.rows[1].label, /Qh4c/);
  const selected: Fact = {
    ...b,
    id: "d",
    metric: "responseOpponentMass",
    denominator: "opponent-reach-compatible-with-combo",
    value: 3,
    unit: "weight",
    action: "bet-to:132",
    source: { ...b.source, path: "hero.combos[0].compatibleOpponentMass" },
  };
  const whole: Fact = {
    ...selected,
    id: "e",
    metric: "responseJointMass",
    subject: "range",
    denominator: "whole-bet-child-joint-mass",
    value: 5,
    source: { ...b.source, path: "actualChildRange.recordedJointMass" },
  };
  const bet: Fact = {
    ...a,
    id: "f",
    metric: "responseBet",
    value: "bet-to:132",
    action: "bet-to:132",
    unit: "text",
    source: { ...a.source, path: "query.action" },
  };
  const ready = [a, b, selected, whole, bet];
  const [verified] = projections({ ...data, facts: ready }, here);
  assert.deepEqual(
    verified.rows.map((r) => r.detail),
    [
      { kind: "response", mass: 5, subject: "range" },
      { kind: "response", mass: 3, subject: "Qh4c" },
    ],
  );
  assert.throws(() =>
    projections({ ...data, facts: [a, b, bet, { ...selected, source: whole.source }] }, here),
  );
  assert.throws(() => projections({ ...data, facts: [a, b, bet, { ...whole, value: 0 }] }, here));
  assert.throws(() => projections({ ...data, facts: [a, { ...a, id: "c", value: 99 }] }, here));
});
test("invalid cards have a specific explanation and explicit current never becomes a range", () => {
  const blocked = resolveTargets("把 Qd4d 和现在这手比较", here, [{ value: "Qd4d", quote: "Qd4d" }]);
  assert.match(targetProblem(blocked) ?? "", /4d.*公共牌/u);
  assert.match(
    targetProblem(resolveTargets("拿 QdQd 比比", here, [{ value: "QdQd", quote: "QdQd" }])) ?? "",
    /两次/u,
  );
  const blank = {
    ...here,
    focus: { ...here.focus, hand: undefined, combo: undefined },
  } as unknown as Position;
  const t = resolveTargets("只看当前选中的组合", blank);
  const q = askAgent.parse({ turn: randomUUID(), question, history: [], focus, config });
  assert.throws(
    () =>
      compile(
        { call: "workflow.run", tasks: [{ name: "values.compare", subjects: ["current"] }] },
        blank,
        q,
        t,
        false,
      ),
    Need,
  );
  assert.deepEqual(
    compile(
      { call: "workflow.run", tasks: [{ name: "strategy.compare", subjects: ["range"] }] },
      blank,
      q,
      t,
      false,
    ).passes[0].plan.subjects,
    ["range"],
  );
});

test("uncited headlines and unbound numeric literals are not player copy", () => {
  const data: Analysis = { scopeKey: "s", status: "ok", gaps: [], displays: [], facts: [] };
  const rows = [{ id: "r1", kind: "policy", text: "核准的策略。", required: true }];
  const invalid = compose(
    { ...teach, lead: "应该全压。", sections: [{ use: ["r32"], explain: "未核实。" }] },
    rows,
    data,
  );
  assert.equal(invalid.text, "核准的策略。");
  for (const s of ["99% 全下。", "５ 盲注", "♣", "<div>answer</div>", '{"call":"submit"}']) {
    const result = compose({ ...teach, lead: s, sections: [{ use: ["r1"], explain: s }] }, rows, data);
    assert.equal(result.text, "核准的策略。");
    assert.equal(result.taught, false);
  }
});

test("a price is not a realized equity calculation unless the river payoff reconciles", () => {
  const fact = (metric: string, value: number, unit: Fact["unit"], action?: string): Fact => ({
    id: metric + (action ?? ""),
    subject: "Qh4c",
    value,
    metric,
    unit,
    scopeKey: "s",
    action,
    source: { op: "combo.inspect", path: "row" },
  });
  const data: Analysis = {
    scopeKey: "s",
    status: "ok",
    gaps: [],
    displays: [],
    facts: [
      fact("eqPct", 45, "pct"),
      fact("frequencyPct", 50, "pct", "call"),
      fact("frequencyPct", 50, "pct", "fold"),
      fact("actionEvBb", 0.5, "bb", "call"),
      fact("actionEvBb", 0, "bb", "fold"),
      fact("evBb", 0.25, "bb"),
    ],
  };
  const make = (board: string[]) =>
    observations(
      data,
      {
        ...here,
        id: { ...here.id, board, actions: ["call", "fold"] },
        view: { ...here.view, potBb: 6, callBb: 4 },
      },
      {
        passes: [
          {
            plan: { intent: "values.compare", metrics: ["price", "actionEv"] },
            values: { ev: true, eq: true },
          },
        ],
        previous: false,
      },
    );
  const board = [...here.id.board, "8s"];
  const lines = make(board);
  assert.match(lines.find((o) => o.kind === "price")!.text, /40%.*45%.*0\.5 bb/);
  assert.match(lines.find((o) => o.kind === "mixture")!.text, /0\.25 bb.*不能证明无差异/);
  assert.doesNotMatch(make(here.id.board).find((o) => o.kind === "price")!.text, /跟注 EV/);
  data.facts[0].value = 50;
  assert.doesNotMatch(make(board).find((o) => o.kind === "price")!.text, /跟注 EV/);
});

test("deal probability is checked against the same physical report, never post-deal actions", () => {
  const question = "方块四和方块七一样容易发吗？";
  const board = ["Jh", "9d", "2d"];
  assert.equal(heldPct(3, 49, 100 / 45), 0);
  assert.ok(Math.abs(heldPct(3, 49, 1.497)! - 32.635) < 1e-8);
  assert.equal(heldPct(3, 49, 22.2), undefined);
  assert.equal(heldPct(4, 47, 0), undefined);
  assert.equal(heldPct(4, 48, 0), 100);
  const p: Position = {
    ...here,
    id: { ...here.id, kind: "chance", board, actor: null },
    focus: { ...focus, combo: undefined, hand: undefined },
  };
  const q = askAgent.parse({ turn: randomUUID(), question, history: [], focus, config });
  const targets = resolveTargets(question, p, [
    { value: "4d", quote: "方块四" },
    { value: "7d", quote: "方块七" },
  ]);
  const plain = compile({ call: "workflow.run", tasks: [{ name: "chance.compare" }] }, p, q, targets, false);
  assert.deepEqual(plain.passes[0].plan.subjects, ["4d", "7d"]);
  assert.deepEqual(plain.passes[0].plan.metrics, ["probability"]);
  const follow = compile(
    { call: "workflow.run", tasks: [{ name: "chance.compare", action: "check" }] },
    p,
    q,
    targets,
    false,
  );
  assert.deepEqual(follow.passes[0].plan.metrics, ["probability", "frequency"]);
});

test("wording is not an execution policy and does not veto a model explanation", () => {
  const rows = [{ kind: "physical", id: "r1", text: "互斥的持牌假设。", required: true }];
  const data: Analysis = { scopeKey: "k", status: "ok", facts: [], displays: [], gaps: [] };
  const prose = "不能因为牌面相同就认为权益相同。分别核对双方的相容范围。";
  const answer = compose({ ...teach, sections: [{ use: ["r1"], explain: prose }] }, rows, data);
  assert.ok(answer.taught && answer.text.includes(prose));
  assert.ok(explanationScope(rows, []).notes.length > 0);
});

test("a seat comparison can explain a changed numerator only using two bound range receipts", () => {
  const facts = (weight: number, ref: string): Fact[] => {
    const origin = { scopeKey: "k", subject: "4cQh", source: { op: "range.analyze", path: "row", ref } };
    return [
      {
        ...origin,
        id: "a",
        metric: "sharePct",
        value: (100 * weight) / 0.6275,
        unit: "pct",
        denominator: "observed-range-joint-mass=0.6275",
      },
      { ...origin, id: "b", metric: "jointMass", value: weight, unit: "weight" },
    ];
  };
  const original = {
    combo: "Qh4c",
    seat: 1,
    board: here.id.board,
    path: [0],
    facts: facts(0.25, "before"),
  } as unknown as Anchor;
  const data: Analysis = { scopeKey: "k", status: "ok", facts: facts(0.3, "after"), gaps: [], displays: [] };
  const basis = () =>
    observations(
      data,
      here,
      {
        passes: [{ plan: { intent: "strategy.compare" }, values: { ev: false, eq: false } }],
        previous: true,
      },
      original,
    ).find((r) => r.kind === "weight-basis");
  assert.match(basis()!.text, /IP 0\.25 ÷ 0\.6275，OOP 0\.3 ÷ 0\.6275。.*分母相同/);
  data.facts[1].source = { ...data.facts[1].source, ref: "unrelated" };
  assert.equal(basis(), undefined);
  data.facts = facts(0.3, "after");
  data.facts[0].denominator = "observed-range-joint-mass=0.5";
  assert.equal(basis(), undefined);
});

test("a strong deviation gets a current-position comparator without changing the selected hand", () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    question: "接这手划算吗，固定跟注亏多少？",
    history: [],
    focus: here.focus,
    config,
  });
  const p = {
    ...here,
    view: { ...here.view, combo: { ...here.view.combo!, strategyPct: [100, 0] }, actorRangePct: [65, 35] },
    shareHint: 1e-22,
  };
  const input = {
    call: "workflow.run" as const,
    includeRange: true,
    tasks: [{ name: "values.compare" as const, subjects: ["current"], metrics: ["price" as const] }],
  };
  const t = resolveTargets(q.question, p);
  const batch = compile(input, p, q, t, false);
  assert.ok(batch.contextualRange);
  assert.ok(batch.passes.some((x) => x.plan.metrics?.includes("share")));
  assert.ok(batch.passes.some((x) => x.plan.subjects?.includes("range") && !x.values.ev && !x.values.eq));
  const single = compile({ ...input, includeRange: false }, p, q, t, false);
  assert.ok(!single.contextualRange);
  const follow = compile(input, p, q, t, false, true);
  assert.equal(follow.passes.length, 1);
  assert.equal(readingCombo("4cQh"), "Qh4c");
  assert.equal(readingCombo("AdAc"), "AdAc");
  assert.equal(readingCombo("range"), "range");
});

test("a restricted explanation cites only the available response evidence", () => {
  const rows = [{ kind: "response", id: "r1", text: "全范围弃牌 8.37%。", required: true }];
  const data: Analysis = { scopeKey: "k", status: "ok", facts: [], gaps: [], displays: [] };
  const out = compose(
    {
      call: "teach",
      lead: "看对手怎么接。",
      sections: [{ use: ["r1"], explain: "实际弃牌的权重很小，跟注占大部分。" }],
    },
    rows,
    data,
    valuePolicy("只看行动频率，不要 EV 和 EQ。"),
  );
  assert.equal(out.taught, true);
  assert.match(out.text, /8\.37%.*跟注占大部分/);
  assert.doesNotMatch(out.text, /权益|收益/);
});

test("only explicit history bindings reuse an anchor and tiny prior shares can only trigger a fresh read", () => {
  const prev = {
    combo: "Qd4c",
    seat: 0,
    path: here.id.path,
    facts: [{ subject: "4cQd", metric: "sharePct", value: 1e-10 }],
  } as unknown as Anchor;

  const ask = bindPrevious({
    call: "workflow.run",
    tasks: [{ name: "values.compare", subjects: ["current", "previous"] }],
  });
  assert.equal(ask.previous, true);
  assert.deepEqual(ask.tasks?.[0].subjects, ["current"]);

  const named = bindPrevious({
    call: "workflow.run",
    tasks: [{ name: "values.compare", subjects: ["current", "4cQd"] }],
  });
  assert.equal(named.previous, undefined);
  assert.deepEqual(named.tasks?.[0].subjects, ["current", "4cQd"]);
  assert.equal(withReachHint(here, prev).shareHint, undefined);
  assert.equal(withReachHint({ ...here, focus: { ...focus, combo: "Qd4c" } }, prev).shareHint, 1e-12);
});

test("two physical hands on the same binary menu get code-derived frequency directions", () => {
  const fact = (subject: string, action: string, value: number): Fact => ({
    id: subject + action,
    metric: "frequencyPct",
    subject,
    value,
    unit: "pct",
    action,
    source: { op: "combo.inspect", path: "row" },
    scopeKey: "k",
  });
  const data: Analysis = {
    scopeKey: "k",
    status: "ok",
    facts: [
      fact("4cQh", "check", 0),
      fact("4cQh", "bet-to:132", 100),
      fact("4cQd", "check", 6.25),
      fact("4cQd", "bet-to:132", 93.75),
    ],
    gaps: [],
    displays: [],
  };
  const rows = observations(data, here, {
    passes: [{ plan: { intent: "strategy.compare" }, values: { ev: false, eq: false } }],
    previous: false,
  });
  const pair = rows.find((r) => r.kind === "paired-policy");
  assert.match(pair!.text, /Qh4c.*Qd4c.*100% 到 93\.75%（少 6\.25 个百分点）.*过牌从 0% 到 6\.25%/);
  const scope = explanationScope(rows, data.facts);
  assert.deepEqual(
    scope.labels.map((x) => x.distinct),
    ["Qh", "Qd"],
  );
  assert.ok(scope.notes.length > 0);
  assert.deepEqual(
    scope.labels.map((x) => [x.id, x.name, x.distinctName]),
    [
      ["h1", "红桃Q 梅花4", "红桃Q"],
      ["h2", "方块Q 梅花4", "方块Q"],
    ],
  );
  const linked = compose(
    {
      call: "teach",
      lead: { use: pair!.id },
      sections: [
        {
          use: [pair!.id],
          explain: ["原来是", { distinct: "h1" }, "。换成", { hand: "h2" }, "多了一条听花路线。"],
        },
      ],
    },
    rows,
    data,
    undefined,
    scope.labels,
  );
  assert.ok(linked.taught && linked.citedLead);
  assert.equal(linked.handLinks, 2);
  assert.ok(linked.text.includes("原来是红桃Q。换成Qd4c多了一条听花路线。"));
  assert.equal(linked.text.split(pair!.text).length, 2);
  for (const partial of [
    [{ hand: "h9" }, "凭空多出一手。"],
    ["编造 999%", { hand: "h2" }],
    ["<div>", { distinct: "h1" }],
  ]) {
    const failed = compose(
      { call: "teach", lead: "凭空的结论。", sections: [{ use: [pair!.id], explain: partial }] },
      rows,
      data,
      undefined,
      scope.labels,
    );
    assert.equal(failed.taught, false);
    assert.ok(failed.text.includes(pair!.text));
    assert.doesNotMatch(failed.text, /凭空|999|<div>/);
  }
  const third = explanationScope(rows, [...data.facts, fact("4cQs", "check", 20)]);
  assert.ok(!third.labels.some((x) => x.distinctName));
  const wrong = compose(
    { ...teach, lead: ["手里的", { distinct: "h1" }, "。"] },
    rows,
    data,
    undefined,
    third.labels,
  );
  assert.equal(wrong.taught, false);
  const off = observations(
    data,
    { ...here, focus: { ...here.focus!, combo: "8d7c" } },
    {
      passes: [{ plan: { intent: "values.compare" }, values: { ev: true, eq: false } }],
      previous: false,
    },
  ).find((r) => r.kind === "paired-policy");
  assert.ok(off?.text.includes("少 6.25 个百分点") && !off.text.includes("原手"));
});

test("panel suggestions name a bound source without offering unsupported or unrelated pages", () => {
  assert.deepEqual(panelSources(here), {
    strategy: "strategy.compare",
    ev: "ev.contributions",
    ranges: "equity.distribution",
    lineage: "line.explain",
  });
  assert.equal(panelSources({ ...here, id: { ...here.id, kind: "chance" } }).report, "chance.compare");
  assert.equal(panelSources({ ...here, id: { ...here.id, kind: "chance" } }).ev, undefined);
  assert.equal(panelSources({ ...here, id: { ...here.id, board: here.id.board.slice(0, 3) } }).ev, undefined);
  assert.equal(panelSources({ ...here, id: { ...here.id, seat: 1 } }).ranges, undefined);
});

test("an invented hand link triggers a teaching repair without repeating the solver read", () =>
  trial(async ({ ask, sent }) => {
    const task = plan({ ...strategy, subjects: ["current"] });
    const explain = (id: string) => ({
      ...teach,
      sections: [{ use: ["r1"], explain: ["以", { hand: id }, "为例，看各个行动的比例。"] }],
    });
    const reply = await ask([task, explain("h7"), explain("h1")]);
    assert.equal(sent.length, 3);
    assert.equal(reply.trace?.budget?.toolRounds, 1);
    assert.equal(reply.trace?.budget?.status, "complete");
    const label = JSON.parse(sent[2]).verifiedHands[0];
    assert.equal(label.id, "h1");
    assert.ok(reply.answer.includes("以" + label.display + "为例"));
    assert.ok(!reply.answer.includes("h7"));
  }));

test("the model owns the meaning of the same utterance, including negation, layout and data scope", () =>
  trial(async ({ ask, fixture, sent }) => {
    fixture.state.allowValues = true;
    const prompt = { question: "他写着“不要图”，我说分别看一看，还是照刚才那样吧。" };
    const a = await ask([{ ...plan(strategy), access: "frequency", layout: "inline" }, teach], prompt);
    assert.equal(a.trace?.budget?.status, "complete");
    assert.ok(a.lesson && validLesson(a.lesson, a.trace));
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    assert.equal(JSON.parse(sent[1]).access, "frequency");
    const b = await ask([{ ...plan(values), layout: "text" }, teach], prompt);
    assert.equal(b.trace?.budget?.status, "complete");
    assert.equal(b.lesson, undefined);
    assert.ok(JSON.parse(sent[1]).quantities.some((row: string[]) => row[1] === "actionEvBb"));
    assert.equal(JSON.parse(sent[1]).layout, "text");
    const c = await ask([{ ...plan(values), layout: "text" }, teach], { question: "跟上面一样。" });
    assert.equal(c.answer, b.answer);
    assert.deepEqual(JSON.parse(sent[1]).checked, [
      { intent: "values.compare", subjects: [focus.combo], metrics: ["actionEv", "ev", "eq"] },
    ]);
  }));

test("a tool argument repair is structural, single-use and cannot escape the original turn", () =>
  trial(async ({ ask, sent, fixture }) => {
    const invalid = {
      ...plan({ ...strategy, metrics: ["not-a-metric"] }),
      access: "frequency",
      layout: "text",
    };
    const ok = await ask([invalid, { ...plan(strategy), access: "frequency", layout: "text" }, teach]);
    assert.equal(ok.trace?.budget?.status, "complete");
    assert.equal(ok.trace?.budget?.toolRounds, 1);
    assert.equal(sent.length, 3);
    const feedback = JSON.parse(sent[1]);
    assert.ok(feedback.repair.fields.includes("tasks.0.metrics.0"));
    assert.ok(feedback.catalog.metrics.includes("frequency"));
    assert.ok(!sent[1].includes("not-a-metric"));
    assert.equal(ok.lesson, undefined);
    for (const retry of [
      plan(values),
      { call: "agent" },
      { ...plan(strategy), panel: "ev", openQuote: "下注频率" },
    ]) {
      const stop = await ask([invalid, retry, teach]);
      assert.equal(sent.length, 2);
      assert.equal(stop.trace?.budget?.status, "partial");
      assert.equal(stop.trace?.budget?.toolRounds, 0);
      assert.equal(stop.lesson, undefined);
      assert.doesNotMatch(stop.answer, /请核对|请明确|not-a-metric/);
    }
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    const clarify = await ask([{ call: "clarify", reason: "action" }, plan(strategy)]);
    assert.equal(sent.length, 1);
    assert.equal(clarify.trace?.budget?.toolRounds, 0);
  }));

test("declared alternatives do not force inspections of unrequested hands or deals", () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    focus: here.focus,
    config,
    question: "Qd4c 先放下，看看目前这一手。",
    history: [],
  });
  const hands = resolveTargets(q.question, here, [{ value: "Qd4c", quote: "Qd4c" }]);
  const batch = compile(
    { call: "workflow.run", tasks: [{ name: "values.compare", subjects: ["current"] }] },
    here,
    q,
    hands,
    false,
  );
  assert.deepEqual(
    batch.passes.map((x) => x.plan.subjects),
    [["Qh4c"]],
  );
  const chance = { ...here, id: { ...here.id, kind: "chance" as const, board: ["Jh", "9d", "2d"] } };
  const deals = resolveTargets("4d 先不看。7d 呢？", chance, [
    { value: "4d", quote: "4d" },
    { value: "7d", quote: "7d" },
  ]);
  const chosen = compile(
    { call: "workflow.run", tasks: [{ name: "chance.compare", subjects: ["7d"] }] },
    chance,
    q,
    deals,
    false,
  );
  assert.deepEqual(
    chosen.passes.map((x) => x.plan.subjects),
    [["7d"]],
  );
});

test("a misbound subject can be corrected before any actual lookup, not guessed by the host", () =>
  trial(async ({ ask, sent }) => {
    const a = await ask([plan({ ...values, subjects: ["unbound"] }), plan(strategy), teach]);
    assert.equal(a.trace?.budget?.status, "complete");
    assert.equal(a.trace?.budget?.toolRounds, 1);
    assert.equal(JSON.parse(sent[1]).repair.issue, "subject");
    assert.deepEqual(JSON.parse(sent[1]).repair.fields, ["tasks.0.subjects.0"]);
    assert.ok(!sent[1].includes("unbound"));
    assert.equal(JSON.parse(sent[2]).checked[0].intent, "strategy.compare");
  }));

test("a repair identifies the offending argument without replaying it or choosing a replacement", () =>
  trial(async ({ ask, sent, fixture }) => {
    const bad = plan({ ...strategy, subjects: ["current", "private-item"] });
    const clarified = { call: "clarify", reason: "subject" };
    const a = await ask([bad, clarified], { question: "比较我提到的两手。" });
    const fix = JSON.parse(sent[1]).repair;
    assert.deepEqual(fix.fields, ["tasks.0.subjects.1"]);
    assert.ok(!sent[1].includes("private-item"));
    assert.equal(fix.priorRead, undefined);
    assert.equal(a.trace?.budget?.toolRounds, 0);
    assert.ok(!fixture.reads.some((r) => r.includeValues));
  }));

test("the planner can explicitly choose the previous selected reading after a binding failure", () =>
  trial(async ({ ask, sent, fixture }) => {
    fixture.state.allowValues = true;
    const original = await ask([plan(strategy, values), teach]);
    const retry = await ask(
      [plan({ ...values, subjects: ["current", "unbound"] }), { ...plan(values), previous: true }, teach],
      {
        history: [{ question, answer: "RAW_ANSWER", context: original.context }],
        focus: { ...focus, combo: "7s6s" },
        question: "还是刚才的比较，但我现在换了牌。",
      },
    );
    const blueprint = { topLevel: { previous: true }, task: { subjects: ["current"] } };
    assert.deepEqual(JSON.parse(sent[0]).catalog.compareSelectedReadings, blueprint);
    const fix = JSON.parse(sent[1]).repair;
    assert.deepEqual(fix.fields, ["tasks.0.subjects.1"]);
    assert.deepEqual(fix.priorRead, blueprint);
    assert.equal(retry.trace?.budget?.status, "complete");
    assert.equal(retry.trace?.budget?.toolRounds, 1);
    assert.match(retry.answer, /从 .* 到 /);
  }));

test("mentioning a later street in passing cannot veto the model's bound selection", () =>
  trial(async ({ ask, sent }) => {
    const a = await ask([plan(strategy), teach], {
      question: "河牌我回头再说。先看看脚下这一街的频率，分别给我讲。",
    });
    assert.equal(a.trace?.budget?.status, "complete");
    assert.equal(JSON.parse(sent[1]).checked[0].intent, "strategy.compare");
    assert.equal(JSON.parse(sent[1]).gaps.length, 0);
  }));

test("host-bound current and prior cards do not depend on reproducing a question substring", () => {
  const old = { combo: "Qd4c" } as Anchor;
  const q = askAgent.parse({
    turn: randomUUID(),
    focus: here.focus,
    config,
    question: "只换了张花色，之前的结论还成立吗？",
    history: [],
  });
  const named = resolveTargets(
    q.question,
    here,
    [{ value: "Qh4c" }, { value: "4cQd", quote: "from previous" }],
    old.combo,
  );
  assert.equal(named.invalid, false);
  assert.equal(named.combos.length, 0);
  const selected = bindPrevious(
    {
      call: "workflow.run",
      previous: true,
      tasks: [{ name: "values.compare", subjects: ["current", "4cQd"] }],
    },
    old,
    named.current,
  );
  assert.equal(selected.previous, true);
  assert.deepEqual(
    compile(selected, here, q, named, true).passes.map((p) => p.plan.subjects),
    [["Qh4c"]],
  );
  assert.ok(resolveTargets(q.question, here, [{ value: "4cQd" }]).invalid);
  assert.ok(resolveTargets(q.question, here, [{ value: "Kc9c" }], old.combo).invalid);
});

test("single metric limits stay distinct, and never grant a bundled value read", () =>
  trial(async ({ ask, sent, fixture }) => {
    fixture.state.allowValues = true;
    for (const [mode, want] of [
      ["noEv", "eq"],
      ["noEq", "ev"],
    ]) {
      const out = await ask([{ ...plan({ ...values, metrics: [want] }), access: mode }, teach], {
        question: "按刚才的要求给我一个指标。",
      });
      assert.equal(out.proposal, undefined);
      assert.equal(sent.length, 2);
      const payload = JSON.parse(sent[1]);
      assert.deepEqual(
        payload.evidence.map((r: { kind: string }) => r.kind),
        ["availability"],
      );
      assert.deepEqual(payload.quantities, []);
      assert.equal(out.trace?.budget?.status, "partial");
      assert.equal(out.lesson, undefined);
    }
    assert.ok(!fixture.reads.some((r) => r.includeValues));
  }));

test("broken teaching JSON can use one syntax repair without resending model text or re-reading evidence", () =>
  trial(async ({ ask, sent }) => {
    const broken = new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: '{"call":"teach", "lead":"BROKEN_JSON"' },
          },
        ],
        usage: { prompt_tokens: 200, completion_tokens: 70, total_tokens: 270 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
    const out = await ask([plan(strategy), broken, teach]);
    assert.equal(out.trace?.budget?.status, "complete");
    assert.equal(sent.length, 3);
    assert.equal(out.trace?.budget?.toolRounds, 1);
    assert.equal(sent[1], sent[2]);
    assert.doesNotMatch(sent[2], /BROKEN_JSON/);
  }));

test("a displayed action column is ephemeral, scoped to one book, path and acting seat and contains no equity", () => {
  const cache = new DisplayedActions();
  const book = {};
  const node = {
    kind: "decision",
    path: [0, 1, "4d"],
    board: ["Jh", "9d", "2d", "4d"],
    gameId: "b".repeat(64),
    actor: 0,
    actions: ["check", "bet-to:132"],
  } as StudyNode;
  const row = {
    combo: "4cQh",
    allocation: [0, 1],
    compatibleMass: 0.4,
    evBb: 2.67,
    actionEvBb: [2.38, 2.67],
    get equity() {
      throw new Error("do not touch the equity column");
    },
  };
  const proof = { archiveSha256: studyId, evaluatorSha256: "e".repeat(64) };
  cache.remember(book, node, 0, proof, [row]);
  const same = { combo: "Qh4c", jointMass: 0.4, strategy: [0, 1] };
  assert.equal(cache.matches(book, studyId, node, 0, same), true);
  assert.equal(cache.matches({}, studyId, node, 0, same), false);
  assert.equal(cache.matches(book, studyId, node, 1, same), false);
  assert.equal(cache.matches(book, studyId, node, 0, { ...same, jointMass: 0.5 }), false);
  assert.equal(cache.matches(book, studyId, node, 0, { ...same, strategy: [1, 0] }), false);
  assert.equal(cache.matches(book, studyId, node, 0, { ...same, combo: "Qd4c" }), false);
  assert.equal(cache.matches(book, studyId, { ...node, actions: ["check", "bet-to:200"] }, 0, same), false);
  assert.equal(cache.matches(book, studyId, { ...node, board: ["Jh", "9d", "2d", "4s"] }, 0, same), false);
  row.actionEvBb[0] = 999;
  const r = cache.get(book, studyId, node.path, 0, "Qh4c");
  assert.deepEqual(r?.actionEv, [2.38, 2.67]);
  assert.ok(r && !("eq" in r) && !("equity" in r));
  r.actionEv[0] = 999;
  assert.equal(cache.get(book, studyId, node.path, 0, "4cQh")?.actionEv[0], 2.38);
  assert.equal(cache.get(book, studyId, node.path, 1, "4cQh"), undefined);
  assert.equal(cache.get(book, studyId, [0, 1, "4s"], 0, "4cQh"), undefined);
  assert.equal(cache.get(book, studyId, node.path, 0, "4cQd"), undefined);
  assert.equal(cache.get(book, "d".repeat(64), node.path, 0, "4cQh"), undefined);
  assert.equal(cache.get({}, studyId, node.path, 0, "4cQh"), undefined);
  const next = {};
  cache.remember(next, node, 0, proof, [row]);
  assert.equal(cache.get(book, studyId, node.path, 0, "4cQh"), undefined);
});

test("large total contributions can have lower conditional payoffs without implying a marginal action effect", () => {
  const mk = (metric: string, value: number) =>
    ({
      metric,
      value,
      unit: metric.endsWith("Pct") ? "pct" : "bb",
      subject: "4cQh",
      source: { op: "combo.contributions" },
    }) as Fact;
  const facts = [
    mk("evBb", 2.8),
    mk("totalContributionBb", 2.8),
    mk("contribution.showdownBb", 2.4),
    mk("outcome.showdownPct", 90),
    mk("contribution.opponentFoldBb", 0.4),
    mk("outcome.opponentFoldPct", 10),
    mk("contribution.foldBb", 0),
    mk("outcome.foldPct", 0),
  ];
  const data: Analysis = { scopeKey: "s", facts, displays: [], status: "ok", gaps: [] };
  const rows = observations(data, here, {
    passes: [{ plan: { intent: "ev.contributions", subjects: ["Qh4c"] }, values: { ev: true, eq: false } }],
    previous: false,
  });
  const rate = rows.find((r) => r.kind === "conditional-payoff");
  assert.ok(rate && rate.text.includes("摊牌 2.667 bb"));
  assert.ok(rate.text.includes("对手弃牌 4 bb"));
  assert.ok(!rate.text.includes("自己弃牌"));
  assert.equal(rate.required, false);
  assert.ok(!rate.text.includes("NaN") && !rate.text.includes("Infinity"));
  const ask = askAgent.parse({
    turn: randomUUID(),
    focus: here.focus,
    config,
    question: "两种结果每次各赚多少？",
    history: [],
  });
  const request = (a: string, b: string) =>
    plan({ name: "ev.contributions", subjects: ["current"], outcomes: [a, b] });
  const task = proposal.parse(request("showdown", "opponentFold"));
  const batch = compile(task, here, ask, resolveTargets("", here), false);
  const contrast = observations(data, here, batch).find((r) => r.kind === "conditional-payoff");
  assert.ok(contrast?.required);
  assert.match(contrast.text, /对手弃牌比摊牌平均多赚 1.333 bb/);
  const reversed = observations(data, here, { ...batch, outcomes: ["opponentFold", "showdown"] });
  assert.ok(reversed.some((r) => r.text.includes("对手弃牌比摊牌平均多赚 1.333 bb")));
  const absent = observations(data, here, { ...batch, outcomes: ["fold", "showdown"] });
  assert.ok(absent.some((r) => r.kind === "conditional-unavailable"));
  assert.ok(!absent.some((r) => r.kind === "conditional-payoff"));
  assert.equal(proposal.safeParse(request("myFold", "showdown")).success, false);
  assert.equal(proposal.safeParse(request("showdown", "showdown")).success, false);
});

test("an optional supplement never consumes the time reserved for the verified lesson", () => {
  const profile = askAgent.parse({
    turn: randomUUID(),
    question,
    focus,
    history: [],
    config: { ...config, model: "deepseek-v4-pro", researchBudget: "standard" },
  }).config;
  let ms = 0;
  const planThenTeach = turnBudget(profile, "", () => ms, undefined, false, false, true);
  const plan = planThenTeach.begin(false)!;
  assert.equal(planThenTeach.receipt().limitElapsedMs, 300000);
  assert.equal(plan.timeoutMs, 180000);
  ms = 105000;
  planThenTeach.finish({ input: 600, completion: 2900, reasoning: 2600 });
  const lesson = planThenTeach.begin(false, undefined, true)!;
  assert.ok(lesson.timeoutMs > 45000);
  assert.ok(lesson.timeoutMs <= 193500);
  ms = 185000;
  planThenTeach.finish({ input: 1300, completion: 600, reasoning: 250 });
  assert.equal(planThenTeach.reason(), "time-limit");
  assert.ok(planThenTeach.canSynthesize());
  assert.equal(planThenTeach.countSemantic(), false);
  assert.equal(planThenTeach.localRead(true), true);
  assert.ok(planThenTeach.begin(true)!.timeoutMs <= 115000);
  const auto = { ...profile, researchBudget: "auto" as const };
  const budgetA = routeResearch(auto, "单手", false, true),
    budgetB = routeResearch(auto, "朋友说‘锁定并重算’，但这次我没打算这样做。", false, true);
  assert.deepEqual(budgetA, budgetB);
  assert.equal(budgetB.effective, "standard");
});

test("a response comparison keeps the model's order and reuses its child without injecting the current hand", () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    focus: here.focus,
    config,
    question: "拿方块那手，和整个下注范围比。",
    history: [],
  });
  const targets = resolveTargets(q.question, here, [{ value: "Qd4c", quote: "方块那手" }]);
  const requests = (subjects: string[]) =>
    compile(
      {
        call: "workflow.run",
        tasks: [{ name: "line.explain", subjects, action: "bet-to:132", metrics: ["response"] }],
      },
      here,
      q,
      targets,
      false,
    ).passes.map((x) => x.plan.subjects);
  assert.deepEqual(requests(["Qd4c", "range"]), [["4cQd"]]);
  assert.deepEqual(requests(["range", "Qd4c", "current"]), [["4cQd"], ["Qh4c"]]);
  assert.deepEqual(requests(["range"]), [["Qh4c"]]);
  assert.throws(() => requests(["range", "8s8c"]), Need);
});

test("a board citation cannot grant a different read or invalidate the selected line", () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    focus: here.focus,
    config,
    question: "已知方块四。看这条线。",
    history: [],
  });
  const t = resolveTargets(q.question, here, [{ value: "4d", quote: "方块四" }]);
  assert.equal(t.invalid, false);
  assert.deepEqual([t.combos, t.hands, t.deals], [[], [], []]);
  const task = { name: "line.explain" as const, subjects: ["current"] };
  assert.deepEqual(
    compile({ call: "workflow.run", tasks: [task] }, here, q, t, false).passes[0].plan.subjects,
    ["Qh4c"],
  );
  assert.throws(
    () => compile({ call: "workflow.run", tasks: [{ ...task, subjects: ["4d"] }] }, here, q, t, false),
    Need,
  );
  assert.deepEqual(resolveTargets(q.question, here, [{ value: "Qh4d", quote: "方块四" }]).blocked, ["4d"]);
  const chance = { ...here, id: { ...here.id, kind: "chance" as const } };
  assert.deepEqual(resolveTargets(q.question, chance, [{ value: "4d", quote: "方块四" }]).blocked, ["4d"]);
  assert.equal(resolveTargets(q.question, here, [{ value: "8d", quote: "方块四" }]).invalid, true);
});

test("a missing archived reading permits a scoped method explanation without a figure or invented value", () =>
  trial(async ({ ask, sent, fixture }) => {
    const lesson = {
      call: "teach",
      lead: "不能从动作差直接推出对手改变打法的代价。",
      sections: [{ use: ["r1"], explain: "动作差固定了对手策略，偏离效果需要另做对照。" }],
    };
    const out = await ask([{ ...plan(values), access: "cached" }, lesson], {
      question: "只用已有结果，能用这两个动作的差来判断对手多跟的损失吗？",
    });
    assert.equal(sent.length, 2);
    assert.match(out.answer, /另做对照/);
    assert.equal(out.answer.split("当前存档未能提供").length, 2, out.answer);
    assert.equal(out.trace?.budget?.status, "partial");
    assert.equal(out.lesson, undefined);
    assert.equal(out.proposal, undefined);
    // This fixture is a stored-deferred archive. Reading its stored value is permitted.
    assert.equal(fixture.reads.filter((r) => r.includeValues).length, 1);
  }));

test("a fixed-policy cache miss is identified once and cannot be used as a measured effect", () => {
  const data: Analysis = {
    scopeKey: "test",
    status: "partial",
    facts: [],
    displays: [],
    gaps: [{ metric: "values", reason: "NO_VERIFIED_VALUE_CACHE" }],
  };
  const rows = observations(data, here, { passes: [], previous: false });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "availability");
  assert.equal(compose(teach, rows, data).text.split("没有与当前手牌和位置匹配").length, 2);
  assert.equal(compose(undefined, rows, data).text, rows[0].text);
});

test("an untrusted or denied source never becomes evidence for a general explanation", () => {
  for (const reason of [
    "SELECTION_MISMATCH",
    "EVIDENCE_MISMATCH",
    "INFORMATION_RESTRICTED",
    "BOARD_BLOCKED",
  ]) {
    const data: Analysis = {
      scopeKey: "test",
      status: "partial",
      facts: [],
      displays: [],
      gaps: [
        { metric: "values", reason },
        { metric: "values", reason: "NO_VERIFIED_VALUE_CACHE" },
      ],
    };
    assert.deepEqual(observations(data, here, { passes: [], previous: false }), []);
  }
});

test("a restricted follow-up can refer to its question without inheriting its numbers, answer or permission to navigate", () =>
  trial(async ({ ask, sent, fixture }) => {
    fixture.state.allowValues = true;
    const previous = "两个频率放一起对照，不要取估值，先别动页面。";
    const limited = { ...plan(strategy), access: "frequency", layout: "inline" };
    const first = await ask([limited, teach], { question: previous });
    const history = [{ question: previous, answer: "RAW_ANSWER 9999", context: first.context }];
    const repeat = "换这手。还是这两项，规矩照旧。";
    const next = await ask([limited, teach], {
      question: repeat,
      focus: { ...focus, combo: "7s6s" },
      history,
    });
    assert.equal(next.trace?.budget?.status, "complete");
    const request = JSON.parse(sent[0]);
    assert.equal(request.previous, null);
    assert.equal(request.lastRequest.question, previous);
    assert.equal(request.lastRequest.access, "frequency");
    assert.equal(request.lastRequest.tasks[0].name, "strategy.compare");
    assert.ok(!JSON.stringify(request.lastRequest).includes("9999"));
    assert.equal(request.lastRequest.facts, undefined);
    assert.equal(request.lastRequest.panel, undefined);
    assert.equal(request.lastRequest.openQuote, undefined);
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    await ask([plan(values), teach], {
      question: "现在解除之前的限制。",
      history: [{ question: repeat, answer: "RAW_ANSWER", context: next.context }],
    });
    assert.equal(JSON.parse(sent[0]).lastRequest.question, repeat);
    assert.equal(JSON.parse(sent[1]).access, "standard");
    assert.ok(fixture.reads.some((r) => r.includeValues));
    await ask([limited, teach], { question: repeat, history });
    assert.equal(JSON.parse(sent[0]).lastRequest, undefined);
    await ask([limited, teach], { question: repeat, history }, randomUUID());
    assert.equal(JSON.parse(sent[0]).lastRequest, undefined);
  }));

test("a player can discuss a method without a forced baseline chart or a fabricated estimate", () =>
  trial(async ({ ask, fixture }) => {
    const method = { ...plan({ name: "counterfactual.preview", subjects: ["current"] }), purpose: "method" };
    const lesson = {
      call: "teach",
      chart: null,
      lead: "新增跟注的牌力很重要。",
      sections: [{ use: ["r1"], explain: "若这些牌更弱，要比较它们跟注后的收益和直接弃牌的收益。" }],
    };
    const out = await ask([method, lesson], { question: "对手改跟，我肯定少赚吗？" });
    assert.equal(out.proposal, undefined);
    assert.equal(out.lesson, undefined);
    assert.equal(out.trace?.budget?.status, "complete");
    assert.match(out.answer, /新增跟注/);
    assert.doesNotMatch(out.answer, /策略为|手牌为|\d+%|bb/);
    assert.ok(!fixture.reads.some((r) => r.includeValues));
  }));

test("a teacher's explicit null chart is distinct from auto layout even on a valid strategy lookup", () =>
  trial(async ({ ask }) => {
    const out = await ask([plan(strategy), { ...teach, chart: null }]);
    assert.equal(out.lesson, undefined);
    assert.equal(out.trace?.budget?.status, "complete");
    const auto = await ask([plan(strategy), { ...teach, chart: undefined }]);
    assert.ok(auto.lesson && validLesson(auto.lesson, auto.trace));
  }));

test("one signed contribution branch may only use its own recorded probability", () => {
  const source = { op: "combo.contributions", ref: "d".repeat(64), path: "result.parts[0].ev" };
  const ev: Fact = {
    id: "a",
    subject: "Qh4c",
    scopeKey: "k",
    unit: "bb",
    value: 2.4,
    action: "bet-to:132",
    metric: "contribution.showdownBb",
    source,
  };
  const rate: Fact = {
    ...ev,
    id: "b",
    unit: "pct",
    metric: "outcome.showdownPct",
    value: 90,
    source: { ...source, path: "result.parts[0].probability" },
  };
  const row = {
    id: ev.id,
    measure: "contribution",
    subject: ev.subject,
    raw: ev.value,
    unit: "bb",
    source,
  } as Reading;
  const add = (p: Fact) => {
    const r = { ...row };
    annotatePayoffs({ scopeKey: "k", status: "ok", facts: [ev, p], displays: [], gaps: [] }, [r]);
    return r.detail;
  };
  assert.deepEqual(add(rate), { kind: "payoff", subject: "Qh4c", percent: 90, result: "showdown" });
  assert.equal(add({ ...rate, action: "check" }), undefined);
  assert.equal(add({ ...rate, source: { ...rate.source, path: "result.parts[1].probability" } }), undefined);
  assert.equal(add({ ...rate, source: { ...rate.source, ref: "e".repeat(64) } }), undefined);
  assert.throws(() => add({ ...rate, value: 110 }));
});

test("the outcome table preserves frequency weighting across actions and avoids partial or mixed sheets", () => {
  const entry = (
    reference: number,
    result: "showdown" | "fold" | "opponentFold",
    percent: number,
    raw: number,
  ): LessonRow => ({
    reference,
    operation: "combo.contributions",
    label: "branch",
    unit: "bb",
    raw,
    value: raw,
    display: String(raw),
    receipt: "a".repeat(64),
    detail: { kind: "payoff", subject: "Qh4c", result, percent },
  });
  const a = entry(1, "showdown", 20, 0.9),
    b = entry(2, "showdown", 70, 1.8),
    c = entry(3, "opponentFold", 10, 0.4);
  const table = payoffGroups([a, b, c]);
  assert.ok(table);
  assert.deepEqual(
    table.values.map((x) => [x.result, x.rate, x.net]),
    [
      ["showdown", 90, 3],
      ["opponentFold", 10, 4],
    ],
  );
  assert.equal(payoffGroups([a, b]), undefined);
  assert.equal(payoffGroups([a, b, { ...c, receipt: "b".repeat(64) }]), undefined);
  assert.equal(payoffGroups([a, b, { ...c, reference: 1 }]), undefined);
  const thin = payoffGroups([entry(1, "showdown", 99.9999, 1.3), entry(2, "fold", 0.0001, -0.000001)]);
  assert.ok(thin);
  assert.equal(thin.values[1].net, undefined);
});

test("the model selects a checked response comparison with one range baseline and no inferred action", () => {
  const data: Analysis = { scopeKey: "s", status: "ok", facts: [], displays: [], gaps: [] };
  function branch(id: string, subject: string, fold: number) {
    const source = { op: "action.response", ref: id.repeat(64), path: "query.action" };
    const entry = (metric: string, value: number | string, action: string, who: string = subject): Fact => ({
      id: id + metric + action,
      metric,
      value,
      subject: who,
      scopeKey: "s",
      unit: typeof value === "number" ? "pct" : "text",
      action,
      source,
    });
    data.facts.push(
      entry("responseBet", "bet-to:132", "bet-to:132", "range"),
      entry("childResponsePct", 8.373, "fold", "range"),
      entry("childResponsePct", 91.627, "call", "range"),
      entry("responseCoveragePct", 100, "bet-to:132"),
      entry("responsePct", fold, "fold"),
      entry("responsePct", 100 - fold, "call"),
    );
  }
  branch("a", "4cQh", 8.784688);
  branch("b", "4cQd", 10.244161);
  const checked = reconciled(data);
  assert.equal(checked.facts.filter((f) => f.metric === "childResponsePct").length, 2);
  const rows = observations(checked, here, { passes: [], previous: false });
  const leads = rows.filter((r) => r.kind === "response-contrast");
  assert.equal(leads.length, 2);
  const use = leads[0].id;
  const response = compose(
    { call: "teach", lead: { use }, sections: [{ use: [use], explain: "相容手牌的分母变小了。" }] },
    rows,
    checked,
  );
  assert.equal(response.taught, true);
  assert.equal(response.showMade, false);
  assert.ok(response.text.startsWith(leads[0].text));
  assert.match(response.text, /面对Qd4c时比面对Qh4c时高 1.459 个百分点/);
  assert.equal(response.text.split("10.244%").length, 2);
  assert.ok(response.text.endsWith("相容手牌的分母变小了。"));
  assert.doesNotMatch(response.text, /覆盖|跟注/);
  const opposite = compose(
    { call: "teach", lead: { use: leads[1].id }, sections: [{ use: [leads[1].id], explain: "分母不同。" }] },
    rows,
    checked,
  );
  assert.match(opposite.text, /面对Qh4c时比面对Qd4c时高 1.459 个百分点/);
  data.facts.at(-5)!.value = 9;
  assert.throws(() => reconciled(data));
});

test("billing refusal remains a service issue and cannot trigger a planner retry", () =>
  trial(async ({ ask, sent }) => {
    const out = await ask([new Response("", { status: 402 }), plan(strategy)]);
    assert.equal(sent.length, 1);
    assert.match(out.answer, /402/);
    assert.equal(out.trace?.budget?.status, "partial");
    const second = await ask([plan(strategy), new Response("", { status: 402 })]);
    assert.equal(sent.length, 2);
    assert.match(second.answer, /402/);
    assert.match(second.answer, /30%/);
  }));

test("an outcome comparison does not automatically start an unrelated value lookup", () => {
  const ask = askAgent.parse({
    turn: randomUUID(),
    question: "比较两个结果。",
    config,
    history: [],
    focus: here.focus,
  });
  const study = (metrics: string[], extend = false) =>
    compile(
      proposal.parse(
        plan(
          { name: "ev.contributions", subjects: ["current"], metrics },
          ...(extend ? [{ ...values, metrics: ["eq"] }] : []),
        ),
      ),
      here,
      ask,
      resolveTargets("", here),
      false,
    );
  const plain = study(["conditionalNet", "ev"]);
  assert.deepEqual(
    plain.passes.map((pass) => pass.plan.intent),
    ["ev.contributions"],
  );
  assert.deepEqual(plain.passes[0].values, { ev: true, eq: false });
  const both = study(["eq"]);
  assert.deepEqual(
    both.passes.map((pass) => pass.plan.intent),
    ["ev.contributions", "values.compare"],
  );
  assert.deepEqual(both.passes[1].values, { ev: false, eq: true });
  const also = study(["actionEv"], true);
  assert.equal(also.passes.length, 2);
  assert.deepEqual(also.passes[1].values, { ev: true, eq: true });
});

test("rare strategy-only rows request a real denominator and never turn raw mass into node share", () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    question: "右侧的空白怎么回事？",
    config,
    history: [],
    focus: here.focus,
  });
  const checked = (p: Position) =>
    compile(
      {
        call: "workflow.run",
        tasks: [{ name: "strategy.compare", subjects: ["current"], metrics: ["frequency"] }],
      },
      p,
      q,
      resolveTargets(q.question, p),
      false,
    );
  const sparse = { ...here, shareHint: 6.97e-28 };
  const batch = checked(sparse);
  assert.deepEqual(
    batch.passes.map((r) => r.plan.metrics),
    [["frequency"], ["share"]],
  );
  assert.ok(batch.passes.every((x) => !x.values.ev && !x.values.eq));
  assert.equal(checked({ ...sparse, shareHint: 0.1 }).passes.length, 1);
  assert.equal(checked({ ...here, shareHint: 0 }).passes.length, 1);
  const data: Analysis = { scopeKey: "k", status: "ok", facts: [], gaps: [], displays: [] };
  assert.equal(
    observations(data, sparse, batch).some((x) => x.kind === "low-mass"),
    false,
  );
  data.facts.push({
    id: "r",
    metric: "sharePct",
    subject: "4cQh",
    value: 6.97e-26,
    unit: "pct",
    scopeKey: "k",
    source: { op: "range.analyze", path: "groups[0].share.value" },
  });
  const low = observations(
    data,
    { ...sparse, selectedValuesDisplayed: true, id: { ...sparse.id, valueAvailability: "deferred" } },
    batch,
  ).find((x) => x.kind === "low-mass");
  assert.match(low?.text ?? "", /6\.97e-26%.*估值已就绪.*显示近零原值/);
});

test("a jam is determined by the verified stack and contribution, never by the size of the bet", () => {
  const captured: Fact[] = [];
  const lookup = (remaining: number, allIn: boolean | null) => {
    captured.length = 0;
    const ctx = {
      requestedValues: { ev: false, eq: false },
      id: { actions: ["bet-to:400"], actor: 0, seat: 0, path: [] },
      node: { potBb: 2 },
      initial: { op: "view.current" },
      ledger: {
        status: "verified",
        potBb: 2,
        actor: 0,
        streetCommitmentsBb: [0, 0],
        remainingStacksBb: [remaining, 8],
        history: [],
        actions: [
          {
            action: "bet-to:400",
            index: 0,
            toBb: 4,
            addedBb: 4,
            increaseAboveCallBb: 4,
            relativePotBasis: "current-pot",
            relativePotFraction: 2,
            allIn,
          },
        ],
      },
      fact: (
        source: Fact["source"],
        path: string,
        subject: string,
        metric: string,
        value: Fact["value"],
        unit: string,
        denominator: string,
        action: string,
      ) =>
        captured.push({
          source: { ...source, path },
          subject,
          metric,
          value,
          unit,
          denominator,
          action,
          id: metric,
          scopeKey: "k",
        }),
    };
    sizes(ctx as unknown as Parameters<typeof sizes>[0]);
    return captured.some((x) => x.metric === "actionAllIn");
  };
  assert.equal(lookup(4, true), true);
  assert.equal(lookup(12, false), false);
  assert.equal(lookup(4, null), false);
  assert.throws(() => lookup(12, true));
});

test("two exclusions explain the observed difference in response mass and cancel common blockers", () => {
  const facts: Fact[] = [];
  const add = (subject: string, combo: string, otherWeight: number, observed: number) => {
    const creates = (metric: string, value: number, unit: string, action: string, path: string): Fact => {
      const f: Fact = {
        id: "r" + facts.length,
        subject,
        metric,
        value,
        unit,
        action,
        scopeKey: "s",
        source: { op: "action.response", path, ref: subject },
      };
      facts.push(f);
      return f;
    };
    const coverage = creates("responseCoveragePct", 100, "pct", "bet-to:132", "actualSelectedBet.coverage");
    const mass = creates(
      "responseOpponentMass",
      observed,
      "weight",
      "bet-to:132",
      "hero.combos[0].compatibleOpponentMass",
    );
    mass.removal = {
      live: 4,
      reach: 10,
      excluded: [
        { combo, reach: otherWeight, strategy: [0, 1] },
        { combo: "QhQd", reach: 1, strategy: null },
      ],
    };
    creates(
      "responsePct",
      100 / observed,
      "pct",
      "fold",
      "actualSelectedBet.actions[0].shareOfExpectedCompatibleMass",
    );
    const call = creates(
      "responsePct",
      100 - 100 / observed,
      "pct",
      "call",
      "actualSelectedBet.actions[1].shareOfExpectedCompatibleMass",
    );
    ["worse", "tie", "better"].forEach((name, i) =>
      creates(
        "opponentMade." + name + "Pct",
        [70, 10, 20][i],
        "pct",
        "call",
        "actualSelectedBet.actions[1].made[" + i + "].shareWithinAction",
      ),
    );
    return { coverage, call, mass };
  };
  const a = add("Qh4c", "Qh7d", 2, 7),
    b = add("Qd4c", "QdTc", 6, 3);
  const change = () => removalComparison(facts, [a.coverage, b.coverage], (x) => x);
  const result = change();
  assert.match(
    result ?? "",
    /都是 2 个.*Qh7d（合计权重 2）.*QdTc（合计权重 6）.*fold权重不变.*call权重从 6 变为 2，净减 4/,
  );
  const reverse = removalComparison(facts, [b.coverage, a.coverage], (x) => x);
  assert.match(reverse ?? "", /QdTc（合计权重 6）.*Qh7d（合计权重 2）.*call权重从 2 变为 6，净增 4/);
  assert.ok(!result?.includes("QhQd"));
  assert.deepEqual(currentMade(facts, a.call), { worse: 70, tie: 10, better: 20 });
  const proof = structuredClone(facts);
  const old = proof.find((x) => x.subject === "Qd4c" && x.metric === "opponentMade.betterPct")!;
  old.value = 32.2294;
  proof.find((x) => x.subject === "Qd4c" && x.metric === "opponentMade.worsePct")!.value = 57.7706;
  const paired = (rows: Fact[]) =>
    observations(
      {
        scopeKey: "s",
        status: "ok",
        displays: [],
        gaps: [],
        facts: [
          ...rows,
          { ...a.coverage, subject: "range", metric: "responseBet", value: "bet-to:132", unit: "text" },
          { ...a.call, subject: "range", metric: "childResponsePct", value: 80 },
        ],
      },
      here,
      { passes: [], previous: false },
    ).filter((r) => r.kind === "response-strength-contrast");
  const leads = paired(proof);
  assert.equal(leads.length, 1);
  assert.equal(leads[0].required, false);
  const display = compose(
    {
      call: "teach",
      chart: "response",
      lead: { use: leads[0].id },
      sections: [{ use: [leads[0].id], explain: "这里只看跟注后的牌。" }],
    },
    leads,
    { scopeKey: "s", status: "ok", facts: proof, displays: [], gaps: [] },
  );
  assert.equal(display.showMade, true);
  assert.equal(
    compose(undefined, leads, { scopeKey: "s", status: "ok", facts: proof, displays: [], gaps: [] }).showMade,
    false,
  );
  assert.match(
    leads[0].text,
    /Qh4c时对手领先 20%.*Qd4c时对手领先 32.229%.*拿Qd4c时我方当前落后的比例高 12.229 个百分点/,
  );
  assert.match(
    paired([...proof.filter((f) => f.subject === "Qd4c"), ...proof.filter((f) => f.subject === "Qh4c")])[0]
      .text,
    /Qd4c时对手领先 32.229%.*Qh4c时对手领先 20%.*拿Qd4c/,
  );
  assert.deepEqual(
    paired(proof.filter((f) => f.subject !== "Qd4c" || !f.metric.startsWith("opponentMade."))),
    [],
  );
  const forged = structuredClone(facts);
  forged.find((x) => x.metric === "opponentMade.worsePct")!.value = 50;
  assert.throws(() => currentMade(forged, a.call));
  b.call.value = 100;
  assert.throws(change);
  b.call.value = 100 - 100 / 3;
  b.mass.removal!.excluded[0].strategy = [0.1, 0.9];
  assert.throws(change);
  b.mass.removal!.excluded[0].strategy = null;
  assert.equal(change(), undefined);
  b.mass.removal = undefined;
  assert.equal(change(), undefined);
});

test("a second physical subject survives a frequency-only follow-up as an identifier, never as a value or an effect", () =>
  trial(async ({ ask, sent, fixture }) => {
    const question = "和 7s6s 比一下，先看频率。";
    const first = {
      ...plan({ ...strategy, subjects: ["current", "7s6s"] }),
      access: "frequency",
      references: [{ value: "7s6s", quote: "7s6s" }],
    };
    const a = await ask([first, teach], { question });
    assert.equal(a.trace?.budget?.status, "complete");
    const history = [{ question, answer: "RAW_ANSWER", context: a.context }];
    const again = { ...plan({ ...strategy, subjects: ["6s7s"] }), access: "frequency" };
    const b = await ask([again, teach], { question: "刚才第二手呢？", history });
    const next = JSON.parse(sent[0]);
    assert.deepEqual(next.lastRequest.reusableHands, ["QdJd", "7s6s"]);
    assert.equal(next.previous, null);
    assert.equal(next.lastRequest.openQuote, undefined);
    assert.equal(next.lastRequest.facts, undefined);
    assert.equal(b.trace?.budget?.status, "complete");
    assert.equal(JSON.parse(sent[1]).checked[0].subjects.length, 1);
    assert.equal(JSON.parse(sent[1]).checked[0].subjects[0], "6s7s");
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    const changed = await ask([again, again], {
      question: "还查同一组",
      history: [{ question: "刚才第二手呢？", answer: "RAW_ANSWER", context: b.context }],
      focus: { ...focus, combo: undefined, hand: "QJs" },
    });
    assert.equal(JSON.parse(sent[0]).lastRequest?.reusableHands, undefined);
    assert.equal(changed.trace?.budget?.toolRounds, 0);
    assert.equal(changed.trace?.budget?.status, "partial");
  }));
