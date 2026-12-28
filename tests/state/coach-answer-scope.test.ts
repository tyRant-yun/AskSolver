import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  harnessNodeIdentity,
  harnessVersion,
  turnAttempt,
} from "../../contracts/research-harness";
import {
  coachEvidenceEvent,
  hasGroupFrequencies,
} from "../../contracts/research-coach";
import { visual } from "../../contracts/research-agent";
import { studyNode, type StudyRow } from "../../contracts/solver/offline-study";
import { rangeAnalyzeQuery } from "../../contracts/research-matrix";
import { analyzeRange } from "../../runtime/research/range-matrix";
import { turnBudget } from "../../runtime/research/turn-budget";
import { comboHand, comboKey } from "../../src/modules/analysis/workbench-data";
import { AgentResult } from "../../src/modules/analysis/AgentResult";
import { actionCheck, HandEvCheck } from "../../src/modules/analysis/CoachContributions";
import {
  coachCoverage,
  rangeGap,
} from "../../src/modules/analysis/coach-coverage";
import type { Turn } from "../../src/modules/analysis/agent-history";
import { archiveReadings } from "../../src/modules/analysis/coach-archive";
import { coachStepEvent } from "../../contracts/research-steps";
import { StepFacts } from "../../src/modules/analysis/CoachReadouts";
import {
  getProbabilityUnit,
  setProbabilityUnit,
} from "../../src/modules/analysis/probability-display";

const target = {
  studyId: "a".repeat(64),
  path: [1, 0, "Kc"],
  seat: 0 as const,
};
const node = studyNode.parse({
  gameId: "b".repeat(64),
  path: target.path,
  board: ["8s", "5d", "2h", "Kc"],
  kind: "decision",
  actor: 0,
  actions: ["check", "bet-to:600"],
  potBb: 12,
  absoluteReach: 0.01,
  frequencies: [0.625, 0.375],
  ev: [null, null],
  eq: [null, null],
  eqr: [null, null],
});
const identity = harnessNodeIdentity.parse({
  ...target,
  version: harnessVersion,
  gameId: node.gameId,
  contextId: "c".repeat(64),
  board: node.board,
  rootBoard: node.board.slice(0, 3),
  kind: node.kind,
  actor: node.actor,
  actions: node.actions,
  archiveKind: "legacy-valued",
  scope: "complete-tree",
  encoding: "fixture",
  valueAvailability: "stored-deferred",
  evaluatorSha256: null,
});
function row(combo: string, jointMass: number, bet: number): StudyRow {
  return {
    combo,
    handClass: comboHand(combo),
    jointMass,
    reach: jointMass / 4,
    opponentMass: 4,
    blocked: false,
    strategy: jointMass ? [1 - bet, bet] : null,
    actionEv: null,
    eq: null,
    ev: null,
    eqr: null,
    bestEvBb: null,
    actionLossBb: null,
    strategyLossBb: null,
  };
}
function fixture(unfiltered = false, withAbsent = false): Turn {
  const rows = [
    row("7h6h", 3, 0.8),
    row("7d6d", 1, 0.2),
    row("Qd9s", 4, 0.1),
    row("Qh9h", 0, 0),
  ];
  const data = analyzeRange(
    rangeAnalyzeQuery.parse({
      ...target,
      groups: unfiltered
        ? [{ id: "all", filter: { allOf: [] } }]
        : [
            ...(withAbsent
              ? [
                  {
                    id: "absent",
                    filter: { allOf: [{ kind: "hand-class", hands: ["TT"] }] },
                  },
                ]
              : []),
            ...["direct", "none"].map((draw) => ({
              id: draw,
              filter: {
                allOf: [
                  { kind: "made", street: "current", made: "high-card" },
                  { kind: "straight-draw", street: "current", draw },
                ],
              },
            })),
          ],
    }),
    {
      identity,
      report: { node, seat: 0, rows, jointMass: 8 },
      sourceQuality: "unknown",
      rootRelativeReach: node.absoluteReach,
      sourceLineReach: null,
      reads: 1,
      cache: "read",
    },
  );
  const turn = randomUUID(),
    attempt = randomUUID();
  const ref = {
    identity,
    operation: "range.analyze",
    querySha256: data.proof.querySha256,
    receiptSha256: "d".repeat(64),
    read: "authenticated",
  };
  const view = {
    ...ref,
    operation: "view.current",
    receiptSha256: "e".repeat(64),
  };
  const step = coachStepEvent.parse({
    type: "coach-step",
    turn,
    attempt,
    ref: view,
    potBb: node.potBb,
    absoluteReach: node.absoluteReach,
    frequencies: node.frequencies,
    quality: "unknown",
  });
  const question = unfiltered
    ? "这里整体怎么打？"
    : "转牌哪些牌适合继续下注？按策略分组讲讲。";
  const budget = turnBudget(
    { provider: "compatible", model: "fixture", key: "" },
    question,
  );
  budget.markIncomplete();
  budget.noteMissing(rangeGap);
  const record: Turn = {
    id: 1,
    question,
    snapshot: "",
    source: "fixture",
    location: "",
    steps: [],
    outcome: {
      answer: "先看带顺听的高牌。\n\n被跟后还有机会成顺。",
      context: "fixture",
      trace: {
        version: 1,
        turn,
        budget: budget.receipt(),
        events: [view, ref].map((r, i) => ({
          seq: i + 1,
          operation: r.operation,
          receiptSha256: r.receiptSha256,
          status: "ok",
          references: [target],
          durationMs: 1,
        })),
      },
    },
    verifiedSteps: [step],
    coachEvidence: [
      coachEvidenceEvent.parse({ type: "coach-evidence", turn, ref, data }),
    ],
    attempt: turnAttempt.parse({
      version: harnessVersion,
      conversation: randomUUID(),
      turn,
      attempt,
      parentAttempt: null,
      state: "partial",
      failure: "tool-failure",
      authorizationScopeSha256: "f".repeat(64),
      frozenIdentity: identity,
      viewRevision: null,
      coverage: {
        state: "partial",
        verified: [ref.receiptSha256, view.receiptSha256],
        missing: [rangeGap],
      },
      budget: budget.receipt(),
      evidence: [view, ref],
      sideEffectIds: [],
      recovery: "none",
    }),
  };
  record.archive = archiveReadings(record);
  return record;
}
const props = {
  focus: null,
  disabled: false,
  display: { current: () => null, show: async () => null },
  waiting: false,
  edit: () => {},
};
function render(t: Turn) {
  const coverage = coachCoverage(t);
  return renderToStaticMarkup(
    createElement(AgentResult, {
      ...props,
      outcome: t.outcome,
      coverage,
      question: t.question,
    }),
  );
}

describe("Observed strategy has a narrower scope than full legal coverage", () => {
  it("shows own and joint weights separately from node reach and keeps another seat's action menu out of the answer", () => {
    const step = fixture().verifiedSteps![0];
    const hand = coachStepEvent.parse({ ...step, hand: row("7h6h", 3, 0.8) });
    const html = renderToStaticMarkup(
      createElement(StepFacts, { steps: [hand] }),
    );
    expect(html).toContain("本手自身权重 0.75");
    expect(html).toContain("相容对手权重 4");
    expect(html).toContain("联合权重 3");
    expect(html).toContain("含发牌） 1%");
    expect(html).toContain("80%");
    expect(html).not.toContain("75%");
    const other = coachStepEvent.parse({
      ...step,
      ref: { ...step.ref, identity: { ...step.ref.identity, seat: 1 } },
    });
    const otherHtml = renderToStaticMarkup(
      createElement(StepFacts, { steps: [other] }),
    );
    expect(otherHtml).toContain("当前查看席没有行动频率");
    expect(otherHtml).not.toContain("37.5%");
  });
  it("keeps the partial gate and renders distinct checked node and weighted group frequencies before a location ACK", () => {
    const t = fixture();
    const html = render(t);
    expect(html).toContain('data-agent-coverage="partial"');
    expect(html).toContain('data-source-rendered="false"');
    expect(html).not.toContain("本轮未完整回答");
    expect(html.indexOf("先看带顺听")).toBeLessThan(
      html.indexOf("组内频率已核实"),
    );
    for (const s of [
      "仅统计档内可查组合",
      "高牌",
      "37.5%",
      "65%",
      "10%",
      "2 有效组合",
      "1 档内组合联合到达权重为零",
      "本次未读取",
      "源策略精度未知",
    ])
      expect(html).toContain(s);
    expect(html).not.toContain("32.5%");
    expect(html).toContain('data-combo-example="' + comboKey("7h6h") + '"');
    expect(html).toContain("80%");
    expect(html).not.toContain('data-combo-example="' + comboKey("Qh9h") + '"');
    expect(t.attempt?.state).toBe("partial");
    expect(
      render({ ...t, attempt: undefined, coachEvidence: undefined }),
    ).toContain("组内频率已核实");
    t.archive!.facts[0].ref.identity.path = [0, 1, "Kc"];
    expect(render(t)).not.toContain("37.5%");
  });
  it("separates defense, action value and display gaps", () => {
    const t = fixture();
    t.attempt!.coverage.missing = ["VALUE_ACTION_UNAVAILABLE", "DISPLAY_UNCONFIRMED"];
    const text = render(t);
    expect(text).toContain("目标节点的行动 EV 未核实");
    expect(text).toContain("未确认工作台已展示目标手牌");
    expect(text).not.toContain("未核实面对该下注的全范围频率");
    t.attempt!.coverage.missing = ["DEFENSE_RANGE_UNAVAILABLE"];
    expect(render(t)).toContain("未核实面对该下注的全范围频率");
  });
  it("changes reach and share units without rescaling action or example frequencies", () => {
    const before = getProbabilityUnit();
    try {
      setProbabilityUnit("‰");
      const text = render(fixture());
      expect(text).toContain("占档内可查范围 500‰");
      expect(text).toContain("含发牌） 10‰");
      for (const p of ["37.5%", "65%", "10%", "80%"]) expect(text).toContain(p);
    } finally {
      setProbabilityUnit(before);
    }
  });
  it("fails closed for removed proof, extra gaps, zero reach, sampled rows and conflicting denominators", () => {
    const t = fixture();
    const reading = t.coachEvidence![0];
    expect(render({ ...t, coachEvidence: [] })).toContain("本轮未完整回答");
    expect(
      render({ ...t, coachEvidence: [{ ...reading, turn: randomUUID() }] }),
    ).not.toContain("组内频率已核实");
    for (const code of [
      "GROUP_EVIDENCE_UNAVAILABLE",
      "VALUE_UNAVAILABLE",
      "EVIDENCE_MISMATCH",
    ]) {
      const other = structuredClone(t);
      other.attempt!.coverage.missing.push(code);
      expect(render(other)).toContain("本轮未完整回答");
    }
    const copied = structuredClone(reading);
    copied.data.proof.projection = "sampled";
    expect(hasGroupFrequencies(copied)).toBe(false);
    if (!("groups" in reading.data)) throw Error("analyze fixture");
    const g = reading.data.groups[0];
    g.actions[1].observedRangeContribution = { state: "ready", value: 0.65 };
    expect(coachCoverage(t).observed).toBe(false);
    expect(render(t)).toContain("未能核对行动频率与分母");
    expect(render(t)).not.toContain("65%");
    g.actions[1].observedRangeContribution = { state: "ready", value: 0.325 };
    expect(coachCoverage(t).observed).toBe(true);
    g.coverage.jointMass = 0;
    expect(coachCoverage(t).observed).toBe(false);
  });
  it("keeps checked groups visible when a supplemental group has no archived combinations", () => {
    const t = fixture(false, true);
    expect(coachCoverage(t).observed).toBe(true);
    const text = render(t);
    expect(text).toContain("部分分组没有可查组合");
    expect(text).toContain("组内频率已核实");
    expect(text).not.toContain("本轮未完整回答");
  });
  it("labels unfiltered observed rates separately from within-group evidence", () => {
    const t = fixture(true);
    expect(render(t)).toContain("档内行动频率已核实");
    expect(render(t)).not.toContain("组内频率已核实");
  });
});

it("checks signed contributions against a same-combo action, never filling missing or range EV", () => {
  const s = {
    version: "coach-contributions/1" as const,
    key: "study-" + target.studyId,
    path: "1.0.14",
    physicalPath: target.path,
    board: node.board,
    seat: target.seat,
    combo: "7d6d",
    actions: node.actions,
    weights: [0.8, 0.2],
    fixed: false,
    nodeEv: 3.84,
    totalEv: 3.84,
    parts: [
      { action: 0, outcome: "showdown" as const, probability: 0.5, ev: 3 },
      {
        action: 0,
        outcome: "opponentFold" as const,
        probability: 0.1,
        ev: 0.35,
      },
      { action: 0, outcome: "fold" as const, probability: 0.2, ev: -0.15 },
      { action: 1, outcome: "showdown" as const, probability: 0.2, ev: 0.64 },
    ],
  };
  const v = visual.parse({
    ...target,
    kind: "strategy",
    combo: s.combo,
    board: s.board,
    actions: s.actions,
    strategy: s.weights,
    frequencies: node.frequencies,
    ev: s.nodeEv,
    eq: null,
    potBb: 12,
    actionEv: [4, 3.2],
    contributions: s,
  });
  const answer = (actionEv: number[] | null) =>
    renderToStaticMarkup(
      createElement(AgentResult, {
        ...props,
        outcome: {
          answer: "这手的过牌收益主要来自摊牌。",
          context: "fixture",
          visuals: [visual.parse({ ...v, actionEv })],
        },
      }),
    );
  const html = answer([4, 3.2]);
  const call = (ev:number|null) => renderToStaticMarkup(createElement(HandEvCheck, {
    question:"跟进去的钱是怎么亏掉的？",
    visuals:[visual.parse({...v,actions:["fold","call"],actionEv:[4,ev],
      contributions:{...s,actions:["fold","call"]}})],
  }));
  expect(call(3.2)).toContain("摊牌 +3.200 bb");
  expect(call(3.2)).toContain("跟注频率 20%");
  expect(call(null)).toBe("");
  expect(call(4)).toBe("");
  expect(html).toContain("整手策略 EV +3.840 bb");
  expect(html).toContain("摊牌 +3 bb · 对手弃牌 +0.35 bb · 本方弃牌 -0.15 bb");
  expect(html).toContain("+3.200 bb ÷ 80% ≈ 动作 EV +4.000 bb");
  expect(html).toContain("未新增投入摊牌");
  expect(html).toContain("联合概率");
  expect(answer(null)).toContain("没有动作 EV 读数，无法复核");
  expect(answer([3.2, 4])).toContain("贡献与动作 EV 读数不符");
  expect(answer(null)).not.toContain("≈ 动作 EV");
  expect(answer([3.2, 4])).not.toContain("≈ 动作 EV");
  expect(actionCheck(s, 0, null)).toBeUndefined();
  expect(actionCheck(s, 0, 3.2)).toBeUndefined();
  expect(actionCheck({ ...s, combo: null }, 0, 4)).toBeUndefined();
  expect(actionCheck({ ...s, weights: [0, 1] }, 0, 4)).toBeUndefined();
});
