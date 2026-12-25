import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyCombo } from "../../src/modules/analysis/hand-classification.ts";
import { cardFacts } from "../../contracts/research-card-facts.ts";
import { tutorReply } from "../../contracts/research-tutor.ts";
import type {
  StudyNode,
  StudyRow,
} from "../../contracts/solver/offline-study.ts";
import { comboCardFacts } from "../../runtime/research/card-facts.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { boundedEvidence } from "../../runtime/research/agent-engine.ts";

const studyId = "a".repeat(64);
const board = ["9c", "6s", "2d"];
const node = (cards = board): StudyNode => ({
  gameId: "b".repeat(64),
  path: [],
  board: cards,
  kind: "decision",
  actor: 0,
  actions: ["check", "bet-to:500"],
  potBb: 20,
  absoluteReach: 1,
  frequencies: [0.5, 0.5],
  ev: [10, 10],
  eq: [0.5, 0.5],
  eqr: [1, 1],
});
const row = (combo: string, overrides: Partial<StudyRow> = {}): StudyRow => ({
  combo,
  handClass: "77",
  blocked: false,
  reach: 1,
  opponentMass: 1,
  jointMass: 1,
  ev: 10,
  eq: 0.5,
  eqr: 1,
  strategy: [0.5, 0.5],
  actionEv: [10, 10],
  bestEvBb: 10,
  actionLossBb: [0, 0],
  strategyLossBb: 0,
  ...overrides,
});
const classify = (combo: string, board: string[] = ["9c", "6s", "2d"]) => {
  const facts = comboCardFacts(node(board), 0, row(combo));
  assert.ok(facts.classification);
  return facts.classification;
};
const completions = (combo: string, cards = board) =>
  classify(combo, cards).straightDraw?.completions.map((r) => r.rank);

test("the actual 962 errors use identical production/UI hand classification, not model inference", () => {
  const pair = classify("7h7d");
  const ui = classifyCombo("7h7d", board)!;
  assert.equal(pair.made, ui.made);
  assert.equal(pair.made, "一对");
  assert.deepEqual(pair.details, ["口袋中低对"]);
  assert.deepEqual(pair.details, ui.details);
  assert.equal(
    pair.draws.some((d) => d.includes("后门同花")),
    false,
  );
  assert.deepEqual(classify("ThTd").details, ["口袋超对"]);
  for (const suit of "cdhs") {
    const combo = "8" + suit + "7" + suit;
    const s = classify(combo);
    assert.equal(s.straightDraw?.kind, "open-ended");
    assert.deepEqual(completions(combo), ["5", "T"]);
    assert.equal(s.nominalStraightOrFlushCompletionCount, 8);
    assert.equal(
      s.straightDraw?.completions.reduce((n, r) => n + r.cards.length, 0),
      8,
    );
    assert.ok(s.straightDraw?.completions.every((r) => !r.boardCanComplete));
  }
});

test("gutshot, double gutshot, board-only completion and river are distinct", () => {
  const single = classify("As3d", ["2c", "4h", "7d"]);
  assert.equal(single.straightDraw?.kind, "gutshot");
  assert.deepEqual(completions("As3d", ["2c", "4h", "7d"]), ["5"]);
  const double = classify("7h9h", ["5c", "8d", "Jc"]);
  assert.equal(double.straightDraw?.kind, "double-gutshot");
  assert.deepEqual(completions("7h9h", ["5c", "8d", "Jc"]), ["6", "T"]);
  const ends = classify("AcKd", ["6s", "7h", "8d", "9c"]);
  assert.ok(ends.straightDraw?.completions.every((r) => r.boardCanComplete));
  const river = classify("8h7h", [...board, "4s", "Ac"]);
  assert.equal(river.straightDraw, null);
  assert.equal(river.nominalStraightOrFlushCompletionCount, 0);
  assert.deepEqual(river.draws, []);
  const combined = classify("8h7h", ["9h", "6h", "2d"]);
  assert.equal(combined.straightDraw?.kind, "open-ended");
  assert.equal(combined.flushDraw[0].cards.length, 9);
  assert.equal(combined.nominalStraightOrFlushCompletionCount, 15); // 8+9-2 overlap
  assert.equal(classifyCombo("7h7h", board), null);
  assert.equal(classifyCombo("9c7h", board), null);
});

test("blocked and zero-joint-reach states never masquerade as an actionable hand", () => {
  const dead = comboCardFacts(
    node(),
    0,
    row("9c7h", {
      blocked: true,
      jointMass: 0,
      strategy: null,
      actionEv: null,
      ev: null,
    }),
  );
  assert.equal(dead.availability, "dead");
  assert.equal(dead.classification, null);
  const unreachable = comboCardFacts(
    node(),
    0,
    row("7h7d", { jointMass: 0, strategy: null, actionEv: null, ev: null }),
  );
  assert.equal(unreachable.availability, "unreachable");
  assert.ok(unreachable.classification);
  assert.throws(() => comboCardFacts(node(), 0, row("9c7h")), /disagrees/);
  assert.throws(
    () => comboCardFacts(node(), 0, row("7h7d", { blocked: true })),
    /OFFLINE_ARCHIVE_INVALID/,
  );
  assert.throws(
    () => comboCardFacts(node(), 0, row("7h7d", { strategy: [1] })),
    /OFFLINE_ARCHIVE_INVALID/,
  );
});

test("the shared service, current view and tutor contract use one result; truncation keeps its identity", async () => {
  const at = { studyId, path: [] };
  const target = { ...at, seat: 0 as const, combo: "7d7h" };
  const focus = { ...target, panel: "strategy" };
  const studies = {
    hasArchive: async () => true,
    research: async () => ({
      node: node(),
      meta: {
        scope: "complete-tree",
        mode: "equilibrium",
        units: {},
        provenance: {},
      },
      report: {
        rows: [
          row("7h7d"),
          ...Array.from("cdhs", (suit) =>
            row("8" + suit + "7" + suit, { handClass: "87s" }),
          ),
        ],
        jointMass: 5,
        classes: {},
      },
    }),
  } as unknown as OfflineStudies;
  const service = researchService(studies, () => true);
  try {
    const direct = await service.call("combo.inspect", target, false);
    assert.ok(direct.ok);
    const result = direct.data as { cardFacts: unknown; evidence: unknown };
    const actual = cardFacts.parse(result.cardFacts);
    assert.equal(actual.combo, "7h7d");
    const legacyRange = await service.call(
      "range.report",
      { ...at, seat: 0 },
      false,
    );
    assert.ok(legacyRange.ok);
    assert.equal("handCardFacts" in (legacyRange.data as object), false);
    const selected = await service.call(
      "range.report",
      { ...at, seat: 0, hand: "87s" },
      false,
    );
    assert.ok(selected.ok);
    const classResult = (
      selected.data as {
        handCardFacts: {
          hand: string;
          rows: { classification: { straightDraw: { kind: string } } }[];
        };
      }
    ).handCardFacts;
    assert.equal(classResult.hand, "87s");
    assert.equal(classResult.rows.length, 4);
    assert.ok(
      classResult.rows.every(
        (r) => r.classification.straightDraw.kind === "open-ended",
      ),
    );
    const selectedView = await service.call("view.current", {}, false, {
      focus: { ...at, seat: 0, hand: "87s", panel: "strategy" },
      revision: "class-revision",
    } as never);
    assert.ok(selectedView.ok);
    assert.deepEqual(
      (selectedView.data as { facts: { handCardFacts: unknown } }).facts
        .handCardFacts,
      classResult,
    );
    const current = await service.call("view.current", {}, false, {
      focus,
      revision: "revision",
    } as never);
    assert.ok(current.ok);
    const view = current.data as { facts: { cardFacts: unknown } };
    assert.deepEqual(view.facts.cardFacts, actual);
    const tutor = tutorReply.parse({ ok: true, facts: view.facts });
    assert.ok(tutor.ok);
    assert.deepEqual(tutor.facts.cardFacts, actual);
    const legacy = { ...view.facts };
    delete (legacy as Partial<typeof legacy>).cardFacts;
    assert.ok(tutorReply.safeParse({ ok: true, facts: legacy }).success);
    const oversized = boundedEvidence({
      giant: "x".repeat(50000),
      ...(current.data as object),
    }) as { retainedCardFacts: unknown; cardFactsEvidence: unknown };
    assert.deepEqual(oversized.retainedCardFacts, actual);
    assert.deepEqual(oversized.cardFactsEvidence, focus);
    const comboOversized = boundedEvidence({
      ...direct,
      data: { giant: "x".repeat(50000), ...result },
    }) as { retainedCardFacts: unknown; cardFactsEvidence: unknown };
    assert.deepEqual(comboOversized.retainedCardFacts, actual);
    assert.deepEqual(comboOversized.cardFactsEvidence, result.evidence);
  } finally {
    await service.close();
  }
});
test("deferred positive policy cards are available; values remain unavailable and are never requested implicitly", async () => {
  const at = {studyId,path:[],seat:0 as const};
  const target={...at,combo:"7h7d"};
  const deferredRow = row("7h7d",{ev:null,eq:null,eqr:null,actionEv:null,bestEvBb:null,actionLossBb:null,strategyLossBb:null});
  const deferredNode={...node(),ev:[null,null],eq:[null,null],eqr:[null,null]};
  const requests:boolean[]=[];
  let state:"deferred"|"ready"|undefined="deferred";
  const studies={
    hasArchive:async()=>true,
    research:async (_id:unknown,_path:unknown,_seat:unknown,_ledger:boolean,includeValues:boolean)=>{
      requests.push(includeValues);
      return {node:deferredNode,meta:{scope:"complete-tree",mode:"fixed-policy",units:{},provenance:{},strategyEncoding:"raw-average-fp32"},report:{rows:[deferredRow],jointMass:1,classes:{}},valueStatus:state};
    },
  } as unknown as OfflineStudies;
  const service=researchService(studies,()=>true);
  try {
    const direct=await service.call("combo.inspect",target,false);
    assert.ok(direct.ok,JSON.stringify(direct));
    const result=direct.data as any;
    assert.equal(result.cardFacts.availability,"available");
    assert.equal(result.ev,null);assert.deepEqual(result.strategy,[.5,.5]);assert.equal(result.node.valueStatus,"deferred");
    const cls=await service.call("range.report",{...at,hand:"77"},false);
    assert.ok(cls.ok,JSON.stringify(cls));
    assert.equal((cls.data as any).handCardFacts.rows[0].availability,"available");
    const view=await service.call("view.current",{},false,{focus:{...target,panel:"strategy"},revision:"revision"} as never);
    assert.ok(view.ok,JSON.stringify(view));
    assert.equal((view.data as any).facts.cardFacts.availability,"available");
    assert.ok(requests.every(v=>!v));
    // Legacy and already-valued readers must not accept null as completed value.
    state=undefined;assert.equal((await service.call("combo.inspect",target,false)).ok,false);
    state="ready";assert.equal((await service.call("combo.inspect",target,false)).ok,false);
  } finally {await service.close();}
});
