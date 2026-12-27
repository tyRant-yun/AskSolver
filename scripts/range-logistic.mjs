// Offline conditional logistic regression. Fit one free intercept per
// decision, so absolute action frequencies cannot leak into composition.
import assert from "node:assert/strict";
const total = (a) => a.reduce((s, x) => s + x, 0);
const weighted = (p, x) => total(p.map((n, i) => n * x[i]));
const add = (a, b) => a.map((v, i) => v + b[i]);
const abs = (v) => v.map(Math.abs);
const number = (n) => Math.round(n * 1e5) / 1e5;
const solve = (A, b) => {
  const a = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < a.length; i++) {
    const row = a[i],
      scale = row[i];
    assert(Math.abs(scale) > 1e-14);
    for (let j = i; j <= a.length; j++) row[j] /= scale;
    for (let k = 0; k < a.length; k++)
      if (k !== i) {
        const old = a[k],
          m = old[i];
        for (let j = i; j <= a.length; j++) old[j] -= m * row[j];
      }
  }
  return a.map((r) => r.at(-1));
};
export const sig = (t) => 1 / (1 + Math.exp(-t));
export function fitGroups(groups, ridge = 0.001) {
  assert(groups.length > 0 && ridge > 0);
  const k = groups[0].X[0].length;
  let b = new Array(k).fill(0);
  for (let step = 0; step < 30; step++) {
    const H = b.map((v, i) => b.map((u, j) => (i === j ? ridge : 0)));
    const g = b.map((v) => -ridge * v);
    for (const { w, p, t, X } of groups) {
      const scores = X.map((x) => weighted(b, x));
      // Solve a free intercept for each decision to compare composition at given mass.
      let lo = -120,
        hi = 120;
      for (let round = 0; round < 40; round++) {
        const mid = (lo + hi) / 2;
        let a = 0;
        for (let i = 0; i < w.length; i++) a += w[i] * sig(scores[i] + mid);
        if (a < t) lo = mid;
        else hi = mid;
      }
      const local = b.map(() => 0);
      let scale = 0;
      for (let i = 0; i < w.length; i++)
        if (w[i]) {
          const pred = sig(scores[i] + hi),
            s = w[i] * pred * (1 - pred),
            error = w[i] * (p[i] - pred),
            x = X[i];
          scale += s;
          for (let j = 0; j < k; j++) {
            if (!x[j]) continue;
            g[j] += x[j] * error;
            local[j] += s * x[j];
            for (let k2 = 0; k2 < k; k2++) H[j][k2] += s * x[j] * x[k2];
          }
        }
      if (scale > 0)
        for (let j = 0; j < k; j++)
          for (let k2 = 0; k2 < k; k2++)
            H[j][k2] -= (local[j] * local[k2]) / scale;
    }
    const delta = solve(H, g);
    const max = Math.max(...abs(delta));
    b = add(
      b,
      delta.map((x) => x * Math.min(1, 3 / max)),
    );
    if (max < 1e-7) break;
  }
  return b.map(number);
}
