import { describe, it, expect } from "vitest";
import { evidenceCards } from "../../runtime/research/agent-visuals";
import {
  evidenceTarget,
  matchesLocatedFocus,
} from "../../src/modules/analysis/evidence-target";
import { visual } from "../../contracts/research-agent";
const studyId = "a".repeat(64);
const node = {
  studyId,
  path: [],
  board: ["9c", "6s", "2d"],
  actor: 0,
  potBb: 22.5,
  actions: ["check", "bet-to:1688"],
  frequencies: [0.5, 0.5],
  absoluteReach: 1,
};
describe("semantic evidence product targets", () => {
  it("confirms semantic card path rather than physical renderer coordinate", () => {
    const command = {
      id: "901b62ed-ea7f-44e7-b28c-40b8d10ad652",
      study: "study-" + studyId,
      initialPath: "0.0.22",
      panel: "ev" as const,
      seat: 0 as const,
      combo: "7h7d",
    };
    const focus = {
      studyId,
      path: [0, 0, "Ac"],
      panel: "ev",
      seat: 0 as const,
      combo: "7d7h",
    };
    expect(matchesLocatedFocus(focus, command, [0, 0, "Ac"])).toBe(true);
    expect(
      matchesLocatedFocus({ ...focus, path: [0, 0, "Ad"] }, command, [
        0,
        0,
        "Ac",
      ]),
    ).toBe(false);
    expect(
      matchesLocatedFocus({ ...focus, panel: "strategy" }, command, [
        0,
        0,
        "Ac",
      ]),
    ).toBe(false);
    expect(
      matchesLocatedFocus({ ...focus, combo: "8s7s" }, command, [0, 0, "Ac"]),
    ).toBe(false);
  });
  it("supports verified acting range only, fails closed for nonactor, zero-reach and legacy", () => {
    for (const [seat, reach, expected] of [
      [0, 1, true],
      [1, 1, false],
      [0, 0, false],
    ] as const) {
      const c = evidenceCards();
      c.collect("range.report", {
        node: { ...node, absoluteReach: reach },
        seat,
        classes: { "77": { share: 0.1 } },
      });
      expect(c.items[0]).toMatchObject({
        kind: "range",
        matrixAvailable: expected,
      });
      expect(!!evidenceTarget(c.items[0])).toBe(expected);
    }
    const legacy = visual.parse({
      ...node,
      kind: "range",
      seat: 0,
      classes: { "77": { share: 0.1 } },
    });
    expect(evidenceTarget(legacy)).toBeUndefined();
  });
  it("routes actual strategy combo, chance reports and turn/river EV; no EV on flop or preview", () => {
    const strategy = visual.parse({
      ...node,
      kind: "strategy",
      seat: 0,
      combo: "7h7s",
      strategy: [0.5, 0.5],
      actionEv: [1, 1],
      ev: 1,
      eq: 0.5,
    });
    expect(evidenceTarget(strategy)).toMatchObject({
      panel: "strategy",
      combo: "7h7s",
      seat: 0,
    });
    const parts = [{ action: 0, outcome: "showdown", probability: 1, ev: 1 }];
    expect(evidenceTarget(visual.parse({ ...strategy, parts }))).toMatchObject({
      panel: "strategy",
    });
    expect(
      evidenceTarget(
        visual.parse({
          ...strategy,
          path: [0, 0, "Ac"],
          board: [...node.board, "Ac"],
          parts,
        }),
      ),
    ).toMatchObject({ panel: "ev", path: [0, 0, "Ac"] });
    expect(
      evidenceTarget(
        visual.parse({
          ...node,
          kind: "chance",
          cards: [{ card: "Ac", probability: 0.02 }],
        }),
      ),
    ).toEqual({ studyId, path: [], panel: "report" });
    expect(
      evidenceTarget(
        visual.parse({
          kind: "preview",
          board: node.board,
          sides: [
            { inputWeightedCombos: 1, effectiveWeightedCombos: 1 },
            { inputWeightedCombos: 1, effectiveWeightedCombos: 1 },
          ],
        }),
      ),
    ).toBeUndefined();
  });
});
