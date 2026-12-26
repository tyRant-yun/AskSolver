import assert from "node:assert/strict";
import test from "node:test";
import { restoreStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import {
  effectiveSnapshotRanges,
  parseRangeSnapshot,
  snapshotDraft,
  practiceRangeSource,
  rangeSnapshotId,
} from "../../src/modules/analysis/studio-snapshot.ts";
import {
  buildScenario,
  type Scenario,
} from "../../src/modules/analysis/studio-scenario.ts";
import { parseRange } from "../../src/modules/analysis/range-text.ts";
import {
  preflopSeatRoles,
  readPreflopTableContext,
} from "../../src/modules/analysis/preflop-table-context.ts";

const example = {
  format: "asksolver.range-snapshot/1",
  table: "6max",
  line: "srp",
  seats: { oop: "BB", ip: "BTN" },
  startStackCbb: 10000,
  potCbb: 550,
  stackCbb: 9750,
  anteCbb: 0,
  rake: "none",
  history: [
    { seat: "UTG", action: "fold", toCbb: 0 },
    { seat: "HJ", action: "fold", toCbb: 0 },
    { seat: "CO", action: "fold", toCbb: 0 },
    { seat: "BTN", action: "raise", toCbb: 250 },
    { seat: "SB", action: "fold", toCbb: 50 },
    { seat: "BB", action: "call", toCbb: 250 },
  ],
  oop: { AsAh: 3712.5 },
  ip: { KsKh: 10000 },
  source: { kind: "manual", label: "合成研究范围" },
  overrides: { oop: ["AsAh"], ip: ["KsKh"] },
};
const scenario: Scenario = {
  table: "6max",
  line: "srp",
  first: "BTN",
  second: "BB",
  startStackCbb: 10000,
  openToCbb: 250,
  threeToCbb: 1000,
  fourToCbb: 2400,
};

test("replay all contributions in cents, including a cold caller's dead money after a squeeze", () => {
  const line = buildScenario(scenario);
  assert.deepEqual(line.history, example.history);
  assert.equal(line.potCbb, 550);
  assert.equal(line.stackCbb, 9750);
  const squeeze = buildScenario({
    ...scenario,
    table: "9max",
    line: "squeeze",
    first: "LJ",
    coldCaller: "BTN",
    threeToCbb: 1250,
  });
  assert.deepEqual(squeeze.seats, { oop: "BB", ip: "LJ" });
  assert.deepEqual(squeeze.history.slice(-4), [
    { seat: "SB", action: "fold", toCbb: 50 },
    { seat: "BB", action: "raise", toCbb: 1250 },
    { seat: "LJ", action: "call", toCbb: 1250 },
    { seat: "BTN", action: "fold", toCbb: 250 },
  ]);
  assert.equal(squeeze.potCbb, 2800);
  assert.equal(squeeze.stackCbb, 8750);
  for (const kind of ["limp", "iso", "srp", "3bp", "4bp"] as const) {
    const hu = buildScenario({
      ...scenario,
      table: "hu",
      first: "BTN/SB",
      line: kind,
    });
    const sb = buildScenario({ ...scenario, first: "SB", line: kind });
    assert.deepEqual(hu.seats, { oop: "BB", ip: "BTN/SB" });
    assert.deepEqual(sb.seats, { oop: "SB", ip: "BB" });
    assert.equal(
      hu.potCbb,
      { limp: 200, iso: 500, srp: 500, "3bp": 2000, "4bp": 4800 }[kind],
    );
    assert.equal(sb.potCbb, hu.potCbb);
    assert.deepEqual(
      hu.history.map((x) => x.action),
      kind === "limp"
        ? ["call", "check"]
        : kind === "iso"
          ? ["call", "raise", "call"]
          : [
              ...Array(kind === "srp" ? 1 : kind === "3bp" ? 2 : 3).fill(
                "raise",
              ),
              "call",
            ],
    );
  }
  assert.throws(() =>
    buildScenario({
      ...scenario,
      table: "hu",
      first: "BTN/SB",
      line: "squeeze",
      coldCaller: "SB",
    }),
  );
  assert.throws(() =>
    buildScenario({ ...scenario, line: "squeeze", coldCaller: "CO" }),
  );
  assert.throws(() =>
    buildScenario({ ...scenario, line: "limp", second: "SB" }),
  );
  assert.throws(() =>
    buildScenario({ ...scenario, line: "3bp", threeToCbb: 399 }),
  );
  assert.throws(() =>
    buildScenario({ ...scenario, line: "4bp", fourToCbb: 1749 }),
  );
  assert.throws(() => buildScenario({ ...scenario, startStackCbb: 250 }));
});

test("a snapshot round-trips through real draft validation without changing raw reach or importing blockers", () => {
  const parsed = parseRangeSnapshot(JSON.stringify(example));
  assert.deepEqual(parsed, example);
  const draft = snapshotDraft(parsed);
  assert.deepEqual(parseRange(draft.oop), example.oop);
  assert.deepEqual(parseRange(draft.ip), example.ip);
  assert.equal(draft.pot, "5.5");
  assert.equal(draft.stack, "97.5");
  assert.deepEqual(effectiveSnapshotRanges(example, ["Qc", "3h", "4c"]), {
    oop: example.oop,
    ip: example.ip,
  });
  const more = { ...example, oop: { ...example.oop, AdAc: 6250 } };
  assert.deepEqual(effectiveSnapshotRanges(more, ["Qc", "As", "4h"]).oop, {
    AdAc: 6250,
  });
  assert.equal(more.oop.AsAh, 3712.5);
  assert.throws(() => effectiveSnapshotRanges(example, ["As", "3h", "4c"]));
  assert.throws(() => effectiveSnapshotRanges(example, ["Ac", "Ac", "3c"]));
  assert.throws(() => effectiveSnapshotRanges(example, ["Ac4h"]));
  for (const line of ["srp", "3bp", "4bp", "limp", "iso", "squeeze"] as const) {
    const history = buildScenario({
      ...scenario,
      table: "9max",
      first: "UTG+1",
      line,
      coldCaller: line === "squeeze" ? "BTN" : undefined,
    });
    const data = snapshotDraft(parseRangeSnapshot({ ...example, ...history }));
    const restored = restoreStudyDraft({
      ...data,
      streetMenus: JSON.stringify(data.streetMenus),
    });
    const context = readPreflopTableContext(restored.preflopTableContext);
    assert(context);
    assert.equal(context.table, "9max");
    const roles = preflopSeatRoles(context);
    assert.equal(roles.ip, "UTG+1");
    assert.equal(roles.oop, "BB");
    assert.equal(
      roles.aggressor,
      line === "limp"
        ? null
        : ["3bp", "iso", "squeeze"].includes(line)
          ? "BB"
          : "UTG+1",
    );
  }
});

test("reject stale, inconsistent or unsupported claims even when weight totals still match", () => {
  const invalid = [
    { format: "asksolver.range-snapshot/2" },
    { table: "hu" },
    { line: "iso" },
    { potCbb: 500 },
    { stackCbb: 9800 },
    { startStackCbb: 9999 },
    { anteCbb: 10 },
    { rake: "5%" },
    { seats: { oop: "BTN", ip: "BB" } },
    { history: example.history.slice(1) },
    { history: [...example.history, example.history[0]] },
    ...[
      { seat: "SB" },
      { action: "check" },
      { toCbb: 150 },
      { toCbb: 250.5 },
    ].map((p) => ({
      history: example.history.map((x, i) => (i === 3 ? { ...x, ...p } : x)),
    })),
    { oop: { AsAh: 10001 } },
    { oop: { AsAh: NaN } },
    { oop: { AcAc: 10000 } },
    { oop: {} },
    { ip: { AsKh: 2500 } },
    { source: { kind: "exact", label: "unverified" } },
    { overrides: { oop: ["AsAh", "AsAh"], ip: [] } },
    { overrides: { oop: ["bad"], ip: [] } },
    { unknown: true },
  ];
  for (const patch of invalid)
    assert.throws(
      () => parseRangeSnapshot({ ...example, ...patch }),
      JSON.stringify(patch),
    );
  const custom = {
    ...example,
    line: "custom",
    history: [],
    startStackCbb: null,
  };
  assert.deepEqual(parseRangeSnapshot(custom), custom);
  assert.throws(() =>
    parseRangeSnapshot({ ...custom, history: example.history }),
  );
});

test("the practice adapter removes only blocked cards, divides weights once and distinguishes source changes", async () => {
  const board = ["2c", "3s", "Ac"];
  const input = { ...example, oop: { AsAh: 3712.5, AdAc: 7950 } };
  assert.deepEqual(practiceRangeSource(input, board), {
    kind: "ranges",
    board,
    potCbb: 550,
    stacksCbb: [9750, 9750],
    ranges: [{ AsAh: 0.37125 }, { KsKh: 1 }],
  });
  assert.throws(() => practiceRangeSource(input, ["2c", "As"]));
  const id = await rangeSnapshotId(input);
  assert.match(id, /^[0-9a-f]{64}$/);
  assert.equal(
    id,
    await rangeSnapshotId({ ...input, oop: { AdAc: 7950, AsAh: 3712.5 } }),
  );
  assert.notEqual(id, await rangeSnapshotId(example));
  assert.notEqual(
    id,
    await rangeSnapshotId({
      ...input,
      source: { kind: "imported", label: "user" },
    }),
  );
});
