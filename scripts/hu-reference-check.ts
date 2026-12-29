/** Offline assertions independent of UI summaries and vector best-response
 * recursion. Run with the pinned source directory and optionally an independently
 * sampled physical matrix. No study or practice storage is read or written.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { strengthOn } from "../src/modules/analysis/studio-strength.ts";
import { allCombos, handByCombo } from "../src/modules/study/domain.ts";
import { compatiblePairs, labels } from "./hu-physical-equity.ts";
import { readPhysical, replay, type Replay } from "./hu-reference-replay.ts";
import {
  parseTree,
  matchups,
  readSource,
  DEALS,
} from "./hu-reference-source.ts";
import { lines, solve, type Line } from "./hu-single-size.ts";

const [, , base, physical] = process.argv;
assert(base, "expected pinned directory");
const { counts, equity, fallback, maxSwapped } = matchups(base);
const close = (a: number, b: number, e = 1e-10) =>
  assert(Math.abs(a - b) <= e, `${a} != ${b}`);
assert.equal(counts[0], 6);
assert.equal(counts[1], 36);
assert.equal(counts[13], 12);
assert.equal(counts[91], 36);
assert.equal(fallback, 128856);
close(maxSwapped, 0.01125);

function exhaustive(cards: number[]) {
  const deck = Array.from({ length: 52 }, (_, i) => i).filter(
    (c) => !cards.includes(c),
  );
  let result = 0,
    n = 0;
  for (let a = 0; a < 44; a++)
    for (let b = a + 1; b < 45; b++)
      for (let c = b + 1; c < 46; c++)
        for (let d = c + 1; d < 47; d++)
          for (let e = d + 1; e < 48; e++) {
            const rank = strengthOn([
              deck[a],
              deck[b],
              deck[c],
              deck[d],
              deck[e],
            ]);
            const x = rank(cards[0], cards[1]),
              y = rank(cards[2], cards[3]);
            result += x > y ? 1 : x === y ? 0.5 : 0;
            n++;
          }
  assert.equal(n, 1712304);
  return result / n;
}
const examples = compatiblePairs(0, 1).slice(0, 6);
const variant = (c: number[]) =>
  c.slice(2).filter((card) => c.slice(0, 2).some((h) => (h & 3) === (card & 3)))
    .length;
const exact = [0, 1, 2].map((k) =>
  exhaustive(examples.find((row) => variant(row) === k)!),
);
const aa = (exact[0] + 4 * exact[1] + exact[2]) / 6;
close(aa, 0.8194605046767397);
console.log(
  "AA vs KK · 3 x 1,712,304 boards · 1/4/1 suit multiplicity",
  exact,
  aa,
  "source",
  equity[1],
);

// The largest swap discrepancy in the pinned lookup is also the largest
// discrepancy in the two independent physical samples. Remove sampling error
// for that pair. With Ks2s, Kh4s and Kh4d represent every legal suit pattern.
const k2 = labels.indexOf("K2s"),
  k4 = labels.indexOf("K4o");
const kings = compatiblePairs(k2, k4);
const suited = kings.filter((c) => variant(c) === 1);
const distinct = kings.filter((c) => variant(c) === 0);
assert.equal(kings.length, 36);
assert.equal(suited.length, 12);
assert.equal(distinct.length, 24);
const kingValues = [exhaustive(suited[0]), exhaustive(distinct[0])];
const king = (kingValues[0] + 2 * kingValues[1]) / 3;
const lookup = equity[k2 * 169 + k4],
  reverse = equity[k4 * 169 + k2];
close(lookup, 0.50706);
close(king, 0.49386041653039797);
assert(king < 0.5 && lookup > 0.5);
close(Math.abs(lookup + reverse - 1), maxSwapped);
console.log(
  "K2s vs K4o · 2 x 1,712,304 boards · 1/2 suit multiplicity",
  kingValues,
  { exact: king, lookup, reversed: 1 - reverse, difference: lookup - king },
);

// Independently re-read all physical hands, excluding collisions before
// applying each seat's previous action factors. Check both seats and a capped
// response. Use string cards instead of the compiler's suit masks.
const cards = allCombos.map(
  (c) => [c.slice(0, 2), c.slice(2), labels.indexOf(handByCombo[c])] as const,
);
const raw = JSON.parse(
  gunzipSync(
    readFileSync(join(base, "preflop_169class_100bb_anteNone.json.gz")),
  ).toString(),
).infosets;
const reference = replay(readSource(base, 100).tree, counts, equity);
let pairs = 0,
  open = 0,
  third = 0,
  fourth = 0,
  call = 0;
const reachByHand = labels.map(() => 0),
  showdown = labels.map(() => 0);
for (const [a, b, i] of cards)
  for (const [c, d, j] of cards) {
    if (a === c || a === d || b === c || b === d) continue;
    pairs++;
    const x = raw["||p|"].strategy[labels[i]][3];
    const y = x * raw["||p|b300"].strategy[labels[j]][3];
    const z = y * raw["||p|b300r900"].strategy[labels[i]][2];
    open += x;
    third += y;
    fourth += z;
    call += z * raw["||p|b300r900r2100"].strategy[labels[j]][1];
    reachByHand[j] += z;
    showdown[j] += z * 21 * (1 - 2 * equity[i * 169 + j]);
  }
assert.equal(pairs, DEALS);
close(open / pairs, reference.records.get("b300")!.reach);
close(third / pairs, reference.records.get("b300r900")!.reach);
const last = reference.records.get("b300r900r2100")!;
close(fourth / pairs, last.reach);
close(call / fourth, last.frequencies[1]);
for (let i = 0; i < 169; i++) {
  close(reachByHand[i] / fourth, last.shares[i]);
  close(last.actionEv[i][0], -9);
  close(last.actionEv[i][1], showdown[i] / reachByHand[i]);
}
console.log({
  pairs,
  open: open / pairs,
  third: third / pairs,
  fourth: fourth / pairs,
  call: call / fourth,
  handChecks: 169,
});
assert(reference.nashConv < 0.00002);
assert(reference.records.get("b200r600r1400")!.meanLocalGain > 0.1);
assert(!reference.records.has("b250"));
assert(!reference.records.has("b300r900r2100A"));
assert.throws(() => parseTree({ ...raw, "||p|b250": raw["||p|b200"] }, 100));
assert.throws(() =>
  parseTree(
    { ...raw, "||p|b300": { ...raw["||p|b300"], actions: ["fold", "call"] } },
    100,
  ),
);
const fake = structuredClone(raw);
fake["||p|"].strategy.AA[0] = 1;
assert.throws(() => parseTree(fake, 100));
assert.throws(() => parseTree(raw, 20));
assert.throws(() =>
  solve({ stack: 100, open: 2.5, three: 10, four: 17 }, counts, equity),
);
console.log(
  "Refusals verified: off-tree size, fifth raise, extra node, short menu, invalid row, wrong depth and minimum raise",
);

// Test the five-plan solver via a second normal-form implementation: explicitly
// enumerate all 25 pairs of pure strategies and accumulate full payoffs. A
// player must choose ONE response for each of their own classes, not one per
// opponent class.
function normalForm(line: Line, p: Replay, matrix: number[]) {
  const { open: o, three: t, four: f, stack: s } = line;
  const b = "b" + 100 * o,
    r = b + "r" + 100 * t,
    k = r + "r" + 100 * f;
  const at = (path: string, h: number) => p.records.get(path)!.node.policy[h];
  const btn = labels.map((_, i) => {
    const a = at("", i),
      d = at(r, i),
      z = at(k + "A", i);
    return [
      a[0],
      a[1] * d[0],
      a[1] * d[1],
      a[1] * d[2] * z[0],
      a[1] * d[2] * z[1],
    ];
  });
  const bb = labels.map((_, j) => {
    const u = at(b, j),
      v = at(k, j);
    return [u[0], u[1], u[2] * v[0], u[2] * v[1], u[2] * v[2]];
  });
  const vb = labels.map(() => [0, 0, 0, 0, 0]),
    vv = labels.map(() => [0, 0, 0, 0, 0]);
  let mean = 0;
  for (let i = 0; i < 169; i++)
    for (let j = 0; j < 169; j++) {
      const d = 2 * matrix[169 * i + j] - 1,
        m = counts[169 * i + j] / DEALS;
      const table = [
        [-0.5, -0.5, -0.5, -0.5, -0.5],
        [1, o * d, -o, -o, -o],
        [1, o * d, t * d, t * d, t * d],
        [1, o * d, t, f * d, -f],
        [1, o * d, t, f * d, s * d],
      ];
      for (let x = 0; x < 5; x++)
        for (let y = 0; y < 5; y++) {
          const value = m * table[x][y];
          vb[i][x] += bb[j][y] * value;
          vv[j][y] -= btn[i][x] * value;
          mean += btn[i][x] * bb[j][y] * value;
        }
    }
  close(mean, p.btn.value);
  close(
    vb.reduce((v, row) => v + Math.max(...row), 0),
    p.btn.br,
  );
  close(
    vv.reduce((v, row) => v + Math.max(...row), 0),
    p.bb.br,
  );
}
const matrix = physical ? readPhysical(physical) : null;
if (matrix) close(matrix.eq[1], aa, 5 * matrix.se[1]);
for (const line of [lines[1], lines[4], lines[7]]) {
  const eq = matrix?.eq ?? equity;
  const result = solve(line, counts, eq);
  normalForm(line, result, eq);
  console.log("25-plan-pair verification", line, result.nashConv);
}
console.log("PASS");
