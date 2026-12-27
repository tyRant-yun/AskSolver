import { setImmediate } from "node:timers/promises";
import {
  raiseBudget,
  raiseRounds,
} from "../../src/modules/play/river-targets.ts";
import type { Beliefs } from "./practice-belief.ts";
import { prepareSweep, sweepBudget, guardSweep } from "./practice-sweep.ts";

type Field = ReturnType<typeof prepareSweep>["a"];
const vec = (n: number) => new Float64Array(n);

// For each seat, level 0 is opening (or after a check). Level j>0 faces
// prices[j-1]. Each level has one public history per seat, including the
// check prefix when relevant. One's own previous choice is two levels back.
function choice(n: number, three: boolean) {
  const p = three ? 1 / 3 : 1 / 2;
  return {
    three,
    pass: vec(n).fill(p),
    active: vec(n).fill(p),
    raise: vec(n).fill(three ? p : 0),
    regret0: vec(n),
    regret1: vec(n),
    regret2: vec(n),
    average0: vec(n),
    average1: vec(n),
    average2: vec(n),
    own: vec(n),
    callPath: vec(n),
    raisePath: vec(n),
    mass: vec(n),
    showdown: vec(n),
    pressure: vec(n),
    value: vec(n),
  };
}
type Choice = ReturnType<typeof choice>;

function realize(nodes: Choice[], seat: number) {
  for (let j = 0; j < nodes.length; j++) {
    const point = nodes[j];
    for (let i = 0; i < point.own.length; i++) {
      const reach = (point.own[i] =
        j > 1
          ? nodes[j - 2].raisePath[i]
          : j === 1 && seat === 0
            ? nodes[0].pass[i]
            : 1);
      point.raisePath[i] = reach * (j === 0 ? point.active[i] : point.raise[i]);
      point.callPath[i] = reach * point.active[i];
    }
  }
}

function improve(
  own: Choice[],
  other: Choice[],
  seat: number,
  field: Field,
  stakes: number[],
  weight: number,
) {
  const { mass, sign } = field;
  const open = field.apply(other[0].raisePath, other[0].raisePath);
  const n = mass.length;
  for (let i = 0; i < n; i++) {
    // IP can only open after an OOP check. OOP checking reaches the same
    // showdown plus the separate choice at level 1 if IP opens instead.
    own[0].mass[i] = mass[i] - (seat === 1 ? open.A[i] : 0);
    own[0].showdown[i] = 0.5 * (sign[i] - open.S[i]);
    own[1].mass[i] = open.A[i];
    own[1].showdown[i] = stakes[1] * open.S[i];
  }
  for (let j = 0; j < own.length - 1; j++) {
    const point = own[j],
      reply = other[j + 1],
      next = own[j + 2];
    // Terminal fold and call payoffs for betting here. Re-raises reach
    // the next decision by this player. No opponent hole card is selected.
    const { A, B, S, T } = field.apply(reply.callPath, reply.raisePath);
    for (let i = 0; i < n; i++) {
      point.pressure[i] =
        stakes[j] * (point.mass[i] - A[i] - B[i]) + stakes[j + 1] * S[i];
      if (next) {
        next.mass[i] = B[i];
        next.showdown[i] = stakes[j + 2] * T[i];
      }
    }
  }
  const eps = 64 * Number.EPSILON * stakes[stakes.length - 1];
  for (let j = own.length - 1; j >= 0; j--) {
    const point = own[j],
      next = own[j + 2];
    for (let i = 0; i < n; i++) {
      const aggressive = point.pressure[i] + (next ? next.value[i] : 0);
      const passive =
        j === 0
          ? point.showdown[i] + (seat === 0 ? own[1].value[i] : 0)
          : -stakes[j - 1] * point.mass[i];
      const active = j === 0 ? aggressive : point.showdown[i];
      const value = (point.value[i] =
        point.pass[i] * passive +
        point.active[i] * active +
        point.raise[i] * aggressive);
      // Average the realized strategy before updating this seat. Include its
      // own previous check/bet, never a label or the opponent's realization.
      const w = weight * point.own[i];
      point.average0[i] += w * point.pass[i];
      point.average1[i] += w * point.active[i];
      const a = (point.regret0[i] = Math.max(
        0,
        point.regret0[i] + (passive - value),
      ));
      const b = (point.regret1[i] = Math.max(
        0,
        point.regret1[i] + (active - value),
      ));
      let c = 0;
      if (point.three) {
        point.average2[i] += w * point.raise[i];
        c = point.regret2[i] = Math.max(
          0,
          point.regret2[i] + (aggressive - value),
        );
      }
      const total = a + b + c;
      if (total > eps * mass[i]) {
        point.pass[i] = a / total;
        point.active[i] = b / total;
        point.raise[i] = c / total;
      } else {
        const p = point.three ? 1 / 3 : 1 / 2;
        point.pass[i] = point.active[i] = p;
        point.raise[i] = point.three ? p : 0;
      }
    }
  }
  realize(own, seat);
}

// Returns all public information sets before the caller looks up the acting
// hand. The kernel has no game id, private deal, future board or player seed.
export async function solveRiverRaises(
  board: readonly string[],
  ranges: Beliefs,
  potCbb: number,
  targetsCbb: readonly number[],
  signal?: AbortSignal,
  deadline = performance.now() + sweepBudget.deadlineMs,
) {
  guardSweep(signal, deadline);
  if (
    targetsCbb.length < 2 ||
    targetsCbb.length > raiseBudget.maxPrices ||
    ![potCbb, ...targetsCbb].every((v) => Number.isSafeInteger(v) && v > 0) ||
    targetsCbb.some((v, i) => i > 0 && v <= targetsCbb[i - 1])
  )
    throw Error("河牌加注目标无效");
  await setImmediate();
  guardSweep(signal, deadline);
  const { oop, ip, a, b } = prepareSweep(board, ranges);
  const stakes = [0.5, ...targetsCbb.map((v) => 0.5 + v / potCbb)];
  const rounds = raiseRounds(oop.n + ip.n, targetsCbb.length);
  const all = [oop, ip].map((side, seat) => {
    const nodes = stakes.map((_, i) =>
      choice(side.n, i > 0 && i < targetsCbb.length),
    );
    realize(nodes, seat);
    return nodes;
  });
  let yielded = performance.now();
  for (let t = 1; t <= rounds; t++) {
    if (t % 4 === 0) {
      guardSweep(signal, deadline);
      if (performance.now() - yielded >= 5) {
        await setImmediate();
        guardSweep(signal, deadline);
        yielded = performance.now();
      }
    }
    improve(all[0], all[1], 0, a, stakes, t * t);
    improve(all[1], all[0], 1, b, stakes, t * t);
  }
  guardSweep(signal, deadline);
  const tables = all.map((nodes, seat) => {
    const side = seat === 0 ? oop : ip,
      field = seat === 0 ? a : b;
    return nodes.map((point) => {
      const rows = new Map<string, number[]>();
      for (const [i, hand] of side.hands.entries()) {
        if (!(field.mass[i] > 0)) continue;
        const weights = [point.average0[i], point.average1[i]];
        if (point.three) weights.push(point.average2[i]);
        const total = weights.reduce((p, q) => p + q, 0);
        const row = weights.map((v) => v / total);
        if (!row.every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
          throw Error("河牌加注策略无效");
        rows.set(hand.key, row);
      }
      return rows;
    });
  });
  guardSweep(signal, deadline);
  return { rounds, tables };
}
