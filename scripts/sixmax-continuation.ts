/**
 * Refine only the continuation after the six-seat model's UTG/HJ/CO folds,
 * BTN open and SB fold. The upstream six-seat policies remain fixed.
 * Heads-up decisions in this conditional game are solved jointly, not by
 * substituting an independently dealt two-player opening chart.
 * @license AGPL-3.0-or-later
 */
import { strengthOn } from "../src/modules/analysis/studio-strength.ts";
import type { SamplingRun } from "../src/modules/analysis/sixmax-study-model.ts";
const H = 169;

// There are very few natural observations of e.g. AA against KK, yet a
// showdown in that cell can move a 200.5 bb pot. Spend more trials in those
// strata without changing their probability. No actions or equities are
// assigned by these sampling weights.
function priority(h: number) {
  const a = Math.floor(h / 13),
    b = h % 13;
  if ((a === b && a <= 4) || (Math.min(a, b) === 0 && Math.max(a, b) === 1))
    return 2;
  return a === b || Math.min(a, b) === 0 || Math.max(a, b) <= 4 ? 1 : 0;
}

export function stratifiedMatchups(
  draw: () => Uint8Array,
  classify: (a: number, b: number) => number,
  folds: number[][],
  run: SamplingRun,
  random: () => number,
) {
  const hands = Array.from({ length: H }, () => [] as [number, number][]);
  for (let c = 0; c < 52; c++)
    for (let d = 0; d < c; d++) hands[classify(c, d)].push([c, d]);
  const strata: [number, number, number][] = [];
  let total = 0;
  for (let a = 0; a < H; a++)
    for (let b = 0; b <= a; b++) {
      const high = priority(a),
        low = priority(b);
      total += !high || !low ? 1 : high === 2 || low === 2 ? 128 : 16;
      strata.push([a, b, total]);
    }
  const mass = new Float64Array(H * H),
    wins = new Float64Array(H * H);
  const blocked = new Uint8Array(52),
    live = new Uint8Array(48),
    board = new Array<number>(5);
  let done = 0;
  for (const [a, b, cumulative] of strata) {
    const stop = Math.floor((cumulative * run.refinementDeals) / total);
    const trials = stop - done;
    if (!trials) throw Error("insufficient stratification budget");
    const options: number[][] = [];
    for (const [c, d] of hands[a])
      for (const [e, f] of hands[b])
        if (c !== e && c !== f && d !== e && d !== f)
          options.push([c, d, e, f]);
    const bound = Math.floor(4294967296 / options.length) * options.length;
    let weight = 0,
      points = 0;
    for (; done < stop; done++) {
      let r = random();
      while (r >= bound) r = random();
      const pair = options[r % options.length];
      // Deleting the four fixed cards from a uniform permutation leaves a
      // uniform ordering of the other 48. Deal UTG, HJ, CO and SB before boards.
      for (let j = 0; j < 4; j++) blocked[pair[j]] = 1;
      const cards = draw();
      for (let j = 0, k = 0; j < 52; j++)
        if (!blocked[cards[j]]) live[k++] = cards[j];
      for (let j = 0; j < 4; j++) blocked[pair[j]] = 0;
      const w =
        folds[0][classify(live[0], live[1])] *
        folds[1][classify(live[2], live[3])] *
        folds[2][classify(live[4], live[5])] *
        folds[3][classify(live[6], live[7])];
      if (!w) continue;
      let eq = 0;
      for (let t = 0; t < run.boardsPerDeal; t++) {
        for (let j = 0; j < 5; j++) board[j] = live[8 + t * 5 + j];
        const score = strengthOn(board),
          ip = score(pair[0], pair[1]),
          bb = score(pair[2], pair[3]);
        eq += ip > bb ? 1 : ip === bb ? 0.5 : 0;
      }
      weight += w;
      points += w * (eq / run.boardsPerDeal);
    }
    // Each ordered legal physical matchup has equal prior probability.
    // The diagonal is its own transpose and splits exactly by symmetry.
    const scale = options.length / trials;
    mass[a * H + b] = mass[b * H + a] = weight * scale;
    wins[a * H + b] = (a === b ? 0.5 * weight : points) * scale;
    wins[b * H + a] = (a === b ? 0.5 * weight : weight - points) * scale;
  }
  return { mass, wins };
}

// Average eight complementary runouts per physical deal. The four folded
// players' cards remain unavailable. Symmetrising the two live hands is
// valid before the BTN opening policy is multiplied in.
function matchups(
  draw: () => Uint8Array,
  classify: (a: number, b: number) => number,
  folds: number[][],
  run: SamplingRun,
) {
  const mass = new Float64Array(H * H),
    wins = new Float64Array(H * H);
  const board = new Array<number>(5);
  for (let d = 0; d < run.refinementDeals; d++) {
    const c = draw();
    const w =
      folds[0][classify(c[0], c[1])] *
      folds[1][classify(c[2], c[3])] *
      folds[2][classify(c[4], c[5])] *
      folds[3][classify(c[8], c[9])];
    if (!w) continue;
    const a = classify(c[6], c[7]),
      b = classify(c[10], c[11]);
    let eq = 0;
    for (let t = 0; t < run.boardsPerDeal; t++) {
      for (let j = 0; j < 5; j++) board[j] = c[12 + 5 * t + j];
      const score = strengthOn(board);
      const ip = score(c[6], c[7]),
        bb = score(c[10], c[11]);
      eq += ip > bb ? 1 : ip === bb ? 0.5 : 0;
    }
    eq /= run.boardsPerDeal;
    mass[a * H + b] += w;
    wins[a * H + b] += w * eq;
    mass[b * H + a] += w;
    wins[b * H + a] += w * (1 - eq);
  }
  return { mass, wins };
}

function player(width: number) {
  const policy = new Float64Array(H * width).fill(1 / width),
    regret = new Float64Array(H * width),
    average = new Float64Array(H * width),
    payoff = new Float64Array(H * width);
  function update(iteration: number, finish: boolean) {
    for (let i = 0; i < policy.length; i += width) {
      let mean = 0,
        total = 0;
      for (let j = i; j < i + width; j++) {
        mean += policy[j] * payoff[j];
        average[j] += iteration * policy[j];
      }
      for (let j = i; j < i + width; j++) {
        regret[j] = Math.max(0, regret[j] + payoff[j] - mean);
        total += finish ? average[j] : regret[j];
      }
      for (let j = i; j < i + width; j++)
        policy[j] = total
          ? (finish ? average[j] : regret[j]) / total
          : 1 / width;
    }
  }
  function best() {
    let value = 0;
    for (let i = 0; i < payoff.length; i += width) {
      let maximum = -Infinity;
      for (let j = i; j < i + width; j++)
        maximum = Math.max(maximum, payoff[j]);
      value += maximum;
    }
    return value;
  }
  return { policy, payoff, update, best };
}

// Reduced pure plans for each private class:
// BTN: fold, call, 4-bet/fold, 4-bet/call.
// BB: fold, call, 3-bet/fold, 3-bet/call, 3-bet/jam.
// In this constant-sum continuation BB can minimize BTN profit. The dead
// half blind remains in every terminal, including split pots.
export function refineContinuation(
  draw: () => Uint8Array,
  classify: (a: number, b: number) => number,
  folds: number[][],
  open: number[],
  run: SamplingRun,
  random?: () => number,
) {
  const { mass, wins } = random
    ? stratifiedMatchups(draw, classify, folds, run, random)
    : matchups(draw, classify, folds, run);
  const ip = player(4),
    bb = player(5);
  const x = ip.policy,
    y = bb.policy,
    u = ip.payoff,
    v = bb.payoff;
  let normalizer = 0,
    missing = 0;
  for (let k = 0; k < mass.length; k++) {
    if (!mass[k]) missing++;
    else wins[k] /= mass[k];
    mass[k] *= open[Math.floor(k / H)];
    normalizer += mass[k];
  }
  if (!normalizer || (run.refinementDeals >= 16777216 && missing))
    throw Error("unobserved conditional matchup");
  function values() {
    u.fill(0);
    v.fill(0);
    for (let h = 0; h < H; h++) {
      const a = 4 * h;
      for (let b = 0; b < H; b++) {
        const k = h * H + b,
          w = mass[k],
          r = 5 * b;
        if (!w) continue;
        const eq = wins[k],
          call = 5.5 * eq - 2.5,
          three = 20.5 * eq - 10,
          four = 48.5 * eq - 24,
          jam = 200.5 * eq - 100;
        const done = y[r] * 1.5 + y[r + 1] * call,
          raised = y[r + 2] + y[r + 3] + y[r + 4];
        const twoRaises = done + y[r + 2] * 10.5 + y[r + 3] * four;
        u[a] += w * (done - 2.5 * raised);
        u[a + 1] += w * (done + three * raised);
        u[a + 2] += w * (twoRaises - 24 * y[r + 4]);
        u[a + 3] += w * (twoRaises + jam * y[r + 4]);
        const noFour = -2.5 * x[a] + three * x[a + 1],
          reraised = x[a + 2] + x[a + 3];
        v[r] -= w * 1.5;
        v[r + 1] -= w * call;
        v[r + 2] -= w * (noFour + 10.5 * reraised);
        v[r + 3] -= w * (noFour + four * reraised);
        v[r + 4] -= w * (noFour - 24 * x[a + 2] + jam * x[a + 3]);
      }
    }
  }
  for (let t = 1; t <= run.refinementSteps; t++) {
    values();
    ip.update(t, t === run.refinementSteps);
    bb.update(t, t === run.refinementSteps);
  }
  values();
  const gapBb = (ip.best() + bb.best()) / normalizer;
  if (!Number.isFinite(gapBb) || gapBb < -1e-10)
    throw Error("conditional game invariant");
  const policies = [
    new Float64Array(3 * H),
    new Float64Array(3 * H),
    new Float64Array(3 * H),
    new Float64Array(2 * H),
  ];
  for (let h = 0; h < H; h++) {
    const a = 4 * h,
      b = 5 * h;
    const three = y[b + 2] + y[b + 3] + y[b + 4],
      four = x[a + 2] + x[a + 3];
    policies[0].set([y[b], y[b + 1], three], 3 * h);
    policies[1].set([x[a], x[a + 1], four], 3 * h);
    policies[2].set(
      [y[b + 2] / three, y[b + 3] / three, y[b + 4] / three],
      3 * h,
    );
    policies[3].set([x[a + 2] / four, x[a + 3] / four], 2 * h);
  }
  return { policies, gapBb, missing };
}
