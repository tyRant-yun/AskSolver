import { describe, it, expect } from "vitest";
import type { ResearchTrace, Visual } from "../../contracts/research-agent";
import type { ResearchPresentation } from "../../contracts/research-presentation";
import {
  alignedComparison,
  organizeComparison,
  fallbackView,
} from "../../contracts/research-composition";
import { presentationRegistry } from "../../runtime/research/agent-presentation";

const studyA = "a".repeat(64),
  studyB = "b".repeat(64);
const turn = "901b62ed-ea7f-44e7-b28c-40b8d10ad652";
const hash = (n: number) => n.toString().repeat(64);
type Strategy = Extract<Visual, { kind: "strategy" }>;
const a: Strategy = {
  kind: "strategy",
  studyId: studyA,
  path: [],
  board: ["9c", "6s", "2d", "Ac", "3h"],
  seat: 0,
  potBb: 22.5,
  actions: ["check", "bet-to:1688"],
  frequencies: [0.7177339377888547, 0.2822660622111454],
  strategy: null,
  actionEv: null,
  ev: null,
  eq: null,
};
const b: Strategy = {
  ...a,
  studyId: studyB,
  frequencies: [0.5984578465252869, 0.40154215347471317],
};
const trace: ResearchTrace = {
  version: 1,
  turn,
  events: [
    {
      seq: 3,
      operation: "node.inspect",
      status: "ok",
      durationMs: 0,
      references: [{ studyId: studyA, path: [] }],
      receiptSha256: hash(3),
    },
    {
      seq: 4,
      operation: "node.inspect",
      status: "ok",
      durationMs: 1,
      references: [{ studyId: studyB, path: [] }],
      receiptSha256: hash(4),
    },
    {
      seq: 5,
      operation: "node.compare",
      status: "ok",
      durationMs: 1,
      references: [
        { studyId: studyA, path: [] },
        { studyId: studyB, path: [] },
      ],
      receiptSha256: hash(5),
    },
  ],
};
const p: ResearchPresentation = {
  turn,
  visuals: [
    { id: "e3", seq: 3, receiptSha256: hash(3), visualIndex: 0 },
    { id: "e4", seq: 4, receiptSha256: hash(4), visualIndex: 1 },
  ],
  knowledge: [],
  plan: {
    version: 1,
    blocks: [
      { kind: "evidence", ref: "e3", view: "frequency" },
      { kind: "evidence", ref: "e4", view: "frequency" },
    ],
  },
};
const q = "比较 +0pp 控制档和 +10pp 派生档同窗根节点OOP首注频率";
const denied: ResearchTrace = {
  ...trace,
  events: trace.events.map((e) =>
    e.seq === 5 ? { ...e, status: "error", code: "INCOMPARABLE" } : e,
  ),
};
describe("evidence-bound teaching composition", () => {
  it("organizes actual R6 pattern as one checked comparison without mutating saved plan", () => {
    const composed = organizeComparison(p, trace, [a, b], q);
    expect(composed.origin).toBe("application");
    expect(composed.plan.blocks).toEqual([
      { kind: "parallel", refs: ["e3", "e4"] },
    ]);
    expect(p.plan.blocks).toHaveLength(2);
    expect(((b.frequencies![1]! - a.frequencies![1]!) * 100).toFixed(2)).toBe(
      "11.93",
    );
  });
  it("does not coalesce mismatched menu, board, seat, combo, path or compare failure", () => {
    for (const other of [
      { ...b, actions: ["check", "bet-to:10"] },
      { ...b, board: ["9c", "6s", "2d", "Ac", "4h"] },
      { ...b, seat: 1 as const },
      { ...b, combo: "7s7h" },
      { ...b, path: [1] },
    ])
      expect(alignedComparison(a, other, trace)).toBe(false);
    expect(organizeComparison(p, denied, [a, b], q)).toBe(p);
    expect(organizeComparison(p, trace, [a, b], "只读出数字")).toBe(p);
    expect(organizeComparison(p, trace, [a, { ...b, path: [1] }], q)).toBe(p);
  });
  it("composes no-plan comparison only for bound current-turn unique pair", () => {
    const r = presentationRegistry();
    r.bindVisual(a, trace.events[0]);
    r.bindVisual(b, trace.events[1]);
    expect(r.compose(undefined, trace, [a, b], q)?.plan.blocks).toEqual([
      { kind: "parallel", refs: ["e3", "e4"] },
    ]);
    expect(r.compose(undefined, denied, [a, b], q)?.plan.blocks).toEqual([
      { kind: "missing", code: "INCOMPARABLE" },
    ]);
    expect(r.compose(undefined, trace, [a, { ...b }], q)).toBeUndefined();
    expect(
      r.compose(undefined, trace, [a, b], "不要图，只给数字"),
    ).toBeUndefined();
  });
  it("focus-specific EV/frequency fallback and ambiguous/combo mismatch negatives", () => {
    const v: Strategy = {
      ...a,
      combo: "7s7h",
      strategy: [0.5, 0.5],
      actionEv: [13, 13.03],
    };
    const f = {
      studyId: studyA,
      path: [],
      seat: 0 as const,
      panel: "strategy",
      combo: "7h7s",
    };
    expect(fallbackView("比较两种行动的EV", f, v)).toBe("ev");
    expect(fallbackView("这手大注频率多少", f, v)).toBe("frequency");
    expect(fallbackView("77的大注是否会比小注亏很多", f, v)).toBe("ev");
    expect(fallbackView("EV和频率各多少", f, v)).toBe("full");
    expect(fallbackView("为什么这里我还不能接？", f, v)).toBe("full");
    expect(fallbackView("我舍得扔吗？", f, {...v,actionEv:null})).toBe("frequency");
    expect(fallbackView("怎么打？", {...f,path:[1]}, v)).toBeUndefined();
    for (const question of [
      "只要文字，为什么不能跟注",
      "text only, should I call?",
      "说说理论",
      "只给数字，EV是多少",
      "比较控制档和派生档EV",
    ])
      expect(fallbackView(question, f, v)).toBeUndefined();
    expect(fallbackView("EV", { ...f, combo: "8h8s" }, v)).toBeUndefined();
    expect(fallbackView("EV", { ...f, studyId: studyB }, v)).toBeUndefined();
  });
});
