import { setImmediate } from "node:timers/promises";
import {
  menuBudget,
  menuRounds,
  type RiverGame,
} from "../../src/modules/play/river-menu.ts";
import type { Beliefs } from "./practice-belief.ts";
import { guardSweep, prepareSweep } from "./practice-sweep.ts";

type Field = ReturnType<typeof prepareSweep>["a"];
const vec = (n: number) => new Float64Array(n);

// One decision per public prefix. reach is this seat's realization, without
// the deal. mass and sign are transferred to the other seat's hand order.
function compile(game: RiverGame, fields: Field[]) {
  const unit = fields.map((f) => vec(f.mass.length).fill(1));
  const points = game.nodes.map((node) => {
    const seat = node.actor,
      own = fields[seat],
      n = own.mass.length,
      m = fields[1 - seat].mass.length;
    const actions = node.actions.map(({ kind }) => ({
      kind,
      prob: vec(n).fill(1 / node.actions.length),
      regret: vec(n),
      sum: vec(n),
      reach: vec(n),
      mass: vec(m),
      sign: vec(m),
      q: vec(n),
    }));
    return {
      seat,
      actions,
      enter: { mass: own.mass, sign: own.sign },
      own: unit[seat],
      value: vec(n),
      total: vec(n),
      stake: 0.5 + Math.min(node.high, game.effectiveCbb) / game.pot,
    };
  });
  // The response after one of our actions carries that realization
  // through each possible counter action, including check then bet.
  for (const [j, node] of game.nodes.entries()) {
    for (const [k, next] of node.next.entries()) {
      if (next === null) continue;
      const edge = points[j].actions[k];
      points[next].enter = edge;
      for (const reply of game.nodes[next].next)
        if (reply !== null) points[reply].own = edge.reach;
    }
  }
  const seats = fields.map((field, seat) => {
    const ours = points.filter((p) => p.seat === seat);
    const transfers = ours.flatMap((p) =>
      p.actions.filter((a) => a.kind !== "fold"),
    );
    const choices = points
      .flatMap((point, j) => {
        if (point.seat !== seat) return [];
        const moves = point.actions.map((action, k) => {
          const next = game.nodes[j].next[k];
          const response = next === null ? undefined : points[next];
          const fold = action.kind === "fold";
          // A player folding to a bet loses only their own prior contribution.
          // The facing price applies to a call, not to a fold.
          const stake = fold
            ? -0.5 - game.nodes[j].paid / game.pot
            : (response?.stake ?? point.stake);
          const active =
            response?.actions.filter((a) => a.kind !== "fold") ?? [];
          const terminal = response ? active[0] : point.enter;
          // A fold awards the last *matched* stake. Overhang never earns EV.
          const folded =
            action.kind === "raise" ? active.map((a) => a.mass) : [];
          const deeper =
            next === null
              ? []
              : game.nodes[next].next.flatMap((i) =>
                  i === null ? [] : [points[i].value],
                );
          return {
            action,
            stake,
            base: fold ? terminal.mass : terminal.sign,
            folded,
            deeper,
          };
        });
        return [{ point, moves }];
      })
      .reverse();
    return { field, other: fields[1 - seat], ours, transfers, choices };
  });
  return { points, seats };
}
type Seat = ReturnType<typeof compile>["seats"][number];

function transfer({ ours, transfers, other }: Seat) {
  for (const p of ours) {
    const own = p.own;
    for (const a of p.actions) {
      if (a.kind === "fold") continue;
      const { reach, prob } = a;
      for (let i = 0; i < own.length; i++) reach[i] = own[i] * prob[i];
    }
  }
  for (let j = 0; j < transfers.length; j += 2) {
    const x = transfers[j],
      y = transfers[j + 1];
    const { A, B, S, T } = other.apply(x.reach, (y ?? x).reach);
    x.mass.set(A);
    x.sign.set(S);
    if (y) {
      y.mass.set(B);
      y.sign.set(T);
    }
  }
}

function improve({ choices, field }: Seat, weight: number, eps: number) {
  const n = field.mass.length;
  for (const { point, moves } of choices) {
    const { value, total, own, enter } = point;
    value.fill(0);
    total.fill(0);
    for (const { action, base, stake, folded, deeper } of moves) {
      const { q, prob, sum } = action;
      for (let i = 0; i < n; i++) q[i] = stake * base[i];
      if (folded.length) {
        for (let i = 0; i < n; i++) {
          let folds = enter.mass[i];
          for (let j = 0; j < folded.length; j++) folds -= folded[j][i];
          q[i] += point.stake * folds;
        }
      }
      for (const child of deeper) for (let i = 0; i < n; i++) q[i] += child[i];
      for (let i = 0; i < n; i++) {
        value[i] += prob[i] * q[i];
        sum[i] += weight * own[i] * prob[i];
      }
    }
    for (const { regret, q } of point.actions) {
      for (let i = 0; i < n; i++) {
        regret[i] = Math.max(0, regret[i] + (q[i] - value[i]));
        total[i] += regret[i];
      }
    }
    const uniform = 1 / moves.length;
    for (const { regret, prob } of point.actions) {
      for (let i = 0; i < n; i++)
        prob[i] =
          total[i] > eps * field.mass[i] ? regret[i] / total[i] : uniform;
    }
  }
}

type Side = ReturnType<typeof prepareSweep>["oop"];
// If our earlier action vanished after the first iteration, the realization
// average can retain an initial mix. At a final fold/call node only, remove
// strictly dominated actions using ALL compatible physical hands, even
// those with tiny weight. No posterior, threshold or dealt hand is used.
function forcedCalls(own: Side, other: Side) {
  const result = new Int8Array(own.n).fill(-1);
  for (let i = 0; i < own.n; i++) {
    const a = own.a[i],
      b = own.b[i];
    const blocked = (j: number) =>
      a === other.a[j] ||
      a === other.b[j] ||
      b === other.a[j] ||
      b === other.b[j];
    // Hands are in nondecreasing showdown order.
    let first = 0,
      last = other.n - 1;
    while (first <= last && blocked(first)) first++;
    while (last >= first && blocked(last)) last--;
    if (first > last) continue;
    if (own.rank[i] < other.rank[first]) result[i] = 0;
    else if (own.rank[i] >= other.rank[last]) result[i] = 1;
  }
  return result;
}

// Alternating CFR+ with quadratic average. Work and iteration count depend
// only on the public game. A deadline or abort discards the entire decision.
export async function solveRiverMenu(
  board: readonly string[],
  ranges: Beliefs,
  game: RiverGame,
  signal?: AbortSignal,
  deadline = performance.now() + menuBudget.deadlineMs,
) {
  guardSweep(signal, deadline);
  await setImmediate();
  guardSweep(signal, deadline);
  const { oop, ip, a, b } = prepareSweep(board, ranges);
  const fields = [a, b],
    sides = [oop, ip];
  const rounds = menuRounds(oop.n + ip.n, game.nodes.length);
  const { points, seats } = compile(game, fields);
  const eps = 64 * Number.EPSILON * (0.5 + game.effectiveCbb / game.pot);
  // Both seats must contribute the initial uniform strategy, including
  // lines whose own reach will vanish after just one update.
  transfer(seats[0]);
  transfer(seats[1]);
  let yielded = performance.now();
  for (let t = 1; t <= rounds; t++) {
    for (const seat of seats) {
      if (performance.now() - yielded >= 5) {
        guardSweep(signal, deadline);
        await setImmediate();
        guardSweep(signal, deadline);
        yielded = performance.now();
      }
      improve(seat, t * t, eps);
      transfer(seat);
    }
  }
  guardSweep(signal, deadline);
  const finalCalls = [forcedCalls(oop, ip), forcedCalls(ip, oop)];
  // Look up an information set only after computing both complete strategies.
  const table = (index: number) => {
    const { seat, actions } = points[index];
    const rows = new Map<string, number[]>();
    const field = fields[seat];
    for (const [i, hand] of sides[seat].hands.entries()) {
      if (!(field.mass[i] > 0)) continue;
      const forced = finalCalls[seat][i];
      if (actions.length === 2 && actions[0].kind === "fold" && forced >= 0) {
        rows.set(hand.key, [1 - forced, forced]);
        continue;
      }
      const sums = actions.map((a) => a.sum[i]);
      const total = sums.reduce((x, y) => x + y, 0);
      const row = sums.map((x) => x / total);
      if (!row.every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
        throw Error("多尺度河牌策略无效");
      rows.set(hand.key, row);
    }
    return rows;
  };
  return { rounds, table };
}
