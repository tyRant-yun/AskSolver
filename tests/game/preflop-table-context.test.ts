import { test } from "node:test";
import assert from "node:assert/strict";
import {
  makePreflopContext,
  preflopSeatRoles,
  readPreflopTableContext,
  scenarioLabel,
  type PreflopTableContext,
  type TableSeat,
} from "../../src/modules/analysis/preflop-table-context.ts";
import {
  initialStudyDraft,
  restoreStudyDraft,
  sameFixedStudyInputs,
} from "../../src/modules/analysis/study-draft.ts";

function make(
  table: PreflopTableContext["table"],
  seats: [TableSeat, TableSeat],
  line: PreflopTableContext["line"] = "open-call",
): PreflopTableContext {
  return { ...makePreflopContext(table), seats, line };
}
test("postflop position and preflop initiative follow independent seat orders", () => {
  for (const [context, expected] of [
    [make("hu", ["BTN/SB", "BB"]), ["BB", "BTN/SB", "BTN/SB", "BB"]],
    [make("6max", ["BB", "SB"]), ["SB", "BB", "SB", "BB"]],
    [make("6max", ["BTN", "BB"]), ["BB", "BTN", "BTN", "BB"]],
    [make("6max", ["BTN", "CO"]), ["CO", "BTN", "CO", "BTN"]],
    [make("6max", ["UTG", "SB"]), ["SB", "UTG", "UTG", "SB"]],
    [make("6max", ["BTN", "SB"], "open-3bet-call"), ["SB", "BTN", "SB", "BTN"]],
    [
      make("6max", ["BB", "SB"], "open-3bet-4bet-call"),
      ["SB", "BB", "SB", "BB"],
    ],
    [make("6max", ["BTN", "BB"], "manual"), ["BB", "BTN", null, null]],
  ] as const) {
    const { oop, ip, aggressor, caller } = preflopSeatRoles(context);
    assert.deepEqual([oop, ip, aggressor, caller], expected);
    const reverse = {
      ...context,
      seats: [...context.seats].reverse() as [TableSeat, TableSeat],
    };
    assert.deepEqual(preflopSeatRoles(reverse), preflopSeatRoles(context));
  }
  assert.equal(
    scenarioLabel(make("6max", ["BTN", "SB"], "open-3bet-call")),
    "BTN 开池 → SB 3-bet → BTN 跟注",
  );
  assert.equal(
    scenarioLabel(make("6max", ["BB", "SB"], "open-3bet-4bet-call")),
    "SB 开池 → BB 3-bet → SB 4-bet → BB 跟注",
  );
});

test("only two distinct seats from the same table, no invented context for old drafts", () => {
  for (const context of [
    make("hu", ["BTN", "BB"]),
    make("6max", ["BTN", "BTN"]),
    make("6max", ["BTN/SB", "BB"]),
    { ...make("6max", ["BTN", "SB"]), seats: ["BTN", "SB", "CO"] },
    { ...make("6max", ["BTN", "SB"]), line: "reserved" },
    { ...make("6max", ["BTN", "SB"]), version: 2 },
  ])
    assert.equal(readPreflopTableContext(JSON.stringify(context)), undefined);
  assert.equal(restoreStudyDraft({}).preflopTableContext, "");
});

test("persist real context through draft restore but do not turn it into solver input", () => {
  const context = make("6max", ["BTN", "SB"], "open-3bet-call");
  const saved = restoreStudyDraft({
    ...initialStudyDraft,
    streetMenus: JSON.stringify(initialStudyDraft.streetMenus),
    preflopTableContext: JSON.stringify(context),
  });
  assert.deepEqual(readPreflopTableContext(saved.preflopTableContext), context);
  assert(sameFixedStudyInputs(saved, initialStudyDraft));
  assert.throws(() => restoreStudyDraft({ preflopTableContext: "invalid" }));
});
