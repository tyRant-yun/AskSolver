import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  allCombos,
  handByCombo,
  handClasses,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import {
  bestMoveChanged,
  compareHuDraft,
  compareMatchedHands,
  matchGame,
  studioHuSelection,
} from "../../src/modules/analysis/hu-reference-compare.ts";
import {
  decodeHuSnapshot,
  nodeAt,
} from "../../src/modules/analysis/hu-reference.ts";
import type {
  HuSource,
  HuDepth,
  HuSnapshot,
} from "../../src/modules/analysis/hu-reference-types.ts";
import {
  automaticDecision,
  commitReactionSplit,
  defaultActionRates,
  profileEntries,
  emptyLine,
  profileExample,
  type AutomaticTarget,
  type ProfileContext,
} from "../../src/modules/analysis/range-studio-profile.ts";
import {
  blankStudio,
  parseStudio,
  readStudioFile,
  studioFileText,
  tableFor,
  type StudioData,
} from "../../src/modules/analysis/studio-session.ts";
import {
  restoreTargets,
  rememberTargets,
} from "../../src/modules/analysis/studio-automatic.ts";
import {
  capacity,
  validateRanges,
  type Slot,
} from "../../src/modules/analysis/studio-line.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import {
  condensedBudget,
  isFrontHand,
  totalPercent,
} from "../../src/modules/analysis/studio-condensed.ts";

function read(source: HuSource = "single", depth: HuDepth = 100) {
  const path = new URL(
    "../../src/modules/analysis/hu-data/" + source + "-" + depth + ".json",
    import.meta.url,
  );
  return decodeHuSnapshot(readFileSync(path, "utf8"), source, depth);
}
function near(value: number, expected: number, epsilon = 1e-10) {
  assert.ok(
    Math.abs(value - expected) < epsilon,
    String(value) + " vs " + expected,
  );
}
function inspect(file: HuSnapshot, line: StudioData, slot: Slot) {
  const game = matchGame(line, file)!;
  const { path, move } = studioHuSelection({ ...line, slot });
  const result = compareHuDraft(line, file, game, nodeAt(game, path)!, move);
  assert.equal(result.status, "ok");
  assert.equal(result.slot, slot);
  near(
    result.share.reduce((a, b) => a + b, 0),
    1,
  );
  near(
    result.byHand.reduce<number>(
      (n, v, i) => n + (v ?? 0) * result.share[i],
      0,
    ),
    result.frequency,
  );
  return result;
}

test("HU comparison weights specific suits before merging into 169 hands at all four levels", async () => {
  const file = await read();
  const line = blankStudio();
  const aa = handClasses.findIndex((h) => h.label === "AA");
  const ako = handClasses.findIndex((h) => h.label === "AKo");
  line.ranges = {
    open: { AsAh: 10000, AdAc: 5000 },
    call: { AsKd: 2000 },
    three: { AsKd: 7500 },
    defend: { AsAh: 10000 },
    four: { AdAc: 2500 },
    last: { AsKd: 3000 },
  };
  const first = inspect(file, line, "open");
  near(first.frequency, 1.5 / 1326);
  near(first.byHand[aa]!, 1.5 / 6);
  const reply = inspect(file, line, "call");
  near(reply.reach, 1.5 / 1326);
  near(reply.frequency, (0.2 * 0.5) / (1225 * 1.5));
  // Each AA combo leaves 6 AKo combos and the only painted suit reaches just AdAc.
  near(reply.byHand[ako]!, (0.2 * 0.5) / (6 * 1.5));
  near(inspect(file, line, "three").frequency, (0.75 * 0.5) / (1225 * 1.5));
  const flat = inspect(file, line, "defend");
  near(flat.reach, (0.75 * 0.5) / (1225 * 1326), 1e-16);
  assert.equal(flat.byHand[aa], 0);
  assert.equal(flat.byHand[ako], null);
  near(inspect(file, line, "four").frequency, 0.5);
  const last = inspect(file, line, "last");
  near(last.reach, (0.75 * 0.25) / (1225 * 1326), 1e-16);
  near(last.byHand[ako]!, 0.3 / 0.75);
  near(last.frequency, 0.4);
  line.ranges.three = { AdKd: 7500 };
  line.ranges.last = {};
  near(inspect(file, line, "defend").byHand[aa]!, 1);
  near(inspect(file, line, "four").frequency, 0);
  const game = matchGame(line, file)!;
  assert.equal(
    compareHuDraft(line, file, game, nodeAt(game, [2.5, 10, 24])!, "call")
      .status,
    "empty",
  );
  line.ranges.last = { AdKd: 1000 };
  assert.equal(
    compareHuDraft(line, file, game, nodeAt(game, [2.5, 10, 24])!, "call")
      .status,
    "incompatible",
  );
  line.ranges.three.AsKd = 1e-19;
  line.ranges.last.AsKd = 5e-20;
  near(inspect(file, line, "last").frequency, 0.5);
});

test("HU compares precisely one matched action and declines stray positions, amounts, absent data and illegal splits", async () => {
  const file = await read();
  const line = blankStudio();
  const g = matchGame(line, file)!;
  const n = nodeAt(g, [2.5, 10])!;
  const status = (d: StudioData) =>
    compareHuDraft(d, file, g, n, "call").status;
  assert.equal(status({ ...line, pair: ["SB", "BB"] }), "table");
  assert.equal(status({ ...line, pair: ["BTN", "BB"] }), "table");
  assert.equal(status({ ...line, ranges: emptyLine() }), "empty");
  assert.equal(
    status({ ...line, sizes: { ...line.sizes, stack: "" } }),
    "empty",
  );
  for (const stack of ["50", "99", "100.001", "100bb"])
    assert.equal(status({ ...line, sizes: { ...line.sizes, stack } }), "depth");
  for (const field of ["open", "three", "four"])
    assert.equal(
      status({ ...line, sizes: { ...line.sizes, [field]: "3.005" } }),
      "amount",
    );
  assert.equal(
    status({ ...line, ranges: { ...line.ranges, call: { AsAh: 10001 } } }),
    "invalid",
  );
  assert.equal(
    status({
      ...line,
      ranges: { ...line.ranges, defend: { AsAh: 9000 }, four: { AsAh: 1001 } },
    }),
    "invalid",
  );
  assert.equal(compareHuDraft(line, file, g, n, "fold").status, "other");
  assert.equal(compareHuDraft(line, file, g, n, 25).status, "uncovered");
  assert.equal(
    compareHuDraft(line, file, g, { ...n }, "call").status,
    "uncovered",
  );
  assert.equal(
    compareHuDraft(line, file, g, nodeAt(g, [2.5, 10, 24])!, "jam").status,
    "other",
  );
  const multi = await read("published");
  assert.equal(matchGame(line, multi), undefined);
  const pub = multi.games[0];
  line.sizes = { stack: "100", open: "3", three: "9", four: "21" };
  assert.equal(matchGame(line, multi), pub);
  assert.equal(
    compareHuDraft(line, multi, pub, nodeAt(pub, [3, 7])!, "call").status,
    "amount",
  );
  assert.equal(
    compareHuDraft(line, multi, pub, nodeAt(pub, [3])!, 7).status,
    "other",
  );
  assert.equal(
    compareHuDraft(line, multi, pub, nodeAt(pub, [3, 9, 21])!, "call").status,
    "ok",
  );
});

test("unchanged HU teaching example reproduces independently counted action rates with blockers", async () => {
  const file = await read();
  const line = blankStudio();
  line.ranges = profileExample(undefined, line.sizes);
  assert.deepEqual(tableFor(line.pair, "last").seats, ["BTN/SB", "BB"]);
  for (const [slot, f] of Object.entries({
    open: 0.58,
    call: 0.364031,
    three: 0.10564,
    defend: 0.367528,
    four: 0.136056,
    last: 0.3137897,
  })) {
    near(inspect(file, line, slot as Slot).frequency, f, 0.00001);
  }
});

test("HU linked defense commutes at BB and BTN/SB with a mixed opener, separate tail and a saved suit lock", () => {
  const data = blankStudio();
  const opening = Object.fromEntries(
    allCombos.map((c, i) => [c, 315 + ((i * 73) % 8500)]),
  );
  for (const slot of ["call", "defend"] as const) {
    const ranges = { ...emptyLine(), open: opening };
    const parent = capacity(ranges, slot, true);
    const context: ProfileContext = { slot, sizes: data.sizes, table: "hu" };
    const sibling = slot === "call" ? "three" : "four";
    const raise: AutomaticTarget = {
      basis: "parent",
      shape: "polar",
      percent: 10,
    };
    const locks: Record<string, [number, number]> = {
      AsAh: [35, 60],
      JsJd: [0, 0],
    };
    const source = { parent, capacity: parent, linkedRaise: raise, locks };
    const mass = weightedCombos(parent);
    function solve(frontPct: number, backCombos: number, aa: number) {
      const front = { frontPct, frontByHand: { AA: aa } };
      const budget = condensedBudget(source, front);
      const call: AutomaticTarget = {
        shape: "condensed",
        basis: "parent",
        ...front,
        backCombos,
        percent: totalPercent(backCombos, budget, mass),
      };
      const request = { call, raise, locks };
      const split = automaticDecision(parent, context, request, {}, locks);
      assert.deepEqual(
        automaticDecision(
          parent,
          { ...context, slot: sibling },
          request,
          {},
          locks,
        ),
        split,
      );
      near(split.raiseMass, 0.1 * mass);
      near(split.call.AsAh, 0.35 * parent.AsAh);
      near(split.raise.AsAh, 0.6 * parent.AsAh);
      near(split.call.AdAc, (parent.AdAc * aa) / 100);
      near(split.call.KsKh, (parent.KsKh * frontPct) / 100);
      assert.ok(!split.raise.JsJd && !split.call.JsJd);
      const tail: RangeWeights = {};
      for (const c of allCombos) {
        assert.ok((split.call[c] ?? 0) + (split.raise[c] ?? 0) <= parent[c]);
        if (!isFrontHand(handByCombo[c]) && split.call[c])
          tail[c] = split.call[c];
      }
      near(weightedCombos(tail), backCombos);
      const updated = commitReactionSplit(ranges, slot, split, false);
      const saved = rememberTargets(
        { ...data, ranges, slot },
        validateRanges(updated),
        request,
      );
      for (const restored of [
        parseStudio(JSON.stringify(saved)),
        readStudioFile(studioFileText(saved))[0],
      ]) {
        const roundTrip = restoreTargets(restored);
        assert.deepEqual(roundTrip.automatic?.[slot]?.call, call);
        assert.deepEqual(roundTrip.ranges, updated);
      }
      return { tail, split };
    }
    const a = solve(5, 130.0525, 5),
      b = solve(18, 130.0525, 2),
      c = solve(18, 181.1875, 2);
    assert.deepEqual(a.tail, b.tail);
    for (const h of handClasses.filter((h) => isFrontHand(h.label)))
      for (const v of h.combos) assert.equal(b.split.call[v], c.split.call[v]);
  }
});

test("HU heuristic seeds stay editable and reject inconsistent table identities before ranking", () => {
  const sizes = blankStudio().sizes;
  assert.deepEqual(defaultActionRates({ table: "hu", sizes }), {
    open: 58,
    call: 37,
    three: 10.8,
    defend: 37,
    four: 14,
    last: 32,
  });
  for (const context of [
    { table: "hu", pair: ["SB", "BB"] },
    { table: "hu", pair: ["BTN", "BB"] },
    { table: "6max" },
    { table: "9max" },
  ] satisfies Partial<ProfileContext>[]) {
    assert.throws(
      () => defaultActionRates({ ...context, sizes }),
      /range-model-context/,
    );
    assert.throws(
      () => profileEntries("polar", { ...context, sizes, slot: "three" }),
      /range-model-context/,
    );
  }
});

test("shared-hand differences fix class mass, leave unsupported hands out and expose EV rank reversal", async () => {
  const publicFile = await read("published");
  const root = nodeAt(publicFile.games[0], [])!;
  const aks = publicFile.hands.indexOf("AKs");
  assert.ok(bestMoveChanged(root, aks));
  const tied = {
    ...root,
    actions: root.actions.map((a) => ({ ...a, netBb: a.netBb.map(() => 0) })),
  };
  assert.equal(bestMoveChanged(tied, aks), false);
  const file = await read();
  const line = blankStudio();
  line.ranges = profileExample(undefined, line.sizes);
  const game = matchGame(line, file)!;
  const draft = inspect(file, line, "call");
  const bb = nodeAt(game, [2.5])!;
  const compare = compareMatchedHands(draft, bb, "call")!;
  assert.equal(compare.support, 1);
  near(compare.meanAbsolute, 0.726902772, 1e-8);
  near(compare.user, 0.36419133, 1e-8);
  near(compare.model, 0.78591397, 1e-8);
  assert.notEqual(compare.user, draft.frequency);
  assert.equal(file.hands[compare.rows[0].index], "42o");
  assert.equal(compareMatchedHands(draft, bb, "jam"), undefined);

  const btn = nodeAt(game, [2.5, 10])!;
  line.ranges = {
    ...emptyLine(),
    open: { AsAh: 5000 },
    three: { KsKd: 4600 },
    defend: { AsAh: 4000 },
  };
  const flat = inspect(file, line, "defend");
  const restricted = compareMatchedHands(flat, btn, "call")!;
  const aa = file.hands.indexOf("AA");
  near(restricted.support, btn.share[aa], 1e-9);
  near(restricted.user, 0.8);
  near(
    restricted.model,
    btn.actions.find((a) => a.move === "call")!.probability[aa],
  );
  assert.deepEqual(
    restricted.rows.map((row) => row.index),
    [aa],
  );
});
