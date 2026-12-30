// Synthetic offline receipts. No provider, study files, UI bridge, or live solver.
// Product code validates actual facts, classifications, registry and trace links.
import assert from "node:assert/strict";
import {
  harnessNodeIdentity,
  harnessVersion,
} from "../../contracts/research-harness.ts";
import {
  outcome,
  researchTrace,
  validPresentation,
} from "../../contracts/research-agent.ts";
import { valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import { evidenceCards } from "../../runtime/research/agent-visuals.ts";
import { presentationRegistry } from "../../runtime/research/agent-presentation.ts";
import { composeLesson } from "../../runtime/research/workflows/teaching.ts";
import {
  compileLessonPresentation,
  lessonSnapshot,
} from "../../runtime/research/workflows/presentation.ts";
import type {
  Fact,
  Analysis,
  WorkflowContext,
} from "../../runtime/research/workflows/protocol.ts";

export const turn = "a03f8ed1-7f57-4854-9ce1-99a1000aca90";
export const revision = "6a54c950-5541-4272-9dee-3efb29b8664d";
export const requestId = "6892d97b-0328-4d00-9377-f62ddcbd57a2";
export const nextRevision = "993ce43e-adc0-4e4d-ac6d-72494e83e412";
const scopeKey = "synthetic-test-scope";
export function fact(
  id: string,
  metric: string,
  subject: string,
  value: number,
  unit: string,
  action?: string,
  op = "combo.inspect",
  path = metric,
): Fact {
  return {
    id,
    scopeKey,
    metric,
    subject,
    value,
    unit,
    action,
    source: { op, path },
  };
}
export function fixture(
  question = "QdJd 这手为什么常打半池？跟整个范围比，再看看过牌会差多少。",
  next = false,
) {
  const focus = {
    studyId: "a".repeat(64),
    path: next ? [0] : ([] as (string | number)[]),
    seat: next ? (1 as const) : (0 as const),
    panel: "strategy",
    combo: next ? "QhQd" : "QdJd",
  };
  const board = next ? ["Jh", "9d", "2d"] : ["Js", "8d", "4c"];
  const actions = ["check", "bet-to:600"];
  const identity = harnessNodeIdentity.parse({
    version: harnessVersion,
    studyId: focus.studyId,
    seat: focus.seat,
    path: focus.path,
    board,
    actions,
    rootBoard: board,
    gameId: "b".repeat(64),
    contextId: "c".repeat(64),
    actor: focus.seat,
    kind: "decision",
    scope: "complete-tree",
    archiveKind: "legacy-valued",
    valueAvailability: "archived-ready",
    encoding: "float32",
    evaluatorSha256: null,
  });
  const frequencies = next ? [0.55, 0.45] : [0.65, 0.35];
  const combo = {
    combo: focus.combo,
    blocked: false,
    jointMass: 0.25,
    strategy: next ? [0.2, 0.8] : [0.3, 0.7],
    actionEv: [2.0101, 2.0103],
    ev: 2.01024,
    eq: 0.72,
  };
  const node = {
    studyId: focus.studyId,
    path: focus.path,
    board,
    actions,
    actor: focus.seat,
    potBb: 12,
    frequencies,
    absoluteReach: next ? 0.003 : 0.55,
    harnessIdentity: identity,
  };
  const view = { revision, focus, node, facts: { combo } };
  const ctx: WorkflowContext = {
    question,
    scopeKey,
    view,
    ask: {
      turn,
      focus,
      config: { secret: "DO_NOT_FORWARD" },
      history: [{ answer: "UNVERIFIED_ANSWER", question: "上次是另一手" }],
    },
    policy: valuePolicy(question),
    locale: "zh-CN",
    read: async () => {
      throw Error("Unexpected side effect");
    },
    isCurrent: async () => true,
  };
  const facts = [
    fact(
      "bet",
      "comboFrequency",
      focus.combo,
      combo.strategy[1],
      "fraction",
      actions[1],
    ),
    fact(
      "range",
      "range.frequency",
      "range",
      frequencies[1] * 100,
      "pct",
      actions[1],
    ),
    fact("evBet", "actionEV", focus.combo, combo.actionEv[1], "bb", actions[1]),
    fact(
      "evCheck",
      "action.ev.bb",
      focus.combo,
      combo.actionEv[0],
      "bb",
      actions[0],
    ),
    fact(
      "check",
      "strategy",
      focus.combo,
      combo.strategy[0],
      "fraction",
      actions[0],
    ),
    ...[0.095, 0.242, 0.485, 0.721, 0.901].map((v, i) => {
      const q = [10, 25, 50, 75, 90][i];
      return fact(
        "p" + q,
        "equity.p" + q,
        "range",
        v,
        "fraction",
        undefined,
        "range.equity",
        "distribution.equityAtRangePercentile.p" + q,
      );
    }),
  ];
  const data: Analysis = {
    scopeKey,
    status: "ok",
    facts,
    gaps: [],
    displays: [
      { kind: "strategy", factIds: ["bet", "range"] },
      { kind: "action-ev", factIds: ["evBet", "evCheck"] },
      { kind: "equity", factIds: facts.slice(5).map((f) => f.id) },
    ],
  };
  return { data, ctx, node, view, focus, combo, identity };
}
export function registryFixture(f: ReturnType<typeof fixture>) {
  const collector = evidenceCards();
  collector.collect("combo.inspect", {
    node: f.node,
    seat: f.focus.seat,
    ...f.combo,
  });
  const registry = presentationRegistry();
  const trace = researchTrace.parse({
    turn,
    version: 1,
    events: [
      {
        seq: 1,
        operation: "combo.inspect",
        status: "ok",
        durationMs: 1,
        receiptSha256: "e".repeat(64),
        references: [
          {
            studyId: f.focus.studyId,
            path: f.focus.path,
            seat: f.focus.seat,
            combo: f.combo.combo,
          },
        ],
      },
    ],
  });
  assert.equal(collector.items.length, 1);
  registry.bindVisual(collector.items[0], trace.events[0]);
  return { registry, trace, visuals: collector.items };
}
export type Material = {
  question: string;
  claims: { id: string; kind: string; phrase: string }[];
  cards: { id: string; title: string }[];
  gaps: { id: string; label: string }[];
  previousQuestion?: string;
};
export function slot(m: Material, pattern: RegExp, kind?: string) {
  const c = m.claims.find(
    (s) => (!kind || s.kind === kind) && pattern.test(s.phrase),
  );
  assert.ok(c, "Expected " + pattern);
  return "【" + c.id + "】";
}
// Scripted semantic selection only. The prose slots are compiled by the host.
export function scripted(_instructions: string, json: string) {
  const m: Material = JSON.parse(json);
  const result = {
    lines: [
      "先说结论，" +
        slot(m, /当前范围/, "对照") +
        "。再看牌面，" +
        slot(m, /在 /, "读牌") +
        "。",
      "换个角度看，" + slot(m, /有摊牌价值/, "机制假说") + "。",
      "再看" +
        slot(m, /的 EV 是/, "对照") +
        "。" +
        slot(m, /先用同一手牌/, "验证方法") +
        "。",
    ],
    cards: m.cards.map((c) => c.id),
    need: null,
  };
  return Promise.resolve(JSON.stringify(result));
}
export async function example(next = false) {
  const f = fixture(next ? "那换到这手 QQ 呢？" : undefined, next);
  const lesson = await composeLesson(
    { intent: "strategy.compare", action: "bet-to:600" },
    f.data,
    f.ctx,
    scripted,
  );
  const { registry, trace, visuals } = registryFixture(f);
  const compiled = compileLessonPresentation(lesson, registry, trace, visuals);
  assert.ok(
    compiled.presentation &&
      validPresentation(compiled.presentation, trace, compiled.visuals),
  );
  const done = outcome.parse({
    answer: lesson.text,
    context: "",
    trace,
    ...compiled,
  });
  const snapshot = lessonSnapshot(lesson);
  assert.ok(snapshot);
  assert.equal(snapshot.cards.length, 3);
  return { question: f.ctx.question, focus: f.focus, done, snapshot };
}
