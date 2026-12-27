import assert from "node:assert/strict";
import {
  readSource,
  explainSource,
} from "../../../runtime/research/agent-sources.ts";
import {
  assessPractice,
  type PracticeEvidence,
} from "../../../src/modules/play/practice-evidence.ts";
import { buildScenario } from "../../../src/modules/analysis/studio-scenario.ts";
import { type openBench } from "./public-studies.mts";
import type { Lesson } from "./lessons.mts";
type Bench = Awaited<ReturnType<typeof openBench>>;
const board = {
  flop: ["Jh", "9d", "2d"],
  turn: ["Jh", "9d", "2d", "3c"],
  river: ["Jh", "9d", "2d", "3c", "4d"],
};
const label = "PRIVATE_STUDIO_METADATA";
export async function snapshotLesson(c: Lesson) {
  const id = c.target;
  const cards = id === "dry" ? ["As", "8d", "3c"] : board[c.street];
  const build = (change: boolean) => {
    const spot = buildScenario({
      table: "6max",
      line: "srp",
      first: "BTN",
      second: "BB",
      startStackCbb: change && id === "stack" ? 5500 : 10000,
      openToCbb: change && id === "price" ? 300 : 250,
      threeToCbb: 1000,
      fourToCbb: 2400,
    });
    const oop: Record<string, number> = { AsAh: 3712.5, KsKh: 10000 },
      ip: Record<string, number> = { AdAc: 2500, KdKc: 10000 };
    if (change) {
      if (id === "widen") oop.Ks8s = 4500;
      if (id === "thin") ip.AsQs = 0.00001;
      if (id === "higher") ip.AsQs = 9700;
      if (id === "block") oop.JsJh = 5000;
      if (id === "mutual") ip.AsAd = 1800;
      if (id === "dead") {
        delete oop.AsAh;
        delete oop.KsKh;
        oop.JsJh = 5000;
      }
    }
    const snapshot = {
      ...spot,
      format: change && id === "wrong" ? "bogus" : "asksolver.range-snapshot/1",
      anteCbb: 0,
      rake: "none",
      oop,
      ip,
      source: { kind: "manual", label },
      overrides: { oop: [], ip: [] },
    };
    return {
      snapshot,
      source: {
        kind: "range" as const,
        board: change ? cards : board[c.street],
        json: JSON.stringify(snapshot),
      },
    };
  };
  const original = await readSource(build(false).source),
    { snapshot: s, source } = build(true);
  if (id === "wrong" || id === "dead") {
    await assert.rejects(readSource(source), /Range Studio/);
    return { rejected: id };
  }
  const seen = await readSource(source);
  const p = seen.packet;
  assert(p.kind === "range" && original.packet.kind === "range");
  assert.equal(
    p.snapshotId === original.packet.snapshotId,
    ["dry", "repeat", "base"].includes(id),
  );
  assert.equal(p.potCbb, id === "price" ? 650 : 550);
  assert.equal(
    p.stackCbb,
    id === "stack" ? 5250 : id === "price" ? 9700 : 9750,
  );
  const combos = (weights: Record<string, number>) =>
    Object.entries(weights).filter(
      ([combo]) => !cards.some((card) => combo.includes(card)),
    );
  const left = combos(s.oop),
    right = combos(s.ip);
  const pairs = left.flatMap(([a, x]) =>
    right.flatMap(([b, y]) =>
      a.match(/../g)!.some((c) => b.includes(c)) ? [] : [(x * y) / 1e8],
    ),
  );
  assert.equal(p.compatiblePairs, pairs.length);
  assert(Math.abs(p.jointMass - pairs.reduce((a, b) => a + b, 0)) < 1e-14);
  assert.equal(p.oop.effectiveCount, left.length);
  assert.equal(p.ip.effectiveCount, right.length);
  assert(
    Math.abs(
      p.ip.effectiveWeight - right.reduce((n, [, w]) => n + w, 0) / 1e4,
    ) < 1e-14,
  );
  assert.deepEqual(p.board, cards);
  assert.doesNotMatch(
    JSON.stringify(explainSource(seen, false).evidence),
    /PRIVATE_STUDIO_METADATA|AsAh|KdKc/,
  );
  return {
    pairs: pairs.length,
    joint: p.jointMass,
    pot: p.potCbb,
    stack: p.stackCbb,
    sameSnapshot: p.snapshotId === original.packet.snapshotId,
  };
}

const expected: Record<string, [string, string]> = {
  checked: ["unrated", "quality-unknown"],
  tiny: ["close", "resolved"],
  mix: ["in-mix", "resolved"],
  guided: ["unrated", "guided"],
  rare: ["unrated", "low-reach"],
  offtree: ["unrated", "off-tree"],
  incomplete: ["unrated", "no-values"],
  training: ["unrated", "unconverged"],
  won: ["unrated", "quality-unknown"],
  loss: ["loss", "resolved"],
};
// Synthetic decision envelopes. The first and ninth cases use the actual public
// Full numbers. The other cases alter exactly the assessor condition named by id.
export async function reviewLesson(c: Lesson, b: Bench) {
  const id = c.target;
  const r = await b.reference("turn", [], 0);
  const hand = r.rows.find((x) => x.combo === "7d7h")!;
  const value = id === "checked" || id === "won",
    off = id === "offtree",
    loss = id === "loss";
  const actionValues = value
    ? hand.actionEv!
    : id === "incomplete"
      ? [null, null, null]
      : id === "tiny"
        ? [0.9995, 1, 1]
        : [0.65, 1, 1];
  const source: PracticeEvidence = {
    version: "practice-review/1",
    handId: "069efe12-8824-44da-950b-9988b76e6913",
    revision: 2,
    rootHash: "f".repeat(64),
    decision: 0,
    seat: 0,
    hero: id === "other" ? 1 : 0,
    combo: hand.combo,
    board: r.node.board,
    potCbb: 200,
    stacksCbb: [900, 900],
    betsCbb: [0, 0],
    prefix: [],
    actual: {
      actor: 0,
      street: 2,
      kind: off ? "raise" : "check",
      toCbb: off ? 80 : 0,
      addedCbb: off ? 80 : 0,
      callCbb: 0,
      contestablePotCbb: 200,
      uncallableCbb: 0,
    },
    study: {
      studyId: "8".repeat(64),
      contextId: "7".repeat(64),
      gameId: r.node.gameId,
      policySha256: "6".repeat(64),
      sourceKind: "cpu-physical-average/2",
    },
    path: [],
    indexPath: "",
    evaluatorSha256: "1".repeat(64),
    coverage: off ? "off-tree" : "exact",
    quality: value
      ? { state: "unknown" }
      : id === "training"
        ? {
            state: "unmet",
            actualPct: 5,
            targetPct: 0.1,
            basis: "training",
            stop: "rounds",
          }
        : {
            state: "met",
            actualPct: 0.01,
            targetPct: 0.1,
            basis: "physical",
            stop: "target",
          },
    reach: hand.reach,
    jointMass: hand.jointMass,
    share: id === "rare" ? 1e-7 : hand.jointMass / r.jointMass,
    actions: r.node.actions.map((label, i) => ({
      label,
      frequency: loss ? [0, 0.5, 0.5][i] : hand.strategy![i]!,
      evBb: actionValues[i],
    })),
    selectedIndex: off ? null : 0,
    guided: id === "guided",
  };
  // No private dealer state, future cards or snapshots cross this read boundary.
  const review = assessPractice(source);
  const ref = {
    kind: "practice" as const,
    handId: source.handId,
    decision: id === "wrong" ? 1 : 0,
  };
  const read = () => readSource(ref, async () => ({ ok: true, data: review }));
  if (id === "other" || id === "wrong") {
    await assert.rejects(read(), /本人|不符/);
    return { denied: id };
  }
  const seen = await read(),
    p = seen.packet;
  assert(p.kind === "practice");
  const { verdict, reason, lossBb, gapBb } = p.review;
  assert.deepEqual([verdict, reason], expected[id]);
  assert.equal(lossBb, loss ? 0.35 : null);
  assert.doesNotMatch(
    JSON.stringify(explainSource(seen, false).evidence),
    /rootHash|handId|evaluatorSha256|policySha256|studyId|indexPath/,
  );
  if (value) assert(Math.abs(gapBb! - 1.4129521250724792) < 2e-6);
  return { verdict, reason, gapBb, lossBb };
}
