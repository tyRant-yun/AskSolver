// Independent of product card, range, EV and ledger helpers. Probabilities
// are fractions. Display EV is net of future chips only.
import assert from "node:assert/strict";

export type Seat = 0 | 1;
export type Game = {
  board: string[];
  hands: [string[], string[]];
  weights: [number[], number[]];
  potBb: number;
};
export type Mix = (number[] | null)[];
export function near(
  actual: number,
  expected: number,
  epsilon = 1e-9,
  label = "audit",
) {
  assert.ok(
    Number.isFinite(actual) &&
      Number.isFinite(expected) &&
      Math.abs(actual - expected) <= epsilon,
    label +
      " " +
      actual +
      " vs " +
      expected +
      " (absolute tolerance " +
      epsilon +
      ")",
  );
}
export const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
export function dot(v: number[], w: number[]) {
  assert.equal(v.length, w.length);
  return sum(v.map((x, i) => x * w[i]));
}
function cards(combo: string) {
  assert.match(combo, /^(?:[2-9TJQKA][cdhs]){2}$/);
  assert.notEqual(combo.slice(0, 2), combo.slice(2));
  return [combo.slice(0, 2), combo.slice(2)];
}
function rank5(hand: string[]) {
  const ranks = hand.map((card) => "23456789TJQKA".indexOf(card[0]) + 2);
  const flush = hand.every((card) => card[1] === hand[0][1]);
  const count = (rank: number) => ranks.filter((r) => r === rank).length;
  const unique = [...new Set(ranks)].sort(
    (a, b) => count(b) - count(a) || b - a,
  );
  const straight =
    unique.length === 5 &&
    (unique[0] - unique[4] === 4 || unique.join() === "14,5,4,3,2");
  const [first, second] = unique.map(count);
  const category =
    straight && flush
      ? 8
      : first === 4
        ? 7
        : first === 3 && second === 2
          ? 6
          : flush
            ? 5
            : straight
              ? 4
              : first === 3
                ? 3
                : first === 2 && second === 2
                  ? 2
                  : first === 2
                    ? 1
                    : 0;
  const key = straight
    ? [unique[0] === 14 && unique[1] === 5 ? 5 : unique[0]]
    : unique;
  return Array.from({ length: 5 }, (_, i) => key[i] ?? 0).reduce(
    (value, rank) => value * 15 + rank,
    category,
  );
}
export function showdownRank(board: string[], combo: string) {
  const all = board.concat(cards(combo));
  assert.equal(all.length, 7);
  assert.equal(new Set(all).size, 7);
  all.forEach((card) => assert.match(card, /^[2-9TJQKA][cdhs]$/));
  let best = -1;
  for (let a = 0; a < 7; a++)
    for (let b = a + 1; b < 7; b++) {
      best = Math.max(best, rank5(all.filter((_, i) => i !== a && i !== b)));
    }
  return best;
}

// A side cannot win its own uncalled overhang. Integral cbb.
export function facing(
  potBefore: number,
  bet: number,
  stack: number,
  raiseTo?: number,
) {
  for (const n of [potBefore, bet, stack])
    assert.ok(Number.isSafeInteger(n) && n >= 0);
  assert.ok(potBefore > 0 && bet > 0);
  const call = Math.min(stack, bet);
  const refund = bet - call;
  const afterCall = potBefore + 2 * call;
  if (raiseTo !== undefined)
    assert.ok(
      Number.isSafeInteger(raiseTo) && raiseTo > bet && raiseTo <= stack,
    );
  return {
    betFraction: bet / potBefore,
    call,
    refund,
    afterCall,
    odds: call / afterCall,
    raiseBy: raiseTo === undefined ? null : raiseTo - call,
    raiseFraction: raiseTo === undefined ? null : (raiseTo - call) / afterCall,
  };
}

export function advance(
  game: Game,
  seat: Seat,
  policy: Mix,
  action: number,
): Game {
  const weights: [number[], number[]] = [...game.weights];
  assert.equal(weights[seat].length, policy.length);
  weights[seat] = weights[seat].map((weight, i) => {
    if (!weight) return 0;
    const mix = policy[i];
    assert.ok(mix && mix[action] >= 0 && mix[action] <= 1);
    near(sum(mix), 1);
    return weight * mix[action];
  });
  return { ...game, weights };
}
export function deal(game: Game, card: string): Game {
  assert.ok(!game.board.includes(card));
  const side = (s: Seat) =>
    game.weights[s].map((weight, i) =>
      cards(game.hands[s][i]).includes(card) ? 0 : weight,
    );
  return { ...game, board: [...game.board, card], weights: [side(0), side(1)] };
}
export function joint(game: Game, seat: Seat) {
  const other = seat === 0 ? 1 : 0;
  const villains = game.hands[other].map(cards);
  return game.hands[seat].map((combo, i) => {
    const hero = cards(combo);
    const reach = game.weights[seat][i];
    const blocked = hero.some((c) => game.board.includes(c));
    if (blocked) assert.equal(reach, 0);
    const weights = game.weights[other].map((w, j) =>
      blocked ||
      villains[j].some((c) => hero.includes(c) || game.board.includes(c))
        ? 0
        : w,
    );
    const opponentMass = sum(weights);
    return {
      combo,
      blocked,
      reach,
      weights,
      opponentMass,
      jointMass: reach * opponentMass,
    };
  });
}
export function weighted(masses: number[], policy: Mix) {
  assert.equal(masses.length, policy.length);
  const total = sum(masses);
  assert.ok(total > 0, "zero support cannot define a conditional frequency");
  const width = policy.find((row) => row !== null)?.length;
  assert.ok(width);
  const aggregate = new Array<number>(width).fill(0);
  masses.forEach((mass, i) => {
    assert.ok(mass >= 0);
    if (!mass) return;
    const mix = policy[i];
    assert.ok(
      mix && mix.length === width && mix.every((p) => p >= 0 && p <= 1),
    );
    near(sum(mix), 1);
    mix.forEach((p, a) => (aggregate[a] += (mass * p) / total));
  });
  return aggregate;
}

// One hero decision and the opponent's final response. The caller supplies
// the cash flows for each legal action. Each compatible pair is counted once.
export function evaluate(
  game: Game,
  seat: Seat,
  policy: Mix,
  payoff: (score: number, opponent: number) => number[],
) {
  const other = seat === 0 ? 1 : 0;
  const ranks = (s: Seat) =>
    game.hands[s].map((combo, i) =>
      game.weights[s][i] > 0 ? showdownRank(game.board, combo) : null,
    );
  const ours = ranks(seat),
    theirs = ranks(other);
  const pairs = joint(game, seat);
  const mass = pairs.map((p) => p.jointMass);
  const total = sum(mass);
  const frequencies = weighted(mass, policy);
  const rows = pairs.map(({ weights, ...pair }, i) => {
    const strategy = policy[i];
    if (!pair.jointMass)
      return {
        ...pair,
        share: 0,
        eq: null,
        ev: null,
        strategy: null,
        actionEv: null,
      };
    const hero = ours[i];
    assert.ok(strategy && hero !== null);
    let eq = 0;
    const actionEv = strategy.map(() => 0);
    weights.forEach((w, j) => {
      if (!w) return;
      const villain = theirs[j];
      assert.ok(villain !== null);
      const score = hero === villain ? 0.5 : hero > villain ? 1 : 0;
      const fraction = w / pair.opponentMass;
      eq += score * fraction;
      const actions = payoff(score, j);
      assert.equal(actions.length, strategy.length);
      actions.forEach((v, a) => (actionEv[a] += v * fraction));
    });
    return {
      ...pair,
      share: pair.jointMass / total,
      eq,
      ev: dot(strategy, actionEv),
      strategy,
      actionEv,
    };
  });
  const ev = sum(rows.map((row) => row.share * (row.ev ?? 0)));
  const eq = sum(rows.map((row) => row.share * (row.eq ?? 0)));
  return { seat, board: game.board, frequencies, total, ev, eq, rows };
}
export type Decision = ReturnType<typeof evaluate>;
