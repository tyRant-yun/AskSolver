import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { visual } from "../../contracts/research-agent";
import { AgentEvidence } from "../../src/modules/analysis/AgentEvidence";
import type { Focus } from "../../src/modules/analysis/research-focus";

const studyId = "a".repeat(64);
const node = { studyId, path: [], board: ["Qs", "8h", "4d"] };
const combo = "7s7h";
const view = visual.parse({
  ...node,
  kind: "strategy",
  seat: 0,
  combo,
  potBb: 22.5,
  actions: ["check", "bet-to:563", "bet-to:1688"],
  frequencies: [0.01877, 0.40143, 0.57979],
  strategy: [0.01266, 0.9217, 0.06564],
  actionEv: [3.947367, 3.965552, 3.961818],
  ev: null,
  eq: null,
});
const focus: Focus = {
  studyId,
  path: [],
  seat: 0,
  panel: "strategy",
  combo: "7h7s",
};
const render = (focus: Focus | null, v = view) =>
  renderToStaticMarkup(
    createElement(AgentEvidence, {
      v,
      focus,
      display: { current: () => focus, show: async () => null },
      edit: () => {},
      disabled: false,
    }),
  );

describe("Agent research evidence", () => {
  it("shows distinct full-range and hand probabilities, preserving sorted action indices and small EV differences", () => {
    const html = render(focus);
    expect(html).toContain("40.1%");
    expect(html).toContain("92.2%");
    expect(html).toContain(">58.0%<");
    expect(html).toContain("6.6%");
    expect(html).toContain("−0.003734");
    expect(html).toContain('data-current="true"');
    expect(html).toContain('data-major="true"');
    expect(html).toMatch(/hu-action-wager-small/);
    expect(html).toMatch(/hu-action-wager-large/);
  });
  it("marks previous node or different physical combo without claiming current evidence", () => {
    expect(render({ ...focus, path: [1] })).toContain('data-current="false"');
    expect(render({ ...focus, combo: "7s7d" })).toContain(
      'data-current="false"',
    );
    expect(render(null)).toContain('data-current="false"');
  });
  it("does not invent a delta when any action EV is missing or zero tiny positive frequency", () => {
    const missing = visual.parse({
      ...view,
      actionEv: [null, 3.965552, 3.961818],
      strategy: [0.000001, 0.9217, 0.078299],
    });
    const html = render(focus, missing);
    expect(html).not.toContain("−0.003734");
    expect(html).not.toContain("最高 EV");
    expect(html).toContain(">0.0001%<");
    expect(html).toContain("—");
  });
});
