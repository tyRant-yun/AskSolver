import { bindPrevious, withReachHint, type Anchor } from "../../runtime/research/workflows/cloud/context.ts";
import { valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import { readingCombo } from "../../contracts/research-lesson.ts";
import { explanationScope } from "../../runtime/research/workflows/cloud/claims.ts";
import { disputedDeal, heldPct } from "../../runtime/research/deal-claims.ts";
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
import { compile, Need } from "../../runtime/research/workflows/cloud/plan.ts";
import {
  allowsPanel,
  resolveTargets,
  targetProblem,
} from "../../runtime/research/workflows/cloud/targets.ts";
import { observations, reconciled } from "../../runtime/research/workflows/cloud/report.ts";
import { noChart } from "../../contracts/research-composition.ts";
import { projections } from "../../runtime/research/workflows/cloud/projections.ts";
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
const plan = (...tasks: unknown[]) => ({ call: "workflow.run", tasks });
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
    assert.match(follow.answer, /从 .* 到 /);
    assert.doesNotMatch(follow.answer, /9753/);
    await ask([plan(strategy), teach], { question: "只展示行动频率，不看 EV 和 EQ。" });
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
    assert.equal(sent.length, 1);
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    const denied = await ask(
      [
        { ...plan(strategy, values), panel: "ev" },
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
  const t = resolveTargets(q.question, here);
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
  assert.ok(resolveTargets("比较 Qd4d", here).invalid);
  assert.ok(resolveTargets("Q 换成方块", { ...here, focus: { ...focus, combo: "QhQs" } }).invalid);
  assert.ok(!allowsPanel("我过了，切到后面也点了同样两张。"));
  assert.ok(!allowsPanel("先别切换工作台，只看数据。"));
  assert.ok(allowsPanel("打开行动线给我看，别挪到别的节点。"));
  assert.ok(!noChart("画张能看出差别的图"));
  assert.ok(noChart("别画图"));
  assert.ok(allowsPanel("把能看出钱分到哪儿的页面给我摆出来"));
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
    const a = await ask([plan(strategy), teach], {
      question: "这手和范围差别大吗？只看策略频率，别查 EV、EQ，也不要切走。",
    });
    assert.ok(a.lesson && validLesson(a.lesson, a.trace));
    assert.ok(a.lesson.rows.every((r) => r.unit !== "bb" && r.percentile == null));
    assert.ok(a.lesson.cards.every((c) => c.kind === "frequency"));
    assert.equal(a.visuals?.length ?? 0, 0);
    assert.ok(!fixture.reads.some((r) => r.includeValues));
    const b = await ask([plan(strategy), teach], { question: "只用文字说这手和范围的策略，不要图表。" });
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
  assert.throws(() => projections({ ...data, facts: [a, { ...a, id: "c", value: 99 }] }, here));
});
test("invalid cards have a specific explanation and explicit current never becomes a range", () => {
  const blocked = resolveTargets("把 Qd4d 和现在这手比较", here);
  assert.match(targetProblem(blocked) ?? "", /4d.*公共牌/u);
  assert.match(targetProblem(resolveTargets("拿 QdQd 比比", here)) ?? "", /两次/u);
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

test("uncited headlines, invented sizing, actions and unverified claims are not player copy", () => {
  const data: Analysis = { scopeKey: "s", status: "ok", gaps: [], displays: [], facts: [] };
  const rows = [{ id: "r1", kind: "policy", text: "核准的策略。", required: true }];
  const invalid = compose(
    { ...teach, lead: "应该全压。", sections: [{ use: ["r32"], explain: "未核实。" }] },
    rows,
    data,
  );
  assert.equal(invalid.text, "核准的策略。");
  for (const s of [
    "已经帮你提交计算。",
    "对手弃牌率是八成。",
    "建议打九个大盲。",
    "下注半个底池。",
    "足以证明这就是GTO。",
  ]) {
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
  const visual = {
    kind: "chance" as const,
    studyId: focus.studyId,
    path: focus.path,
    board,
    cards: [
      { card: "4d", probability: 1 / 45 },
      { card: "7d", probability: 0.67365 / 45 },
    ],
  };
  const wrong = "4♦被发出的概率是 22.22%，7♦是 14.97%。";
  const corrected = disputedDeal(wrong, question, focus, [visual], false);
  assert.match(corrected!, /2\.222%.*1\.497%/);
  assert.doesNotMatch(corrected!, /22\.22%|14\.97%/);
  assert.equal(disputedDeal("4♦ 发出后下注率为 22.22%。", question, focus, [visual], false), undefined);
  assert.equal(disputedDeal("方块四发牌概率约为 2.22%", question, focus, [visual], false), undefined);
  assert.equal(disputedDeal(wrong, question, focus, [{ ...visual, path: [1, 0, 1, 1] }], false), undefined);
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
  const targets = resolveTargets(question, p);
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

test("an explanation cannot invent a suit or distinguish holdings by the shared card", () => {
  const rows = [
    { kind: "difference", id: "r1", text: "4cQd 的策略 EV 比 4cQh 高 0.346 bb。", required: true },
  ];
  const scope = explanationScope(rows, here.id.board);
  assert.deepEqual(
    scope.labels.map((v) => v.distinct),
    ["Qd", "Qh"],
  );
  for (const invalid of [
    "梅花Q是纯下注",
    "梅花那手每次都会打。",
    "那手是黑桃皇后。",
    "先别提 Qs。",
    "Q♣ 也会混合。",
  ]) {
    assert.ok(!scope.valid(invalid), invalid);
  }
  for (const valid of [
    "方块Q多了听牌。",
    "两手都拿着梅花四。",
    "红心皇后这手纯下。",
    "方块那手会过牌。",
    "过牌后仍有机会成花。",
  ])
    assert.ok(scope.valid(valid), valid);
  const data: Analysis = { scopeKey: "s", status: "ok", gaps: [], displays: [], facts: [] };
  const c = compose(
    { call: "teach", lead: "梅花Q每次都会打。", sections: [{ use: ["r1"], explain: "方块那手更值钱。" }] },
    rows,
    data,
  );
  assert.doesNotMatch(c.text, /梅花Q/);
  assert.equal(c.taught, false);
  assert.match(c.text, /0\.346/);
  assert.match(c.text, /方块那手/);
});

test("seat changes do not prove a cause for a matching equity or different EV", () => {
  const rows = [{ kind: "physical", id: "r1", text: "同一副牌分别放在两席。", required: true }];
  const scope = explanationScope(rows);
  assert.equal(scope.valid("权益只取决于对手范围，因此不变。"), false);
  assert.equal(scope.valid("换席后分母和权重都会变。"), false);
  assert.equal(scope.valid("占比是本手相容权重除以该席位的总权重。"), true);
  assert.equal(scope.valid("面对的公共牌也一样，所以对对手范围的权益完全相同。"), false);
  assert.equal(scope.valid("这边行动受限，可选动作很少，因此收益下降。"), false);
  assert.equal(scope.valid("权益相同是本次的计算结果，换席以后对手范围可能变化。"), true);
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
    tasks: [{ name: "values.compare" as const, subjects: ["current"], metrics: ["price" as const] }],
  };
  const t = resolveTargets(q.question, p);
  const batch = compile(input, p, q, t, false);
  assert.ok(batch.contextualRange);
  assert.ok(batch.passes.some((x) => x.plan.metrics?.includes("share")));
  assert.ok(batch.passes.some((x) => x.plan.subjects?.includes("range") && !x.values.ev && !x.values.eq));
  const single = compile(input, p, { ...q, question: "只看这手，别看整体范围。" }, t, false);
  assert.ok(!single.contextualRange);
  const follow = compile(input, p, q, t, false, true);
  assert.equal(follow.passes.length, 1);
  assert.equal(readingCombo("4cQh"), "Qh4c");
  assert.equal(readingCombo("AdAc"), "AdAc");
  assert.equal(readingCombo("range"), "range");
});

test("a restricted explanation keeps permitted response rates when one sentence attempts a withheld claim", () => {
  const rows = [{ kind: "response", id: "r1", text: "全范围弃牌 8.37%。", required: true }];
  const data: Analysis = { scopeKey: "k", status: "ok", facts: [], gaps: [], displays: [] };
  const out = compose(
    {
      call: "teach",
      lead: "权益让策略有收益。",
      sections: [{ use: ["r1"], explain: "实际弃牌的权重很小，跟注占大部分。" }],
    },
    rows,
    data,
    [],
    valuePolicy("只看行动频率，不要 EV 和 EQ。"),
  );
  assert.equal(out.taught, true);
  assert.match(out.text, /8\.37%.*跟注占大部分/);
  assert.doesNotMatch(out.text, /权益|收益/);
});

test("previous named holdings stay anchored and tiny prior shares can only trigger a fresh read", () => {
  const prev = {
    combo: "Qd4c",
    seat: 0,
    path: here.id.path,
    facts: [{ subject: "4cQd", metric: "sharePct", value: 1e-10 }],
  } as unknown as Anchor;
  const t = resolveTargets("新旧两手差多少？", here);
  const ask = bindPrevious(
    { call: "workflow.run", tasks: [{ name: "values.compare", subjects: ["current", "4cQd"] }] },
    prev,
    here,
    t,
  );
  assert.equal(ask.previous, true);
  assert.deepEqual(ask.tasks?.[0].subjects, ["current"]);
  const explicit = resolveTargets("把现在这手跟 Qd4c 比较", here);
  const named = bindPrevious(
    { call: "workflow.run", tasks: [{ name: "values.compare", subjects: ["current", "4cQd"] }] },
    prev,
    here,
    explicit,
  );
  assert.equal(named.previous, undefined);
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
  const scope = explanationScope(rows, here.id.board);
  assert.equal(scope.valid("所以它更常下注。"), false);
});
