import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { visual } from "../../contracts/research-agent";
import { AgentEvidence, weightedActionEv } from "../../src/modules/analysis/AgentEvidence";
import { getProductLocale, setProductLocale } from "../../src/i18n/product-locale";
import { coachGroupReading } from "../../contracts/research-coach";
import { harnessDenominatorValues, harnessVersion } from "../../contracts/research-harness";
import { CoachGroupEvidence } from "../../src/modules/analysis/CoachGroupEvidence";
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
  it("shows verified hand-class frequencies without claiming a live view or conflating share, EV and equity", () => {
    const identity = {
      ...node, version:harnessVersion, gameId:"b".repeat(64), contextId:"c".repeat(64),
      seat:0, rootBoard:node.board, archiveKind:"legacy-valued", kind:"decision",
      actor:0, actions:["check","bet-to:563"], scope:"complete-tree", encoding:"fixture",
      valueAvailability:"stored-deferred", evaluatorSha256:null,
    };
    const querySha256="e".repeat(64);
    const ref={receiptSha256:"d".repeat(64),operation:"range.analyze",identity,querySha256,read:"authenticated"};
    const proof={identity,querySha256,projection:"exact",classificationVersion:"fixture/1",
      denominators:harnessDenominatorValues,sourceQuality:"not-evaluated",reads:1,cache:"read"};
    const ready=(value:number)=>({state:"ready",value});
    const deferred={state:"deferred",value:null};
    const group={
      id:"pair",filter:{allOf:[{kind:"hand-class",hands:["77"]}]},
      coverage:{physical:6,boardBlocked:0,legal:6,archivedLegal:6,absentLegal:0,positive:6,
        zeroReach:0,completeness:"exact",jointMass:1,observedRangeJointMass:10},
      share:ready(0.1),evBb:deferred,equity:ready(0),
      actions:identity.actions.map((action,i)=>({
        action,conditionalFrequency:ready(i?0.812:0.188),observedRangeContribution:ready(i?0.0812:0.0188),
        fixedActionEvBb:deferred,selectionConditionedEvBb:deferred,selectedJointMass:i?0.812:0.188,
      })),samples:[],
    };
    const evidence=coachGroupReading.parse({ref,data:{version:harnessVersion,proof,
      rootRelativeReach:1,sourceLineReach:null,groups:[group]}});
    const html=renderToStaticMarkup(createElement(CoachGroupEvidence,{
      evidence,focus,display:{current:()=>focus,show:async()=>null},disabled:false,
    }));
    expect(html).toContain("牌类 · 77");
    expect(html).toContain("81.2%");
    expect(html).toContain("本次未读取 · EQ 0%");
    expect(html).toContain("尚未做全局精度评估");
    expect(html).toContain('data-source-rendered="false"');
    expect(html).not.toContain('role="table"');
  });
  it("audits the physical combo at receipt precision and keeps missing EV separate from a derived value", () => {
    if (view.kind !== "strategy") throw Error("strategy fixture");
    const html = render(focus);
    expect(html).toContain("整个牌类 77");
    expect(html).toContain("策略 EV</span><b>—");
    expect(html).toContain("加权合计 ≈");
    expect(weightedActionEv(view)).toBeCloseTo(0.01266*3.947367+0.9217*3.965552+0.06564*3.961818, 12);
    for(const strategy of [null, [0.5,0.5], [0.5,null,0.5], [0.7,0.6,-0.3], [0.1,0.2,0.3]])
      expect(weightedActionEv({...view,strategy})).toBeUndefined();
    expect(weightedActionEv({...view, actionEv:[null,1,2]})).toBeUndefined();
    expect(weightedActionEv({...view, actionEv:[0,0,0]})).toBe(0);
    expect(weightedActionEv({...view, combo:undefined})).toBeUndefined();
  });
  it("distinguishes missing, tiny and zero readings in English and does not highlight a fallback range as the hand", async () => {
    const prior=getProductLocale();
    try {
      await setProductLocale("en");
      const html=render(focus,visual.parse({...view,eq:0,ev:0,strategy:null,actionEv:[0,-0.0000001,null]}));
      expect(html).toContain("Strategy EV");
      expect(html).toContain("0 bb");
      expect(html).toContain("0%");
      expect(html).toContain("-1e-7 bb");
      expect(html).toContain("Incomplete values");
      expect(html).not.toContain('data-major="true"');
      expect(html).not.toContain("Highest EV");
    } finally {await setProductLocale(prior);}
  });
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
