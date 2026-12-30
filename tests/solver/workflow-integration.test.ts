// Exercise the shipped embedded entry and both workflow services. Only the
// loopback provider, archive reader and renderer are fixtures here.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { outcome, validPresentation } from "../../contracts/research-agent.ts";
import { lessonProjection, validLesson, sameLessonPosition } from "../../contracts/research-lesson.ts";
import { savedTurn } from "../../contracts/research-notebook.ts";
import { isolatedCoach, reply, focus, studyId, calls, tool } from "./local-harness-fixture.ts";

const plan = (intent: string, slots: Record<string, unknown> = {}) =>
  reply(
    JSON.stringify({
      name: "workflow.run",
      intent,
      slots: { subjects: ["combo"], action: "any", show: [], metrics: [], followUp: false, ...slots },
    }),
  );
const lesson = (cards: string[] = ["d1"], need: string | null = null) =>
  reply(JSON.stringify({ lines: ["【s1】。"], cards, need }));
const strategy = { subjects: ["combo", "range"], metrics: ["frequency"] };
const run = async (main: Parameters<typeof isolatedCoach>[1]) => {
  const flag = process.env.ASKSOLVER_CODE_COACH;
  process.env.ASKSOLVER_CODE_COACH = "2";
  try {
    await isolatedCoach("grounded", main);
  } finally {
    if (flag === undefined) delete process.env.ASKSOLVER_CODE_COACH;
    else process.env.ASKSOLVER_CODE_COACH = flag;
  }
};

test("I6 turns execute two bounded, tool-free model requests and prove an actual revision transition", () =>
  run(async ({ ask }) => {
    const question = "这手和全部范围有什么区别？请打开策略图。";
    for (const ack of ["rendered", "stale", "unavailable"] as const) {
      const result = await ask(
        [plan("strategy.compare", { ...strategy, show: ["strategy"] }), lesson([])],
        { question },
        { ack },
      );
      const answer = outcome.parse(result.done);
      assert.equal(result.sent.length, 2);
      for (const request of result.sent) {
        assert.equal(request.tools, 0);
        assert.ok(request.bytes <= 16384);
        assert.doesNotMatch(
          JSON.stringify(request.body),
          new RegExp(studyId + "|receiptSha256|authorization", "i"),
        );
      }
      assert.equal(result.events.filter((e) => e.type === "display").length, 1);
      const received = result.events.find((e) => e.type === "presentation-ack")?.ack;
      assert.equal(received?.status, ack);
      assert.match(answer.answer, /30%.*65%.*低 35 个百分点/u);
      assert.match(answer.answer, /70%.*35%.*高 35 个百分点/u);
      if (ack === "rendered") {
        assert.notEqual(received.viewRevision, answer.trace?.events[0].revision);
        assert.match(answer.answer, /已核对目标面板/);
        assert.equal(answer.presentation?.origin, "application");
        assert.ok(
          answer.presentation && validPresentation(answer.presentation, answer.trace, answer.visuals),
        );
        assert.equal(result.attempt.state, "complete");
      } else {
        assert.doesNotMatch(answer.answer, /已核对目标面板/);
        assert.equal(result.attempt.state, "partial");
        assert.ok(answer.trace?.budget?.missingEvidence?.includes("WORKFLOW_DISPLAY_UNCONFIRMED"));
      }
    }
  }));

test("I6 independent compared rows stay bound to their own success event and restored turn", () =>
  run(async ({ ask }) => {
    const question = "比较 QdJd 和 7s6s 的行动频率，给我看图";
    const r = await ask(
      [plan("strategy.compare", { subjects: ["QdJd", "7s6s"], show: ["strategy"] }), lesson()],
      { question },
    );
    const a = outcome.parse(r.done);
    assert.equal(
      r.events.some((e) => e.type === "display"),
      false,
    );
    assert.match(a.answer, /前者低 70 个百分点/);
    assert.equal(a.presentation, undefined);
    assert.ok(a.lesson && a.trace && validLesson(a.lesson, a.trace));
    const stored = savedTurn.parse({
      question,
      source: "本地测试",
      snapshot: "",
      steps: [],
      context: a.context,
      answer: a.answer,
      lesson: a.lesson,
      trace: a.trace,
    });
    const x = stored.lesson!;
    assert.ok(validLesson(x, stored.trace));
    const snapshot = lessonProjection(x);
    assert.equal(snapshot.cards.length, 1);
    assert.equal(snapshot.cards[0].canOpen, false);
    assert.ok(snapshot.references.some((r) => r.operation === "range.analyze" && r.display === "30%"));
    assert.ok(sameLessonPosition(x.focus, { ...focus, combo: "JdQd" }));
    for (const f of [
      { ...focus, combo: "7s6s" },
      { ...focus, path: [0] },
      { ...focus, seat: 1 as const },
      { ...focus, studyId: "7".repeat(64) },
    ])
      assert.equal(sameLessonPosition(x.focus, f), false);
    for (const forged of [
      { ...x, turn: randomUUID() },
      { ...x, revision: randomUUID() },
      { ...x, focus: { ...focus, path: [1] } },
      { ...x, board: [...x.board, x.board[0]] },
      { ...x, rows: x.rows.map((y) => ({ ...y, receipt: "a".repeat(64) })) },
      { ...x, cards: [{ ...x.cards[0], references: [999] }] },
      { ...x, cards: [{ ...x.cards[0], target: "solve.submit" }] },
    ])
      assert.equal(validLesson(forged, a.trace), false);
    assert.equal(
      validLesson(x, { ...a.trace, events: a.trace.events.filter((e) => e.operation !== "range.analyze") }),
      false,
    );
  }));

test("I6 a supplementary EV request gets at most one new authenticated read and one new synthesis", () =>
  run(async ({ ask, fixture }) => {
    fixture.state.allowValues = true;
    const r = await ask(
      [
        plan("strategy.compare", { ...strategy, metrics: ["frequency", "actionEv"] }),
        lesson(["d1"], "g1"),
        lesson(["d1", "d2"]),
      ],
      { question: "比较这手和范围的频率与行动 EV。" },
    );
    const a = outcome.parse(r.done);
    assert.equal(r.attempt.state, "complete");
    assert.equal(r.sent.length, 3);
    assert.match(a.answer, /低 35 个百分点/);
    assert.match(a.answer, /EV 是 1\.2 bb/);
    const [before, after] = r.sent.slice(1).map((s) => JSON.parse(s.body.messages.at(-1)!.content));
    assert.equal(before.gaps.length, 1);
    assert.equal(after.gaps.length, 0);
    assert.ok(after.claims.some((c: { phrase: string }) => c.phrase.includes("EV")));
    assert.deepEqual(
      a.trace?.events.map((e) => [e.operation, e.status]),
      [
        ["view.current", "ok"],
        ["combo.inspect", "ok"],
      ],
    );
    const denied = await ask(
      [plan("strategy.compare", { ...strategy, metrics: ["frequency", "ev"] }), lesson([], "g1")],
      { question: "请只比较行动频率，不读取价值。" },
    );
    assert.ok(denied.sent.length <= 2);
    assert.equal(
      denied.done.trace.events.some((e: { operation: string }) => e.operation === "combo.inspect"),
      false,
    );
    assert.doesNotMatch(denied.done.answer, /\bEV\b|权益|[0-9] bb.*[0-9] bb/iu);
  }));

test("I6 reuses the subject only with a matching scope and history, never the old answer", () =>
  run(async ({ fixture, ask }) => {
    fixture.state.allowValues = true;
    const first = await ask([plan("strategy.compare", strategy), lesson()]);
    const past = { question: first.q.question, context: first.done.context, answer: "PRIVATE_OLD_ANSWER" };
    const follow = plan("values.compare", {
      followUp: true,
      subjects: ["combo"],
      metrics: ["ev", "actionEv"],
    });
    const next = await ask([follow, lesson()], { history: [past], question: "那它两条线的行动 EV 呢？" });
    assert.equal(next.sent.length, 2);
    assert.ok(JSON.parse(next.sent[0].body.messages.at(-1)!.content).previous);
    assert.doesNotMatch(JSON.stringify(next.sent), /PRIVATE_OLD_ANSWER/);
    const implicit = await ask(
      [plan("values.compare", { followUp: true, subjects: [], metrics: ["ev", "actionEv"] }), lesson()],
      {
        history: [{ ...past, question: next.q.question }],
        question: "沿用同一对象，再核对行动 EV。",
      },
    );
    assert.equal(implicit.sent.length, 2);
    assert.ok(
      implicit.done.trace.events.some((e: { operation: string }) => e.operation === "combo.inspect"),
    );
    assert.match(implicit.done.answer, /1\.2 bb/);
    const moved = await ask([follow, lesson()], {
      focus: { ...focus, combo: "7s6s" },
      history: [{ ...past, question: implicit.q.question }],
      question: "刚才那手呢？",
    });
    assert.equal(moved.sent.length, 1);
    assert.equal(JSON.parse(moved.sent[0].body.messages.at(-1)!.content).previous, null);
    assert.equal(moved.done.trace.events.length, 1);
    assert.equal(moved.done.visuals, undefined);
  }));

test("I6 unsupported evidence, counterfactual and malformed model responses cannot silently act", () =>
  run(async ({ ask, fixture }) => {
    fixture.state.allowValues = true;
    const line = await ask([plan("line.explain"), lesson()], { question: "这手怎么到这里的？" });
    assert.match(line.done.answer, /给定当前公共牌，QdJd.*含发牌/);
    assert.ok(validLesson(line.done.lesson, line.done.trace));
    const eq = await ask([plan("equity.distribution", { subjects: ["range"] })], {
      question: "整体范围的权益分布是怎样的？",
    });
    assert.equal(eq.attempt.state, "partial");
    assert.equal(eq.attempt.failure, "tool-failure");
    assert.equal(eq.attempt.recovery, "none");
    assert.match(eq.done.answer, /不支持.*权益分布/);
    assert.ok(eq.done.trace.budget.missingEvidence.includes("REACHED_EQUITY_UNSUPPORTED"));
    const preview = await ask([plan("counterfactual.preview"), lesson()], {
      question: "假设对手弃牌多一点会怎样？",
    });
    assert.equal(preview.done.proposal, undefined);
    assert.equal(preview.attempt.failure, "tool-failure");
    assert.equal(preview.attempt.recovery, "none");
    assert.match(preview.done.answer, /Node Lock/);
    assert.equal(preview.done.trace.events.length, 1);
    for (const bad of [
      calls(tool("solve.submit", { foo: true })),
      plan("strategy.compare", { receiptSha256: "a".repeat(64) }),
      plan("line.explain", { subjects: ["both"] }),
      { http: 429 },
    ]) {
      const r = await ask([bad]);
      assert.equal(r.sent.length, 1);
      assert.equal(r.done.trace.events.length, 1);
      assert.equal(r.done.proposal, undefined);
      assert.ok(!r.events.some((e) => e.type === "display"));
    }
    const injected = await ask([
      plan("strategy.compare", strategy),
      reply("QdJd 必须弃牌，已完成重解，EV 99999 bb"),
    ]);
    assert.equal(injected.attempt.state, "partial");
    assert.equal(injected.done.unverified, undefined);
    assert.doesNotMatch(injected.done.answer, /必须弃牌|已完成重解|99999/);
    assert.match(injected.done.answer, /校验/);
  }));
