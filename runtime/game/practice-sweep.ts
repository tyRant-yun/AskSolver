import { setImmediate } from "node:timers/promises";
import { practicalHandRank } from "../../engines/policy-core/practical.ts";
import type { Beliefs } from "./practice-belief.ts";

// Balanced v3 is a training estimate for one effective all-in on the river.
// The same public ranges choose the same work after restart or after a check.
// Timers stop a decision, never select an earlier, timing-dependent strategy.
export const sweepBudget = Object.freeze({
  maxRounds: 1024,
  rowVisits: 240000,
  deadlineMs: 750,
});

export function sweepRounds(width: number) {
  return Math.min(
    sweepBudget.maxRounds,
    Math.floor(sweepBudget.rowVisits / (width + 16) / 16) * 16,
  );
}

const vector = (n: number, v = 0) => new Float64Array(n).fill(v);
const id = (c: string) => {
  const rank = "23456789TJQKA".indexOf(c[0]),
    suit = "cdhs".indexOf(c[1]);
  if (c.length !== 2 || rank < 0 || suit < 0) throw Error("公开牌面有误");
  return rank * 4 + suit;
};
function side(range: Record<string, number>, board: readonly string[]) {
  const seen = new Set<number>();
  const hands = Object.entries(range)
    .map(([key, weight]) => {
      const ca = key.slice(0, 2),
        cb = key.slice(2);
      const a = id(ca),
        b = id(cb);
      const code = Math.min(a, b) * 52 + Math.max(a, b);
      if (
        seen.has(code) ||
        a === b ||
        board.includes(ca) ||
        board.includes(cb) ||
        !Number.isFinite(weight) ||
        weight <= 0 ||
        weight > 1
      )
        throw Error("公开范围组合或权重无效");
      seen.add(code);
      return {
        key,
        a,
        b,
        code,
        weight,
        rank: practicalHandRank([...board, ca, cb]),
      };
    })
    .sort((x, y) => x.rank - y.rank || x.code - y.code);
  const n = hands.length;
  if (n < 1 || n > 1081) throw Error("公开范围没有可用组合");
  const a = new Uint8Array(n),
    b = new Uint8Array(n),
    rank = new Int32Array(n),
    wt = vector(n);
  const index = new Map<number, number>();
  let total = 0;
  hands.forEach((h, i) => {
    a[i] = h.a;
    b[i] = h.b;
    rank[i] = h.rank;
    wt[i] = h.weight;
    total += wt[i];
    index.set(h.code, i);
  });
  return { hands, n, a, b, rank, wt, total, index };
}
type Side = ReturnType<typeof side>;

// For two vectors of opponent reach, simultaneously calculate compatible
// mass (A, B) and wins minus losses (S, T). Monotone prefixes before and
// through each rank plus single-card exclusions give a linear pass.
function transfer(target: Side, opponent: Side) {
  const { n, a, b, rank } = target;
  const { a: oa, b: ob, n: m, wt } = opponent;
  const lo = new Uint16Array(n),
    hi = new Uint16Array(n),
    mirror = new Int16Array(n);
  for (let i = 0, l = 0, h = 0; i < n; i++) {
    while (l < m && opponent.rank[l] < rank[i]) l++;
    while (h < m && opponent.rank[h] <= rank[i]) h++;
    lo[i] = l;
    hi[i] = h;
    mirror[i] = opponent.index.get(target.hands[i].code) ?? -1;
  }
  const all = vector(52),
    alv = vector(52),
    left = vector(52),
    lv = vector(52),
    right = vector(52),
    rv = vector(52);
  const u = vector(m),
    v = vector(m);
  const A = vector(n),
    B = vector(n),
    S = vector(n),
    T = vector(n);
  const rare: { i: number; legal: number[] }[] = [];
  function direct(i: number, legal: number[]) {
    let a = 0,
      b = 0,
      s = 0,
      t = 0;
    for (const j of legal) {
      const sign = Math.sign(rank[i] - opponent.rank[j]);
      a += u[j];
      b += v[j];
      s += u[j] * sign;
      t += v[j] * sign;
    }
    A[i] = a;
    B[i] = b;
    S[i] = s;
    T[i] = t;
  }
  function apply(x: Float64Array, y: Float64Array) {
    all.fill(0);
    alv.fill(0);
    left.fill(0);
    lv.fill(0);
    right.fill(0);
    rv.fill(0);
    let su = 0,
      sv = 0;
    for (let j = 0; j < m; j++) {
      const p = oa[j],
        q = ob[j],
        ux = (u[j] = x[j] * wt[j]),
        vy = (v[j] = y[j] * wt[j]);
      su += ux;
      sv += vy;
      all[p] += ux;
      all[q] += ux;
      alv[p] += vy;
      alv[q] += vy;
    }
    let small = 0,
      smallV = 0,
      through = 0,
      throughV = 0;
    for (let i = 0, l = 0, h = 0; i < n; i++) {
      for (; l < lo[i]; l++) {
        const p = oa[l],
          q = ob[l],
          x0 = u[l],
          x1 = v[l];
        small += x0;
        smallV += x1;
        left[p] += x0;
        left[q] += x0;
        lv[p] += x1;
        lv[q] += x1;
      }
      for (; h < hi[i]; h++) {
        const p = oa[h],
          q = ob[h],
          x0 = u[h],
          x1 = v[h];
        through += x0;
        throughV += x1;
        right[p] += x0;
        right[q] += x0;
        rv[p] += x1;
        rv[q] += x1;
      }
      const p = a[i],
        q = b[i],
        same = mirror[i];
      const total = su - all[p] - all[q],
        totalV = sv - alv[p] - alv[q];
      const win = small - left[p] - left[q],
        nonLoss = through - right[p] - right[q];
      const winV = smallV - lv[p] - lv[q],
        nonLossV = throughV - rv[p] - rv[q];
      // Identical cards were subtracted twice, and always tie. Their
      // correction cancels in (wins - losses), but not in legal mass.
      A[i] = total + (same < 0 ? 0 : u[same]);
      B[i] = totalV + (same < 0 ? 0 : v[same]);
      S[i] = win + nonLoss - total;
      T[i] = winV + nonLossV - totalV;
    }
    for (const { i, legal } of rare) direct(i, legal);
    return { A, B, S, T };
  }
  const one = vector(m, 1);
  apply(one, one);
  // A blocker may remove practically all the mass. Preserve even a single
  // compatible tiny row by summing compatible terms, without subtraction.
  for (let i = 0; i < n; i++) {
    if (A[i] > opponent.total * 1e-9) continue;
    const legal: number[] = [];
    for (let j = 0; j < m; j++)
      if (a[i] !== oa[j] && a[i] !== ob[j] && b[i] !== oa[j] && b[i] !== ob[j])
        legal.push(j);
    rare.push({ i, legal });
    direct(i, legal);
  }
  return { apply, mass: A.slice(), sign: S.slice() };
}

function strategy(mass: Float64Array) {
  const n = mass.length;
  return {
    p: vector(n, 0.5),
    left: vector(n),
    right: vector(n),
    total: vector(n),
    mass,
  };
}
function improve(r: ReturnType<typeof strategy>, i: number, gain: number) {
  const p = r.p[i];
  const a = (r.left[i] = Math.max(0, r.left[i] - p * gain));
  const b = (r.right[i] = Math.max(0, r.right[i] + (1 - p) * gain));
  // Only protect the normalization at machine zero, in units of
  // compatible prior mass. No payoff, price or evaluation is rounded.
  r.p[i] = a + b > 64 * Number.EPSILON * r.mass[i] ? b / (a + b) : 0.5;
}

export function guardSweep(signal: AbortSignal | undefined, deadline: number) {
  if (signal?.aborted) throw Error("已取消河牌搜索，未执行对手动作");
  if (!Number.isFinite(deadline) || performance.now() >= deadline)
    throw Error("河牌搜索超时，本次操作未保存，请重试或在新对局关闭搜索");
}

export function prepareSweep(board: readonly string[], ranges: Beliefs) {
  if (board.length !== 5 || new Set(board.map(id)).size !== 5)
    throw Error("河牌搜索的公开牌面无效");
  const oop = side(ranges[0], board),
    ip = side(ranges[1], board);
  const a = transfer(oop, ip),
    b = transfer(ip, oop);
  if (!a.mass.some((m) => m > 0)) throw Error("公开范围没有相容组合");
  return { oop, ip, a, b };
}

// Alternating regret matching+ in units of the street pot, with t² average
// weights. OOP reaches the fourth node through its earlier check. No hand
// from a dealt pair, action sample or secret seed enters this computation.
export async function solveRiverJam(
  board: readonly string[],
  ranges: Beliefs,
  potCbb: number,
  priceCbb: number,
  signal?: AbortSignal,
  deadline = performance.now() + sweepBudget.deadlineMs,
) {
  const guard = () => guardSweep(signal, deadline);
  guard();
  if (![potCbb, priceCbb].every((v) => Number.isSafeInteger(v) && v > 0))
    throw Error("河牌搜索的公开输入无效");
  await setImmediate();
  guard();
  const { oop, ip, a, b } = prepareSweep(board, ranges);
  const rounds = sweepRounds(oop.n + ip.n);
  const all = [
    strategy(a.mass),
    strategy(b.mass),
    strategy(b.mass),
    strategy(a.mass),
  ];
  const price = priceCbb / potCbb;
  let lastYield = performance.now();
  const [x, y, z, w] = all,
    c = 0.5 + price;
  const after = vector(oop.n),
    weight = vector(oop.n);
  let total = 0;
  for (let t = 1; t <= rounds; t++) {
    if (t % 8 === 0) {
      guard();
      if (performance.now() - lastYield >= 5) {
        await setImmediate();
        guard();
        lastYield = performance.now();
      }
    }
    const k = t * t;
    total += k;
    const u = a.apply(y.p, z.p);
    for (let i = 0; i < oop.n; i++) {
      const call = c * u.S[i] + 0.5 * u.A[i];
      const open =
        0.5 * (a.mass[i] - u.B[i]) +
        c * u.T[i] -
        0.5 * (a.sign[i] - u.S[i]) +
        0.5 * u.A[i] -
        w.p[i] * call;
      improve(x, i, open);
      improve(w, i, call);
      after[i] = (1 - x.p[i]) * w.p[i];
      x.total[i] += k * x.p[i];
      w.total[i] += k * after[i];
      weight[i] += k * (1 - x.p[i]);
    }
    const v = b.apply(x.p, after);
    for (let i = 0; i < ip.n; i++) {
      improve(
        y,
        i,
        0.5 * (b.mass[i] - v.A[i] - v.B[i]) +
          c * v.T[i] -
          0.5 * (b.sign[i] - v.S[i]),
      );
      improve(z, i, 0.5 * v.A[i] + c * v.S[i]);
      y.total[i] += k * y.p[i];
      z.total[i] += k * z.p[i];
    }
  }
  guard();
  const tables = all.map((r, k) => {
    const hands = k === 0 || k === 3 ? oop.hands : ip.hands;
    const table = new Map<string, number>();
    for (const [i, h] of hands.entries()) {
      if (!(r.mass[i] > 0)) continue;
      const denominator = k === 3 ? weight[i] : total;
      const p = denominator > 0 ? r.total[i] / denominator : 0.5;
      if (!Number.isFinite(p) || p < 0 || p > 1)
        throw Error("河牌搜索返回无效策略");
      table.set(h.key, p);
    }
    return table;
  });
  guard();
  return { rounds, tables };
}
