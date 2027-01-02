/** Deliberately smaller independent benchmark, NOT a retargeting of the
 * multi-size source. One raise size per decision, no limp, a final BB shove,
 * and a forced showdown after a call. Linear-weighted alternating RM+ in
 * realization-equivalent pure plans. No policy is imported from a blueprint.
 */
import assert from "node:assert/strict";
import type { PublicNode } from "./hu-reference-source.ts";
import { replay } from "./hu-reference-replay.ts";
export type Line = { stack: number; open: number; three: number; four: number };
export const lines: Line[] = [100, 50, 20].flatMap((stack) =>
  (stack === 20
    ? [
        [2, 6, 14],
        [2.5, 7, 16],
        [3, 7, 15],
      ]
    : [
        [2, 6, 14],
        [2.5, 10, 24],
        [3, 9, 21],
      ]
  ).map(([open, three, four]) => ({ stack, open, three, four })),
);
export const steps = 4096;
const n = 169;
function player() {
  return {
    p: new Float64Array(5 * n).fill(0.2),
    regret: new Float64Array(5 * n),
    total: new Float64Array(5 * n),
  };
}
function normalize(p: Float64Array | number[]) {
  let sum = 0;
  for (const value of p) sum += value;
  assert(sum > 0);
  return Array.from(p, (x) => x / sum);
}
export function solve(
  line: Line,
  counts: number[],
  eq: number[],
  iterations = steps,
) {
  const { stack, open, three, four } = line;
  assert(
    [stack, open, three, four].every(
      (x) => Number.isFinite(x) && Number.isSafeInteger(x * 100),
    ),
  );
  assert(
    open >= 2 &&
      three >= 2 * open - 1 &&
      four >= 2 * three - open &&
      stack > four,
  );
  assert(Number.isSafeInteger(iterations) && iterations >= 1);
  assert(counts.length === n * n && eq.length === n * n);
  const players = [player(), player()];
  const arrays = [0, 1].map((side) => {
    const mass = new Float64Array(n * n),
      value = new Float64Array(n * n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const a = i * n + j,
          b = side ? j * n + i : a;
        mass[a] = counts[b];
        value[a] = counts[b] * (2 * eq[b] - 1);
      }
    return { mass, value };
  });
  // BTN plans: fold, open/fold, open/call, 4-bet/fold, 4-bet/call.
  // BB plans: fold, call, 3-bet/fold, 3-bet/call, 3-bet/shove.
  const gains = new Float64Array(5);
  function update(side: number, weight: number) {
    const { p, regret, total } = players[side],
      other = players[1 - side].p;
    const { mass, value } = arrays[side];
    for (let i = 0; i < n; i++) {
      let m0 = 0,
        m1 = 0,
        m2 = 0,
        m3 = 0,
        m4 = 0,
        d1 = 0,
        d2 = 0,
        d3 = 0,
        d4 = 0;
      for (let j = 0; j < n; j++) {
        const k = i * n + j,
          q = 5 * j,
          m = mass[k],
          d = value[k];
        m0 += m * other[q];
        m1 += m * other[q + 1];
        d1 += d * other[q + 1];
        m2 += m * other[q + 2];
        d2 += d * other[q + 2];
        m3 += m * other[q + 3];
        d3 += d * other[q + 3];
        m4 += m * other[q + 4];
        d4 += d * other[q + 4];
      }
      if (!side) {
        const end = m0 + open * d1;
        gains[0] = -0.5 * (m0 + m1 + m2 + m3 + m4);
        gains[1] = end - open * (m2 + m3 + m4);
        gains[2] = end + three * (d2 + d3 + d4);
        gains[3] = end + three * m2 + four * d3 - four * m4;
        gains[4] = end + three * m2 + four * d3 + stack * d4;
      } else {
        const raised = 0.5 * m0 + open * m1 - three * d2;
        gains[0] = 0.5 * m0 - (m1 + m2 + m3 + m4);
        gains[1] = 0.5 * m0 - open * (d1 + d2 + d3 + d4);
        gains[2] = raised - three * (m3 + m4);
        gains[3] = raised - four * (d3 + d4);
        gains[4] = raised + four * m3 - stack * d4;
      }
      let current = 0,
        positive = 0;
      for (let a = 0; a < 5; a++) {
        current += p[i * 5 + a] * gains[a];
        total[i * 5 + a] += weight * p[i * 5 + a];
      }
      for (let a = 0; a < 5; a++) {
        const z = i * 5 + a;
        regret[z] = Math.max(0, regret[z] + gains[a] - current);
        positive += regret[z];
      }
      for (let a = 0; a < 5; a++)
        p[i * 5 + a] = positive ? regret[i * 5 + a] / positive : 0.2;
    }
  }
  for (let t = 1; t <= iterations; t++) {
    update(0, t);
    update(1, t);
  }
  const [btn, bb] = players.map(({ total }) =>
    Array.from({ length: n }, (_, i) =>
      normalize(total.subarray(i * 5, i * 5 + 5)),
    ),
  );
  const b = "b" + 100 * open,
    r = b + "r" + 100 * three,
    f = r + "r" + 100 * four;
  function node(
    history: string,
    actor: 0 | 1,
    paid: [number, number],
    actions: PublicNode["actions"],
    policy: number[][],
    continuation?: PublicNode,
  ): PublicNode {
    return {
      history,
      actor,
      paid,
      actions,
      policy,
      children: actions.map((_, i) =>
        i === actions.length - 1 ? continuation : undefined,
      ),
    };
  }
  const jam = node(
    f + "A",
    0,
    [four, stack],
    ["fold", "call"],
    btn.map((x) => normalize(x.slice(3))),
  );
  const last = node(
    f,
    1,
    [four, three],
    ["fold", "call", "jam"],
    bb.map((x) => normalize(x.slice(2))),
    jam,
  );
  const defend = node(
    r,
    0,
    [open, three],
    ["fold", "call", four],
    btn.map((x) => normalize([x[1], x[2], x[3] + x[4]])),
    last,
  );
  const response = node(
    b,
    1,
    [open, 1],
    ["fold", "call", three],
    bb.map((y) => normalize([y[0], y[1], y[2] + y[3] + y[4]])),
    defend,
  );
  const tree = node(
    "",
    0,
    [0.5, 1],
    ["fold", open],
    btn.map((x) => normalize([x[0], x[1] + x[2] + x[3] + x[4]])),
    response,
  );
  return replay(tree, counts, eq);
}
