import assert from "node:assert/strict";
import test from "node:test";
import type { StudyNode } from "../../contracts/solver/offline-study.ts";
import { navigateOfflinePosition } from "../../runtime/analysis/offline-study.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { actionLabel } from "../../src/modules/analysis/action-label.ts";
import { tutorReply } from "../../contracts/research-tutor.ts";
import { boundedEvidence } from "../../runtime/research/agent-engine.ts";

const studyId = "a".repeat(64),
  gameId = "b".repeat(64),
  board = ["9c", "6s", "2d"];
const key = (path: StudyNode["path"]) => JSON.stringify(path);
const cards=[..."23456789TJQKA"].flatMap(r=>[..."cdhs"].map(s=>r+s)).filter(c=>!board.includes(c));
function fixture(stack: number | undefined = 10000) {
  const nodes = new Map<string, StudyNode>();
  function add(
    path: StudyNode["path"],
    potBb: number,
    actor: 0 | 1 | null,
    actions: string[] = [],
    kind: StudyNode["kind"] = "decision",
  ) {
    const n: StudyNode = {
      gameId,
      path,
      board: [
        ...board,
        ...path.filter((x): x is string => typeof x === "string"),
      ],
      potBb,
      actor,
      actions,
      kind,
      absoluteReach: 1,
      frequencies:
        actor === null ? null : actions.map(() => 1 / actions.length),
      ev: [10, 10],
      eq: [0.5, 0.5],
      eqr: [1, 1],
    };
    nodes.set(key(path), n);
    return n;
  }
  const root = add([], 20, 0, ["check", "bet-to:500"]);
  add([1], 25, 1, ["fold", "call", "raise-to:1500", "raise-to:10000"]);
  add([0], 20, 1, ["check", "bet-to:500"]);
  add([0, 1], 25, 0, ["fold", "call", "raise-to:1500"]);
  add([1, 0], 20, null, [], "terminal");
  add([1, 1], 30, null, [], "chance");
  add([1, 1, "Ts"], 30, 0, ["check", "bet-to:1000"]);
  add([1, 1, "Ts", 1], 40, 1, ["fold", "call", "raise-to:3500"]);
  add([1, 3], 125, 0, ["fold", "call"]);
  const meta = {
    gameId,
    contextId: gameId,
    game: { board, paidBb: [0, 0] },
    scope: "complete-tree",
    mode: "equilibrium",
    units: {},
    provenance: {},
    ...(stack === undefined ? {} : { spec: { stack } }),
  };
  const reads: { op: string; path: StudyNode["path"] }[] = [];
  const reader = {
    request: async (_: unknown, q: { op: string; path: StudyNode["path"] }) => {
      reads.push(q);
      const node = nodes.get(key(q.path));
      assert.ok(node, key(q.path));
      if (q.op === "chance")
        return { node, cards: cards.map(card=>({card,probability:card==="Ts"?1:0})) };
      return node;
    },
    available: () => true,
  };
  const book = { reader, meta, root } as unknown as Parameters<
    typeof navigateOfflinePosition
  >[0];
  async function walk(path: StudyNode["path"]) {
    const destination = nodes.get(key(path))!;
    const result = await navigateOfflinePosition(book, path, destination);
    assert.ok(result.ledger);
    return result.ledger;
  }
  return { walk, reads, nodes, meta, root, book };
}
const near = (actual: number | null, expected: number) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-8);

test("same pot and board, different action paths and actor commitments; explicit menu units reuse UI formula", async () => {
  const f = fixture(),
    a = await f.walk([1]),
    b = await f.walk([0, 1]);
  assert.equal(a.potBb, b.potBb);
  assert.equal(a.actor, 1);
  assert.equal(b.actor, 0);
  assert.deepEqual(a.streetCommitmentsBb, [5, 0]);
  assert.deepEqual(b.streetCommitmentsBb, [0, 5]);
  assert.deepEqual(a.remainingStacksBb, [95, 100]);
  assert.deepEqual(b.remainingStacksBb, [100, 95]);
  assert.notDeepEqual(a.history, b.history);
  near(a.callCostBb, 5);
  near(a.actions[2].toBb, 15);
  near(a.actions[2].addedBb, 15);
  near(a.actions[2].increaseAboveCallBb, 10);
  near(a.actions[2].relativePotFraction, 1 / 3);
  assert.equal(a.actions[2].relativePotBasis, "pot-after-call");
  assert.ok(
    actionLabel("Raise(1500)", {
      actor: 1,
      potBb: 25,
      investedBb: [5, 0],
    }).includes("33.3%"),
  );
  assert.deepEqual(
    f.reads.map((q) => q.path),
    [[0]],
  ); // only intermediate node, both supplied final nodes reused
  const base = await f.walk([]);
  near(base.actions[1].relativePotFraction, 0.25);
  assert.equal(base.callCostBb, null);
  near(base.outstandingBb, 0);
  near(base.streetStartSpr, 5);
  near(base.currentRemainingStackToPot, 5);
});

test("physical deal walk is one traversal, resets street commitments, and all-ins and no-action nodes are explicit", async () => {
  const f = fixture(),
    turn = await f.walk([1, 1, "Ts", 1]);
  assert.deepEqual(f.reads, [
    { op: "node", path: [1] },
    { op: "node", path: [1, 1] },
    { op: "chance", path: [1, 1] },
    { op: "node", path: [1, 1, "Ts"] },
  ]);
  assert.deepEqual(turn.streetCommitmentsBb, [10, 0]);
  assert.deepEqual(turn.cumulativeStudyCommitmentsBb, [15, 5]);
  assert.deepEqual(turn.remainingStacksBb, [85, 95]);
  near(turn.streetStartSpr, 95 / 30);
  near(turn.currentRemainingStackToPot, 85 / 40);
  near(turn.callCostBb, 10);
  near(turn.actions[2].relativePotFraction, (35 - 10) / 50);
  const chance = await f.walk([1, 1]);
  assert.equal(chance.actor, null);
  assert.equal(chance.callCostBb, null);
  assert.equal(chance.streetStartSpr, null);
  assert.deepEqual(chance.actions, []);
  const jam = await f.walk([1]);
  assert.equal(jam.actions[3].allIn, true);
  const facing = await f.walk([1, 3]);
  near(facing.callCostBb, 95);
  assert.equal(facing.actions[1].allIn, true);
  near(facing.effectiveRemainingBb, 0);
  const fold = await f.walk([1, 0]);
  assert.equal(fold.actor, null);
  assert.equal(fold.remainingStacksBb, null);
  assert.equal(fold.callCostBb, null);
  assert.deepEqual(fold.actions, []);
  const ui = await navigateOfflinePosition(f.book, `1.1.${cards.indexOf("Ts")}.1`);
  assert.deepEqual(ui.investedBb, turn.streetCommitmentsBb);
  assert.deepEqual(ui.stacksBb, turn.remainingStacksBb);
  await assert.rejects(
    () => navigateOfflinePosition(f.book, [1, 1, "9c"]),
    /INVALID_PATH/,
  );
});

test("unknown stack retained as null, invalid pot reconciliation cannot masquerade as a known ledger", async () => {
  const no = fixture();
  delete (no.meta as { spec?: unknown }).spec;
  const facing = await no.walk([1]);
  assert.equal(facing.remainingStacksBb, null);
  assert.equal(facing.effectiveRemainingBb, null);
  assert.equal(facing.streetStartSpr, null);
  assert.equal(facing.actions[3].allIn, null);
  near(facing.callCostBb, 5); // archived Call semantics match commitments, not a guessed stack
  const bad = fixture();
  bad.nodes.get(key([1]))!.potBb = 26;
  const result = await bad.walk([1]);
  assert.equal(result.status, "unavailable");
  assert.equal(result.streetCommitmentsBb, null);
  assert.equal(result.callCostBb, null);
  assert.equal(result.actions[2].relativePotFraction, null);
  near(result.actions[2].toBb, 15); // action amount is still recorded
  const impossible = fixture();
  impossible.nodes.get(key([1]))!.actions = ["check", "call"];
  assert.equal((await impossible.walk([1])).status, "unavailable");
});

test("fast node queries omit the walk; explicit ledger and current view read once and preserve typed evidence", async () => {
  const f = fixture(),
    calls: { path: StudyNode["path"]; includeLedger: boolean }[] = [];
  const studies = {
    hasArchive: async () => true,
    research: async (
      _id: string,
      path: StudyNode["path"],
      _seat: unknown,
      includeLedger = false,
    ) => {
      calls.push({ path, includeLedger });
      const node = f.nodes.get(key(path));
      assert.ok(node);
      return {
        node,
        meta: f.meta,
        rootPotBb: 20,
        ledger: includeLedger ? await f.walk(path) : undefined,
      };
    },
  } as unknown as OfflineStudies;
  const service = researchService(studies, () => true);
  try {
    const at = { studyId, path: [1] };
    const fast = await service.call("node.inspect", at, false);
    assert.ok(fast.ok);
    assert.equal("ledgerFacts" in (fast.data as object), false);
    const full = await service.call(
      "node.inspect",
      { ...at, includeLedger: true },
      false,
    );
    assert.ok(full.ok);
    const view = await service.call("view.current", {}, false, {
      focus: { ...at, seat: 1, panel: "strategy" },
    } as never);
    assert.ok(view.ok);
    assert.deepEqual(calls, [
      { path: [1], includeLedger: false },
      { path: [1], includeLedger: true },
      { path: [1], includeLedger: true },
    ]);
    const facts = (
      view.data as { facts: { ledgerFacts: unknown; line: string[] } }
    ).facts;
    assert.deepEqual(
      facts.ledgerFacts,
      (full.data as { ledgerFacts: unknown }).ledgerFacts,
    );
    assert.match(facts.line[0], /OOP/);
    const tutor = tutorReply.parse({ ok: true, facts });
    assert.ok(tutor.ok);
    assert.deepEqual(tutor.facts.ledgerFacts, facts.ledgerFacts);
    const truncated = boundedEvidence({
      large: "x".repeat(50000),
      ...(view.data as object),
    }) as { retainedLedgerFacts: unknown };
    assert.deepEqual(truncated.retainedLedgerFacts, facts.ledgerFacts);
  } finally {
    await service.close();
  }
});
