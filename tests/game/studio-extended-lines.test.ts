import assert from "node:assert/strict";
import test from "node:test";
import { allCombos } from "../../src/modules/study/domain.ts";
import {
  buildScenario,
  verifySpot,
} from "../../src/modules/analysis/studio-scenario.ts";
import {
  defaultPreset,
  generatePreset,
} from "../../src/modules/analysis/studio-presets.ts";
import {
  preflopSeatRoles,
  scenarioLabel,
  readPreflopTableContext,
} from "../../src/modules/analysis/preflop-table-context.ts";
import {
  parseRangeSnapshot,
  snapshotDraft,
} from "../../src/modules/analysis/studio-snapshot.ts";
import {
  favoriteDraft,
  readFavorite,
} from "../../src/modules/analysis/studio-favorites.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import { decisionForHand } from "../../src/modules/analysis/studio-pair.ts";
import {
  sceneDecision,
  revisePreset,
} from "../../src/modules/analysis/studio-decision-plan.ts";

const setup = {
  table: "6max",
  line: "5bp",
  first: "BTN",
  second: "BB",
  startStackCbb: 10000,
  openToCbb: 250,
  threeToCbb: 1000,
  fourToCbb: 2400,
  fiveToCbb: 5000,
} as const;
test("five bets respect minimum increments, dead blinds, aggressor and the exact closed action history", () => {
  const spot = buildScenario(setup);
  assert.deepEqual(spot.history.slice(-6), [
    { seat: "BTN", action: "raise", toCbb: 250 },
    { seat: "SB", action: "fold", toCbb: 50 },
    { seat: "BB", action: "raise", toCbb: 1000 },
    { seat: "BTN", action: "raise", toCbb: 2400 },
    { seat: "BB", action: "raise", toCbb: 5000 },
    { seat: "BTN", action: "call", toCbb: 5000 },
  ]);
  assert.equal(spot.potCbb, 10050);
  assert.equal(spot.stackCbb, 5000);
  verifySpot(spot);
  assert.throws(
    () => buildScenario({ ...setup, fiveToCbb: 3799 }),
    /min-raise/,
  );
  assert.equal(buildScenario({ ...setup, fiveToCbb: 3800 }).potCbb, 7650);
  assert.throws(() => buildScenario({ ...setup, fiveToCbb: 10000 }), /all-in/);
  assert.throws(
    () => verifySpot({ ...spot, history: spot.history.slice(0, -1) }),
    /history/,
  );
});
test("HU limp, isolation to four, limp raise to 12.5 and call stays distinct from open/3bet", () => {
  const form = defaultPreset("hu", "limp-reraise");
  const plan = generatePreset(form),
    s = plan.snapshot;
  assert.deepEqual(
    s.history.map((a) => [a.seat, a.action, a.toCbb]),
    [
      ["BTN/SB", "call", 100],
      ["BB", "raise", 400],
      ["BTN/SB", "raise", 1250],
      ["BB", "call", 1250],
    ],
  );
  assert.deepEqual([s.potCbb, s.stackCbb], [2500, 8750]);
  const ctx = readPreflopTableContext(snapshotDraft(s).preflopTableContext)!;
  assert.deepEqual(preflopSeatRoles(ctx), {
    oop: "BB",
    ip: "BTN/SB",
    opener: null,
    aggressor: "BTN/SB",
    caller: "BB",
  });
  assert.match(scenarioLabel(ctx, "en"), /limp.*isolat.*raise.*call/i);
  assert.deepEqual(s.oop, plan.branches.last);
  assert.deepEqual(s.ip, plan.branches.four);
  assert.throws(
    () => generatePreset({ ...form, sizes: { ...form.sizes, three: "6.99" } }),
    /min-raise/,
  );
  const old = sceneDecision(form, plan, "defend", 0);
  const locked = revisePreset(form, "defend", {
    ...old.request,
    locks: { AsAh: [40, 60] },
  });
  const next = generatePreset(locked);
  assert.equal(next.branches.four.AsAh, next.branches.open.AsAh * 0.6);
});
test("5-bet is a sibling of call 4-bet, pending fifth action and final call draw only on own reach", async () => {
  for (const table of ["hu", "6max", "9max"] as const) {
    const f = defaultPreset(table, "5bp");
    f.sizes.five = "50";
    f.targets = { ...f.targets, last: "24.5", five: "19.625", finish: "37" };
    f.locks = { last: { AsAh: [10, 90] } };
    const plan = generatePreset(f),
      { branches: b, snapshot: s, late } = plan;
    assert.equal(
      s.history.length,
      Number(table === "hu" ? 2 : table === "6max" ? 6 : 9) + 3,
    );
    assert.equal(s.potCbb, table === "hu" ? 10000 : 10050);
    const ratio = (a: typeof b.call, p: typeof b.call, n: number) =>
      assert.ok(
        Math.abs((100 * weightedCombos(a)) / weightedCombos(p) - n) < 1e-9,
      );
    ratio(b.last, b.three, 24.5);
    ratio(late.five, b.three, 19.625);
    ratio(late.finish, b.four, 37);
    for (const c of allCombos) {
      assert.ok((late.five[c] ?? 0) + (b.last[c] ?? 0) <= (b.three[c] ?? 0), c);
      assert.ok((late.finish[c] ?? 0) <= (b.four[c] ?? 0), c);
    }
    assert.equal(late.five.AsAh, b.three.AsAh * 0.9);
    assert.deepEqual(s.ip, late.finish);
    assert.deepEqual(s.oop, late.five);
    assert.equal(decisionForHand(plan, "oop", "AA").slot, "five");
    assert.equal(decisionForHand(plan, "ip", "AA").slot, "finish");
    const ctx = readPreflopTableContext(snapshotDraft(s).preflopTableContext)!;
    const roles = preflopSeatRoles(ctx);
    assert.equal(roles.aggressor, "BB");
    assert.equal(roles.caller, f.first);
    assert.match(scenarioLabel(ctx), /5-bet/);
    assert.deepEqual(parseRangeSnapshot(JSON.stringify(s)), s);
    assert.deepEqual(
      (await readFavorite(await favoriteDraft(s, f))).snapshot,
      s,
    );
    const changed = {
      ...s,
      history: s.history.map((a, i) =>
        i === s.history.length - 1 ? { ...a, seat: s.seats.oop } : a,
      ),
    };
    assert.throws(() => parseRangeSnapshot(changed), /history/);
    assert.throws(
      () => generatePreset({ ...f, targets: { ...f.targets, last: "90" } }),
      /capacity|lock-conflict/,
    );
  }
});
