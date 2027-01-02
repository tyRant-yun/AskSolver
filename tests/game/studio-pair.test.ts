import { test } from "node:test";
import assert from "node:assert/strict";
import { allCombos, handClasses } from "../../src/modules/study/domain.ts";
import {
  adjustRange,
  compareRanges,
  customSnapshot,
  changeSeat,
  swapSeats,
  decisionForHand,
} from "../../src/modules/analysis/studio-pair.ts";
import {
  defaultPreset,
  generatePreset,
} from "../../src/modules/analysis/studio-presets.ts";
import {
  favoriteDraft,
  readFavorite,
  favoriteName,
  sourceSummary,
  snapshotFilename,
} from "../../src/modules/analysis/studio-favorites.ts";
import {
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";
import {
  parseRangeSnapshot,
  rangeSnapshotId,
} from "../../src/modules/analysis/studio-snapshot.ts";
import { restoreStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import { researchHypothesisSchema } from "../../src/modules/analysis/research-context.ts";

const near = (a: number, b: number) => assert(Math.abs(a - b) < 1e-8);
const source = customSnapshot(
  { table: "9max", first: "UTG+1", second: "SB", pot: "6.75", stack: "78.50" },
  { oop: parseRange("AsAh:25 KsKh:99"), ip: parseRange("KQs:0.1", "fraction") },
);

test("custom postflop pair: distinct physical overrides include clear and same-value intent", () => {
  assert.equal(source.seats.oop, "SB");
  assert.equal(source.potCbb, 675);
  assert.deepEqual(source.history, []);
  const adjusted = adjustRange(source.oop, ["AsAh", "KsKh"], "shift", 5);
  assert.deepEqual(adjusted, { AsAh: 3000, KsKh: 10000 });
  const replaced = changeSeat(
    source,
    "oop",
    adjustRange(adjusted, ["KsKh"], "set", 0),
  );
  const marked = changeSeat(replaced, "oop", replaced.oop, ["AsAh", "AdAc"]);
  assert.deepEqual(
    new Set(marked.overrides.oop),
    new Set(["KsKh", "AsAh", "AdAc"]),
  );
  assert.deepEqual(source.oop, { AsAh: 2500, KsKh: 9900 });
  const swapped = swapSeats(marked);
  assert.deepEqual(swapped.seats, source.seats);
  assert.deepEqual(swapped.ip, marked.oop);
  assert.deepEqual(swapped.oop, marked.ip);
  assert.deepEqual(parseRangeSnapshot(swapped), swapped);
  assert.throws(() => adjustRange(source.oop, ["AA"], "set", 101));
  assert.throws(() => adjustRange(source.oop, ["AdAc"], "set", NaN));
  const d = compareRanges(source.oop, marked.oop);
  near(d.added, 0.05);
  near(d.removed, 0.99);
  assert.equal(d.hands[0].label, "KK");
  const equal = compareRanges({ AsAh: 3000 }, { AdAc: 3000 });
  near(equal.added, 0.3);
  near(equal.removed, 0.3);
  assert.equal(equal.hands[0].label, "AA");
});
test("action explanation is conditional on own earlier action, zero support stays unknown", () => {
  const form = defaultPreset("6max", "4bp");
  const r = generatePreset(form);
  const report = decisionForHand(r, "ip", "AA");
  near(report.parent, 100);
  near(report.call! + report.raise! + report.other!, 100);
  assert.equal(report.slot, "four");
  assert.equal(decisionForHand(r, "ip", "72o").raise, undefined);
  const atBB = decisionForHand(r, "oop", "AA");
  assert.equal(atBB.slot, "last");
  // The BB arrives here through its 3-bet, after keeping 5% of AA vs the open.
  near(atBB.parent, 95);
  const limp = decisionForHand(
    generatePreset(defaultPreset("hu", "limp")),
    "oop",
    "AA",
  );
  near(limp.other!, 0);
});
test("workspace favorite preserves exact floats, raw cards, action history, goals and overrides after real draft serialization", async () => {
  const form = defaultPreset("6max", "3bp");
  const plan = generatePreset(form);
  const modified = changeSeat(
    plan.snapshot,
    "oop",
    adjustRange(
      plan.snapshot.oop,
      handClasses.find((h) => h.label === "KQs")!.combos,
      "set",
      37.125,
    ),
  );
  const draft = await favoriteDraft(modified, form);
  const saved = researchHypothesisSchema.parse({
    draft: { ...draft, streetMenus: JSON.stringify(draft.streetMenus) },
  });
  const reopened = restoreStudyDraft(saved.draft);
  assert(sourceSummary(reopened.preflopSource).includes("3BP"));
  assert(!sourceSummary(reopened.preflopSource).includes("{"));
  const { snapshot, recipe } = await readFavorite(reopened);
  assert.equal(recipe?.line, "3bp");
  assert.equal(
    await rangeSnapshotId(snapshot),
    await rangeSnapshotId(modified),
  );
  for (const k of ["oop", "ip"] as const)
    for (const c of allCombos) assert.equal(snapshot[k][c], modified[k][c]);
  assert.equal(favoriteName("  test  "), "★ Range · test");
  assert.throws(() => favoriteName("  "));
  await assert.rejects(readFavorite({ ...reopened, pot: "10" }));
  await assert.rejects(readFavorite({ ...reopened, oop: "AA:100" }));
  await assert.rejects(
    readFavorite({
      ...reopened,
      preflopSource: reopened.preflopSource.slice(0, -2),
    }),
  );
  await assert.rejects(readFavorite({ ...reopened, preflopTableContext: "" }));
  const raw = await favoriteDraft(source);
  const foreign = await readFavorite({ ...raw, ip: rangeText(source.ip) });
  assert.deepEqual(foreign.snapshot, source);
});
test("native JSON names identify the heads-up output and public table without unsafe characters", () => {
  const filename = snapshotFilename(source);
  assert.match(filename, /^AskSolver-HU-from-9max-[a-zA-Z0-9.-]+bb\.json$/);
  assert(filename.length <= 70 && !filename.includes(".."));
  assert(filename.includes("UTGp1"));
});
