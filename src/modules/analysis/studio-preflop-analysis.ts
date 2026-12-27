import { type RangeWeights } from "../study/domain.ts";
import { describeRange, weightedCombos } from "./range-builder-model.ts";
import {
  compatible,
  firstCard,
  lastCard,
  preparePair,
  type RangePair,
} from "./studio-equity.ts";
import { strengthOn } from "./studio-strength.ts";

export function describeStructure(
  weights: RangeWeights,
  board: readonly string[],
) {
  const r = describeRange(weights, board);
  const sum = (test: (c: string) => boolean) =>
    weightedCombos(
      Object.fromEntries(Object.entries(r.weights).filter(([c]) => test(c))),
    );
  return {
    raw: r.raw,
    live: r.live,
    coverage: r.coverage,
    excluded: r.excluded.length,
    physical: r.effectiveCount,
    pairs: sum((c) => c[0] === c[2]),
    suited: sum((c) => c[1] === c[3]),
    offsuit: sum((c) => c[0] !== c[2] && c[1] !== c[3]),
    high: sum((c) => "AKQJT".includes(c[0]) && "AKQJT".includes(c[2])),
  };
}

function sampler(ids: number[], weight: (i: number) => number) {
  const choices: number[] = [],
    ends: number[] = [];
  let mass = 0;
  for (const i of ids) {
    const w = weight(i);
    if (w > 0) {
      mass += w;
      choices.push(i);
      ends.push(mass);
    }
  }
  if (!mass) throw Error("range-analysis-incompatible");
  return (u: number) => {
    let lo = 0,
      hi = ends.length - 1;
    const point = u * mass;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (ends[m] <= point) lo = m + 1;
      else hi = m;
    }
    return choices[lo];
  };
}

export type PreflopReport = ReturnType<typeof samplePreflop>;
// Deterministic study sampler. Independent of the dealer and solver. Draw
// OOP by joint reach, then IP from the compatible subset, then five cards
// uniformly from the remaining 48. A bounded fallback avoids retry loops on
// almost mutually blocked hands.
export function samplePreflop(pair: RangePair) {
  const { w, opp, indices, jointMass, intersection, overlap, live } =
    preparePair(pair, []);
  const left = sampler(indices[0], (i) => w[0][i] * opp[0][i]);
  const right = sampler(indices[1], (i) => w[1][i]);
  const conditional = new Map<number, ReturnType<typeof sampler>>();
  const samples = 49152,
    seed = 0x3452bd17;
  let state = seed;
  function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const opponent = (hero: number) => {
    if (opp[0][hero] > 0.2 * live[1]) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const i = right(random());
        if (compatible(hero, i)) return i;
      }
    }
    let from = conditional.get(hero);
    if (!from) {
      from = sampler(indices[1], (i) => (compatible(hero, i) ? w[1][i] : 0));
      conditional.set(hero, from);
    }
    return from(random());
  };
  const used = new Uint32Array(52);
  const board = [0, 0, 0, 0, 0];
  let win = 0,
    tie = 0;
  for (let k = 1; k <= samples; k++) {
    const i = left(random()),
      j = opponent(i);
    used[firstCard[i]] =
      used[lastCard[i]] =
      used[firstCard[j]] =
      used[lastCard[j]] =
        k;
    for (let n = 0; n < 5; n++) {
      let c;
      do {
        c = Math.floor(random() * 52);
      } while (used[c] === k);
      used[c] = k;
      board[n] = c;
    }
    const score = strengthOn(board);
    const delta =
      score(firstCard[i], lastCard[i]) - score(firstCard[j], lastCard[j]);
    if (delta > 0) win++;
    else if (delta === 0) tie++;
  }
  const loss = samples - win - tie;
  const side = (wins: number) => ({
    win: wins / samples,
    tie: tie / samples,
    equity: (wins + tie / 2) / samples,
  });
  const oop = side(win),
    ip = side(loss);
  const standardError = Math.sqrt(
    ((win + tie / 4) / samples - oop.equity ** 2) / (samples - 1),
  );
  return {
    method: "sampled-showdown" as const,
    seed,
    samples,
    standardError,
    oop,
    ip,
    overlap,
    intersection,
    jointMass,
  };
}
