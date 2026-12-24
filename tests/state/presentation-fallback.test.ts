import { describe, it, expect } from "vitest";
import type { ResearchTrace, Visual } from "../../contracts/research-agent";
import {
  readingComparison,
  retainInitialComparison,
  fallbackView,
} from "../../contracts/research-composition";
import { evidenceCards } from "../../runtime/research/agent-visuals";
import { presentationRegistry } from "../../runtime/research/agent-presentation";
const h = (x: string) => x.repeat(64);
const studyA = h("a"),
  studyB = h("b");
const node = {
  studyId: studyA,
  path: [],
  board: ["9c", "6s", "2d", "Ac", "3h"],
  actor: 0,
  potBb: 22.5,
  actions: ["check", "bet-to:1688"],
  frequencies: [0.7177339377888547, 0.2822660622111454],
  absoluteReach: 1,
  ev: [12.059348, 10.440652],
  gameId: h("c"),
  scope: "complete-subtree",
  mode: "equilibrium",
  weighting: "compatible-joint-reach",
  reachBasis: "study-root",
  units: { amount: "cbb", ev: "display-bb", frequency: "fraction" },
  source: {
    referenceStudyId: h("d"),
    referenceRoot: [0, 0, "Ac", 0, 0, "3h"],
    referencePath: [0, 0, "Ac", 0, 0, "3h", 1],
    referencePolicy: "exact",
    referenceEncoding: "raw-average-fp32",
    inputSha256: h("e"),
    manifestSha256: h("d"),
  },
};
type Strategy = Extract<Visual, { kind: "strategy" }>;
const turn = "901b62ed-ea7f-44e7-b28c-40b8d10ad652";
const evt = (seq: number, v: Strategy, operation = "node.inspect") => ({
  seq,
  operation,
  status: "ok" as const,
  durationMs: 1,
  references: [
    { studyId: v.studyId, path: v.path, seat: v.seat, combo: v.combo },
  ],
  receiptSha256: String(seq).repeat(64),
});
const read = (n: unknown) => {
  const c = evidenceCards();
  c.collect("node.inspect", n);
  return c.items[0] as Strategy;
};
describe("production fallback for absent model layout", () => {
  it("uses verified same source window for root and target observations, without a node.compare receipt", () => {
    const a = read(node),
      b = read({
        ...node,
        studyId: studyB,
        frequencies: [0.5984578465252869, 0.40154215347471317],
        ev: [12.593778, 9.906222],
      });
    const c = read({
        ...node,
        path: [1],
        actor: 1,
        potBb: 39.38,
        actions: ["fold", "call"],
        frequencies: [0.54748, 0.45252],
      }),
      d = read({
        ...node,
        studyId: studyB,
        path: [1],
        actor: 1,
        potBb: 39.38,
        actions: ["fold", "call"],
        frequencies: [0.60197, 0.39803],
      });
    const visuals = [a, b, c, d],
      trace: ResearchTrace = {
        version: 1,
        turn,
        events: visuals.map((v, i) => evt(i + 1, v)),
      };
    const r = presentationRegistry();
    visuals.forEach((v, i) => r.bindVisual(v, trace.events[i]));
    expect(a.comparisonWindow).toBeTruthy();
    expect(a.comparisonWindow).toBe(b.comparisonWindow);
    expect(readingComparison(a, b, trace)).toBe("observed");
    const plan = r.compose(
      undefined,
      trace,
      visuals,
      "比较控制档和派生档同窗根节点首注频率及实际弃牌频率",
      { studyId: studyA, path: [], seat: 0, panel: "strategy" },
    );
    expect(plan?.origin).toBe("application");
    expect(plan?.plan.blocks).toEqual([
      { kind: "parallel", refs: ["e1", "e2"] },
      { kind: "parallel", refs: ["e3", "e4"] },
    ]);
    expect(b.seatEv).toBe(12.593778);
    for (const changed of [
      read({
        ...node,
        studyId: studyB,
        source: { ...node.source, referenceRoot: [0, 1] },
      }),
      read({ ...node, studyId: studyB, weighting: "unknown" }),
      { ...b, potBb: 23 },
      { ...b, actions: ["check", "bet-to:1"] },
      { ...b, path: [1] },
    ])
      expect(readingComparison(a, changed, trace)).toBeUndefined();
    expect(
      readingComparison(a, b, { ...trace, events: trace.events.slice(1) }),
    ).toBeUndefined();
    expect(
      readingComparison(a, b, {
        ...trace,
        events: [
          ...trace.events,
          {
            seq: 5,
            operation: "node.compare",
            status: "error",
            code: "INCOMPARABLE",
            durationMs: 1,
            references: [],
          },
        ],
      }),
    ).toBeUndefined();
  });
  it("projects a target only at its exact current node and matching actual frequency", () => {
    const base = {
      ...node,
      path: [1],
      actor: 1,
      actions: ["fold", "call"],
      frequencies: [0.6, 0.4],
      metricFacts: {
        quality: {
          lock: {
            targets: [
              {
                path: [1],
                kind: "aggregate",
                action: "fold",
                target: 0.65,
                achieved: 0.6,
              },
            ],
          },
        },
      },
    };
    expect(read(base).lockTarget).toEqual({
      action: "fold",
      target: 0.65,
      achieved: 0.6,
    });
    expect(read({ ...base, path: [] }).lockTarget).toBeUndefined();
    expect(
      read({ ...base, frequencies: [0.61, 0.39] }).lockTarget,
    ).toBeUndefined();
  });
  it("keeps only two explicitly named live combos at one node, no old or blocked zero fallback", () => {
    const a: Strategy = {
      ...read(node),
      combo: "7d7h",
      strategy: [0.2, 0.8],
      actionEv: [7, 8],
    };
    const b: Strategy = {
      ...a,
      combo: "7s8s",
      strategy: [0.7, 0.3],
      actionEv: [8, 7],
    };
    const t: ResearchTrace = {
      version: 1,
      turn,
      events: [evt(1, a, "view.current"), evt(2, b, "combo.inspect")],
    };
    const q = "7h7d 和 8s7s 的听牌作区分";
    expect(retainInitialComparison(q, a, b, t)).toBe(true);
    expect(retainInitialComparison("我已换成8s7s", a, b, t)).toBe(false);
    expect(retainInitialComparison(q, a, { ...b, studyId: studyB }, t)).toBe(
      false,
    );
    expect(
      retainInitialComparison(q, a, b, { ...t, events: t.events.slice(1) }),
    ).toBe(false);
    const r = presentationRegistry();
    r.bindVisual(a, t.events[0]);
    r.bindVisual(b, t.events[1]);
    expect(r.compose(undefined, t, [a, b], q)?.plan.blocks).toEqual([
      { kind: "parallel", refs: ["e1", "e2"] },
    ]);
  });
  it("prefers a real chance receipt and does not reuse a strategy when it is missing", () => {
    const a = read(node);
    const chance: Visual = {
      kind: "chance",
      studyId: studyA,
      path: [0, 0],
      board: ["9c", "6s", "2d"],
      cards: [
        { card: "2c", probability: 0.0221 },
        { card: "Ah", probability: 0.01655 },
      ],
    };
    const t: ResearchTrace = {
      version: 1,
      turn,
      events: [
        evt(1, a),
        {
          seq: 2,
          operation: "chance.report",
          status: "ok",
          durationMs: 1,
          references: [{ studyId: studyA, path: [0, 0] }],
          receiptSha256: h("2"),
        },
      ],
    };
    const q = "双过牌后发牌概率？带我到公共牌报告解释",
      f = { studyId: studyA, path: [], seat: 0 as const, panel: "strategy" };
    const r = presentationRegistry();
    r.bindVisual(a, t.events[0]);
    r.bindVisual(chance, t.events[1]);
    expect(r.compose(undefined, t, [a, chance], q, f)?.plan.blocks).toEqual([
      { kind: "evidence", ref: "e2", view: "full" },
    ]);
    expect(
      r.compose(
        undefined,
        { ...t, events: t.events.slice(0, 1) },
        [a, chance],
        q,
        f,
      ),
    ).toBeUndefined();
    expect(r.compose(undefined, t, [a], q, f)).toBeUndefined();
    expect(fallbackView("频率和行动EV", f, a)).toBe("frequency");
  });
});
