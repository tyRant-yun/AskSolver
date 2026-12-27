import test from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  checkSamples,
  sample,
} from "../../scripts/site/check-samples.mjs";
const get = (id, key) =>
  sample(id + "-" + key + ".json", catalog.cases[id].paths[key].sha256);
const near = (a, b) => assert(Math.abs(a - b) < 1e-10, a + " != " + b);
test("public 0.5 snapshots retain physical blockers, both seats and exact action order", () => {
  assert.deepEqual(checkSamples(), {
    decisions: 74,
    reports: 7,
    rows: 24168,
    files: 85,
  });
  const root = get("bb77", "root"),
    f = root.original;
  assert.deepEqual(root.actions, ["check", "bet-to:563", "bet-to:1688"]);
  assert.deepEqual(root.order, [1, 2, 0]);
  assert.deepEqual(
    f.rows.map((s) => s.length),
    [145, 152],
  );
  const [sh, sd] = ["7s7h", "7s7d"].map((c) =>
    f.rows[0].find((r) => r[0] === c),
  );
  near(sh[5][1], 0.9241681469451839);
  near(sd[5][1], 0.771056598820888);
  near(sh[6][1] - sh[6][2], 0.004813671112060547);
  assert(f.frequencies[2] > f.frequencies[1]);
  assert.equal(get("bb77", "small-jam").callCostBb, 83.37);
  const turns = get("bb77", "to-turn").cards;
  assert.equal(turns.length, 49);
  assert(turns.every((c) => c.ev.every((x) => x === null)));
  const turn = get("bb77", "turn-kc");
  near(turn.breakdown[0].totalEv, 19.938565779520168);
  near(turn.breakdown[1].totalEv, 6.16647302749181);
  assert.equal(
    get("bb77", "turn-7h").original.rows[0].find((r) => r[0] === "7s7h")[2],
    0,
  );
});
test("river +10 pp and nine-combo AJo lock have separate controls and payoff bases", () => {
  const c = catalog.cases["river-lock"],
    root = get("river-lock", "root"),
    bet = get("river-lock", "bet");
  near(c.lock.target.onReference - bet.original.frequencies[0], 0.1);
  near(c.lock.target.achieved, bet.locked.frequencies[0]);
  assert(bet.locked.frequencies[0] < c.lock.target.onReference);
  near(root.locked.ev[0] - root.original.ev[0], 0.455895000315044);
  const p = sample("pair.json", c.pairHash);
  near(p.deltaBb, 0.18091489150190443);
  assert(p.deltaBoundsBb[0] > 0);
  assert.notEqual(
    p.views[0].baseline.frequencies[1],
    root.original.frequencies[1],
  );
  assert.notEqual(p.views[0].locked.frequencies[1], root.locked.frequencies[1]);
});
