import assert from "node:assert/strict";
import test from "node:test";
import {
  allCombos,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import {
  analyzeBoard,
  type RangePair,
} from "../../src/modules/analysis/studio-equity.ts";
import { independentRankMade } from "../../runtime/engines/independent-hand-rank.mjs";
import { cardId } from "../../src/modules/analysis/studio-strength.ts";

const close = (a: number, b: number) =>
  assert.ok(
    Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-10,
    `${a} vs ${b}`,
  );
const cards = (s: string) => s.split(" ");
const ids = (c: string) => [cardId(c.slice(0, 2)), cardId(c.slice(2))];

// Deliberately enumerate compatible pairs first. No sorted buckets,
// subtractions or hand-class assumptions are shared with the worker.
function oracle(left: RangeWeights, right: RangeWeights, board: string[]) {
  const seen = board.map(cardId);
  let wins = 0,
    ties = 0,
    losses = 0;
  for (const [a, u] of Object.entries(left)) {
    for (const [b, v] of Object.entries(right)) {
      const x = ids(a),
        y = ids(b);
      const dead = new Set([...seen, ...x, ...y]);
      if (dead.size !== seen.length + 4) continue;
      const finish = (extra: number[]) => {
        const diff =
          independentRankMade([...seen, ...x, ...extra]) -
          independentRankMade([...seen, ...y, ...extra]);
        if (diff > 0) wins += u * v;
        else if (diff === 0) ties += u * v;
        else losses += u * v;
      };
      if (seen.length === 5) finish([]);
      else
        for (let k = 0; k < 52; k++) {
          if (dead.has(k)) continue;
          if (seen.length === 4) finish([k]);
          else for (let l = 0; l < k; l++) if (!dead.has(l)) finish([k, l]);
        }
    }
  }
  const sum = wins + ties + losses;
  return { win: wins / sum, tie: ties / sum, equity: (wins + ties / 2) / sum };
}

test("independent physical showdown enumeration matches both seats and each hand on every postflop street", () => {
  const pair = {
    oop: { AsAh: 10000, KsKh: 5000, Ac9c: 17 },
    ip: { AsAd: 3700, QsQh: 9500, JsTs: 8000 },
  };
  const old = structuredClone(pair);
  for (const board of [
    cards("Ac 8s 7s"),
    cards("Ac 8s 7s Qs"),
    cards("Ac 8s 7s Qs 2h"),
  ]) {
    const out = analyzeBoard(pair, board);
    assert.equal(out.runoutsPerPair, [990, 44, 1][board.length - 3]);
    assert.equal(out.oop.excluded, 1);
    close(out.oop.live, 1.5);
    const live = board.includes("Qs") ? 0.8 : 1.75;
    assert.equal(out.ip.excluded, board.includes("Qs") ? 1 : 0);
    close(out.jointMass, live + 0.5 * (live + 0.37));
    close(out.oop.equity + out.ip.equity, 1);
    for (const side of ["oop", "ip"] as const) {
      const opponent = pair[side === "oop" ? "ip" : "oop"];
      const expected = oracle(pair[side], opponent, board);
      close(out[side].win, expected.win);
      close(out[side].tie, expected.tie);
      close(out[side].equity, expected.equity);
      for (const row of out[side].rows) {
        close(
          row.equity!,
          oracle({ [row.combo]: 10000 }, opponent, board).equity,
        );
      }
      close(
        out[side].made.reduce((a, b) => a + b, 0),
        1,
      );
      close(
        out[side].rows.reduce((a, b) => a + b.share, 0),
        1,
      );
    }
  }
  assert.deepEqual(pair, old);
});

test("blocked opponents do not count as losses, tiny wins survive and a true zero stays exact", () => {
  const board = cards("Ac Kc 8h 7s 2d");
  const pair = {
    oop: { "9s9h": 9999, AsAd: 1 },
    ip: { "9s9d": 10000, "9h9d": 3000, AsAh: 9800, "6d5d": 1e-14 },
  };
  const report = analyzeBoard(pair, board);
  const nines = report.oop.rows.find((c) => c.combo === "9s9h")!;
  assert.ok(nines.equity! > 0);
  close(nines.equity!, 1e-14 / (9800 + 1e-14));
  assert.equal(
    analyzeBoard(
      { ...pair, ip: { ...pair.ip, "6d5d": 0 } },
      board,
    ).oop.rows.find((c) => c.combo === "9s9h")!.equity,
    0,
  );
  const blocked = analyzeBoard(
    { oop: { AsAd: 3000, "4c3c": 1e-10 }, ip: { AsAh: 3000 } },
    board,
  );
  const dead = blocked.oop.rows.find((r) => r.combo === "AsAd")!;
  assert.equal(dead.equity, null);
  assert.equal(dead.share, 0);
  assert.equal(dead.compatible, 0);
  const rareBlocker = analyzeBoard(
    { oop: { AsAd: 1 }, ip: { AsAh: 1e-14, KsKh: 10000 } },
    board,
  );
  close(rareBlocker.oop.rows[0].blockedShare, 1e-18);
  close(blocked.jointMass, 3e-15);
  assert.throws(
    () => analyzeBoard({ oop: { AsAd: 1 }, ip: { AsAh: 1 } }, board),
    /range-analysis-incompatible/,
  );
  assert.throws(
    () => analyzeBoard(pair, cards("Ac Ac 7s")),
    /range-analysis-board/,
  );
});

test("absolute nuts and blocker shares use the physical board, including a shared straight flush", () => {
  const input = {
    oop: { AsAh: 10000, "3c2c": 10000 },
    ip: { AsAd: 10000, JsJc: 10000 },
  };
  const flop = analyzeBoard(input, cards("Ac 9h 7d"));
  close(flop.oop.nuts, 1 / 3);
  close(flop.ip.nuts, 1 / 3);
  close(flop.oop.rows.find((r) => r.combo === "AsAh")!.blockedShare, 0.5);
  const shared = analyzeBoard(input, cards("8s 9s Ts Js Qs"));
  assert.equal(shared.oop.equity, 0.5);
  assert.equal(shared.ip.tie, 1);
  // Ks9s cannot be held. Ks alone would make a higher straight flush.
  assert.equal(shared.ip.nuts, 0);
  const royal = analyzeBoard(
    { oop: { "7s7h": 10000 }, ip: { "8h8c": 1 } },
    cards("As Ks Qs Js Ts"),
  );
  assert.equal(royal.oop.nuts, 1);
  assert.equal(royal.ip.nuts, 1);
});

test("full deck board removal and exact ties are symmetric across seats", () => {
  const all = Object.fromEntries(allCombos.map((c) => [c, 10000]));
  const report = analyzeBoard({ oop: all, ip: all }, cards("Ac 9h 7d"));
  close(report.oop.equity, 0.5);
  close(report.oop.raw, 1326);
  close(report.ip.live, 1176);
  close(report.jointMass, 1176 * 1081);
  close(report.overlap, 1);
  close(report.oop.rows[0].compatible, 1081);
  close(report.ip.nuts, 3 / 1176);
});

test("suit changes affect both overlap and compatible mass without altering row order", () => {
  const a: RangePair = {
    oop: { AsKs: 10000, AhKh: 5000 },
    ip: { AhKh: 5000, QdJd: 10000 },
  };
  const board = cards("9d 8c 6c 3d 2s");
  const r = analyzeBoard(a, board);
  close(r.overlap, 0.5 / 2.5);
  close(r.jointMass, 2);
  const s = analyzeBoard({ ...a, ip: { AdKd: 5000, QdJd: 10000 } }, board);
  close(s.overlap, 0);
  close(s.jointMass, 2.25);
  assert.deepEqual(
    s.oop.rows.map((x) => x.combo),
    r.oop.rows.map((x) => x.combo),
  );
});

test("an entire board royal flush stays exactly 50/50 across different distributions", () => {
  const all = Object.fromEntries(
    allCombos.map((c, i) => [c, ((i * 17) % 10000) + 0.2225]),
  );
  const withoutAA = Object.fromEntries(
    Object.entries(all).filter(([c]) => !(c[0] === "A" && c[2] === "A")),
  );
  const r = analyzeBoard({ oop: all, ip: withoutAA }, cards("As Ks Qs Js Ts"));
  for (const p of [r.oop, r.ip]) {
    assert.equal(p.equity, 0.5);
    assert.equal(p.tie, 1);
    assert.equal(p.made[8], 1);
    assert.equal(p.nuts, 1);
  }
});
