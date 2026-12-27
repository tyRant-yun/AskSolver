import { allCombos, type RangeWeights } from "../study/domain.ts";
import { weightedCombos } from "./range-builder-model.ts";
import { validateWeights } from "./range-studio-calibration.ts";
import { cardId, strengthOn } from "./studio-strength.ts";

export type RangePair = { oop: RangeWeights; ip: RangeWeights };
export type BoardReport = ReturnType<typeof analyzeBoard>;

const n = allCombos.length;
export const firstCard = Int8Array.from(allCombos, (c) =>
  cardId(c.slice(0, 2)),
);
export const lastCard = Int8Array.from(allCombos, (c) => cardId(c.slice(2)));
const both = () => [new Float64Array(n), new Float64Array(n)];

export function compatible(i: number, j: number) {
  return (
    firstCard[i] !== firstCard[j] &&
    firstCard[i] !== lastCard[j] &&
    lastCard[i] !== firstCard[j] &&
    lastCard[i] !== lastCard[j]
  );
}

// Public cards remove support once. The opponent is conditioned separately
// for each private combo. Never replace either editable range by these masses.
export function preparePair(pair: RangePair, board: readonly string[]) {
  if (
    new Set(board).size !== board.length ||
    board.some((c) => !/^([2-9TJQKA][cdhs])$/.test(c))
  )
    throw Error("range-analysis-board");
  const publicCards = board.map(cardId);
  const known = new Set(publicCards);
  const raw = [pair.oop, pair.ip];
  for (const w of raw) validateWeights(w);
  const w = both(),
    opp = both(),
    blocked = both();
  const live = [0, 0],
    excluded = [0, 0],
    active: number[] = [];
  const indices: number[][] = [[], []];
  let union = 0,
    intersection = 0;
  for (let i = 0; i < n; i++) {
    const c = allCombos[i];
    for (let p = 0; p < 2; p++) {
      if (!raw[p][c]) continue;
      if (known.has(firstCard[i]) || known.has(lastCard[i])) {
        excluded[p]++;
        continue;
      }
      w[p][i] = raw[p][c] / 10000;
      if (!w[p][i]) throw Error("range-analysis-precision");
      live[p] += w[p][i];
      indices[p].push(i);
    }
    if (w[0][i] || w[1][i]) active.push(i);
    union += Math.max(w[0][i], w[1][i]);
    intersection += Math.min(w[0][i], w[1][i]);
  }
  if (!live[0] || !live[1])
    throw Error(
      live[0] ? "range-analysis-empty-ip" : "range-analysis-empty-oop",
    );
  // Direct nonnegative sums are also the independent mass check for every
  // showdown sweep. One 1176 x 1176 pass on a full flop is sufficient.
  for (const i of indices[0])
    for (const j of indices[1]) {
      if (!compatible(i, j)) {
        blocked[0][i] += w[1][j];
        blocked[1][j] += w[0][i];
        continue;
      }
      opp[0][i] += w[1][j];
      opp[1][j] += w[0][i];
    }
  let jointMass = 0;
  for (const i of indices[0]) {
    const value = w[0][i] * opp[0][i];
    if (!value && opp[0][i]) throw Error("range-analysis-precision");
    jointMass += value;
  }
  if (!(jointMass > 0)) throw Error("range-analysis-incompatible");
  const available = Array.from({ length: 52 }, (_, i) => i).filter(
    (i) => !known.has(i),
  );
  return {
    raw,
    w,
    opp,
    blocked,
    known,
    publicCards,
    available,
    active,
    indices,
    excluded,
    live,
    jointMass,
    overlap: intersection / union,
    intersection,
  };
}

// Each runout sorts at most 1081 distinct hands. For a rank bucket, the
// two prefix sums on either side give wins and losses. Track both physical
// card incidences to exclude impossible opponents without rescaling ties.
class Pool {
  total = 0;
  count = 0;
  byCard = new Float64Array(52);
  counts = new Uint16Array(52);
  clear() {
    this.total = this.count = 0;
    this.byCard.fill(0);
    this.counts.fill(0);
  }
  add(i: number, v: number) {
    if (!v) return;
    this.total += v;
    this.count++;
    this.byCard[firstCard[i]] += v;
    this.byCard[lastCard[i]] += v;
    this.counts[firstCard[i]]++;
    this.counts[lastCard[i]]++;
  }
  compatibleMass(
    i: number,
    order: Float64Array,
    from: number,
    to: number,
    weights: Float64Array,
    self: number,
  ) {
    const a = firstCard[i],
      b = lastCard[i];
    // An overlapping physical pair is counted twice in the tie bucket only.
    const count = this.count - this.counts[a] - this.counts[b] + (self ? 1 : 0);
    if (!count) return 0;
    const mass = this.total - this.byCard[a] - this.byCard[b] + self;
    if (mass > this.total * 1e-4) return mass;
    // Cancellation risk selects a slower exact-support algorithm. No
    // positive hand, however rare, is discarded by this condition.
    let direct = 0;
    for (let j = from; j < to; j++) {
      const k = order[j] & 2047;
      if (compatible(i, k)) direct += weights[k];
    }
    return direct;
  }
}

function showdown(
  ctx: ReturnType<typeof preparePair>,
  progress?: (done: number, total: number) => void,
) {
  const { active, w, available, publicCards, indices, opp } = ctx;
  const order = new Float64Array(active.length);
  const win = both(),
    tie = both(),
    lose = both();
  const lower = [new Pool(), new Pool()];
  const equal = [new Pool(), new Pool()];
  const total =
    publicCards.length === 3 ? 1176 : publicCards.length === 4 ? 48 : 1;
  let visited = 0;
  function run(x = -1, y = -1) {
    const board =
      x < 0
        ? publicCards
        : y < 0
          ? [...publicCards, x]
          : [...publicCards, x, y];
    const score = strengthOn(board);
    let size = 0;
    for (const i of active) {
      const a = firstCard[i],
        b = lastCard[i];
      if (a === x || a === y || b === x || b === y) continue;
      // Encode in a double, not a 32-bit shift. Largest score uses 24 bits.
      order[size++] = score(a, b) * 2048 + i;
    }
    order.subarray(0, size).sort();
    lower[0].clear();
    lower[1].clear();
    for (let start = 0; start < size; ) {
      let end = start + 1;
      const rank = Math.floor(order[start] / 2048);
      while (end < size && Math.floor(order[end] / 2048) === rank) end++;
      if (end > start + 1) {
        equal[0].clear();
        equal[1].clear();
        for (let j = start; j < end; j++) {
          const i = order[j] & 2047;
          equal[0].add(i, w[0][i]);
          equal[1].add(i, w[1][i]);
        }
      }
      for (let j = start; j < end; j++) {
        const i = order[j] & 2047;
        for (let p = 0; p < 2; p++) {
          if (!w[p][i]) continue;
          const q = 1 - p;
          win[p][i] += lower[q].compatibleMass(i, order, 0, start, w[q], 0);
          if (end > start + 1)
            tie[p][i] += equal[q].compatibleMass(
              i,
              order,
              start,
              end,
              w[q],
              w[q][i],
            );
        }
      }
      for (let j = start; j < end; j++) {
        const i = order[j] & 2047;
        lower[0].add(i, w[0][i]);
        lower[1].add(i, w[1][i]);
      }
      start = end;
    }
    // A separate reverse sweep avoids deriving a very small loss as
    // total - wins - ties. This also checks every seat's denominator.
    lower[0].clear();
    lower[1].clear();
    for (let end = size; end > 0; ) {
      let start = end - 1;
      const rank = Math.floor(order[start] / 2048);
      while (start > 0 && Math.floor(order[start - 1] / 2048) === rank) start--;
      for (let j = start; j < end; j++) {
        const i = order[j] & 2047;
        for (let p = 0; p < 2; p++)
          if (w[p][i])
            lose[p][i] += lower[1 - p].compatibleMass(
              i,
              order,
              end,
              size,
              w[1 - p],
              0,
            );
      }
      for (let j = start; j < end; j++) {
        const i = order[j] & 2047;
        lower[0].add(i, w[0][i]);
        lower[1].add(i, w[1][i]);
      }
      end = start;
    }
    if (++visited % 32 === 0 || visited === total) progress?.(visited, total);
  }
  if (publicCards.length === 5) run();
  else if (publicCards.length === 4) for (const c of available) run(c);
  else
    for (let a = 1; a < available.length; a++)
      for (let b = 0; b < a; b++) run(available[a], available[b]);
  const runoutsPerPair =
    publicCards.length === 3 ? 990 : publicCards.length === 4 ? 44 : 1;
  for (let p = 0; p < 2; p++)
    for (const i of indices[p]) {
      const expected = opp[p][i] * runoutsPerPair;
      const actual = win[p][i] + tie[p][i] + lose[p][i];
      if (Math.abs(expected - actual) > 1e-9 * expected)
        throw Error("range-analysis-mass");
    }
  return { win, tie, lose, runoutsPerPair };
}

// Theoretical current nuts are measured over every legal holding on this
// board, not just the two selected ranges. "Made" uses joint reach shares.
export function analyzeBoard(
  pair: RangePair,
  board: readonly string[],
  progress?: (done: number, total: number) => void,
) {
  if (board.length < 3 || board.length > 5) throw Error("range-analysis-board");
  const ctx = preparePair(pair, board);
  const {
    raw,
    w,
    indices,
    opp,
    jointMass,
    publicCards,
    known,
    live,
    excluded,
    intersection,
    overlap,
  } = ctx;
  const result = showdown(ctx, progress);
  const score = strengthOn(publicCards);
  let best = 0;
  const strength = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const a = firstCard[i],
      b = lastCard[i];
    if (known.has(a) || known.has(b)) continue;
    strength[i] = score(a, b);
    best = Math.max(best, strength[i]);
  }
  function report(p: number) {
    const made = new Array<number>(9).fill(0);
    let nuts = 0,
      win = 0,
      tie = 0,
      loss = 0,
      reach = 0;
    const rows = indices[p].map((i) => {
      const compatible = opp[p][i];
      const mass = w[p][i] * compatible;
      const share = mass / jointMass;
      reach += mass;
      const rawWin = result.win[p][i],
        rawTie = result.tie[p][i],
        rawLoss = result.lose[p][i];
      const total = rawWin + rawTie + rawLoss;
      const category = strength[i] >>> 20;
      const isNuts = strength[i] === best;
      if (isNuts) nuts += mass;
      made[category] += mass;
      const eq = total ? (rawWin + rawTie / 2) / total : null;
      win += w[p][i] * rawWin;
      tie += w[p][i] * rawTie;
      loss += w[p][i] * rawLoss;
      return {
        combo: allCombos[i],
        own: w[p][i],
        compatible,
        share,
        equity: eq,
        category,
        isNuts,
        blockedShare: ctx.blocked[p][i] / live[1 - p],
      };
    });
    const total = win + tie + loss;
    if (
      !(reach > 0 && total > 0) ||
      Math.abs(reach - jointMass) > 1e-9 * jointMass
    )
      throw Error("range-analysis-mass");
    return {
      raw: weightedCombos(raw[p]),
      excluded: excluded[p],
      live: live[p],
      equity: (win + tie / 2) / total,
      win: win / total,
      tie: tie / total,
      nuts: nuts / reach,
      made: made.map((x) => x / reach),
      rows,
    };
  }
  const oop = report(0),
    ip = report(1);
  if (
    Math.abs(oop.equity + ip.equity - 1) > 1e-9 ||
    Math.abs(oop.tie - ip.tie) > 1e-9
  )
    throw Error("range-analysis-mass");
  return {
    method: "enumerated-showdown" as const,
    board: [...board],
    oop,
    ip,
    jointMass,
    intersection,
    overlap,
    runoutsPerPair: result.runoutsPerPair,
  };
}
