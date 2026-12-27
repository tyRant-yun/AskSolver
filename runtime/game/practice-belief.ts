import { practicalHandRank } from "../../engines/policy-core/practical.ts";
import {
  publicPolicyFacts,
  type PublicObservation,
} from "../../engines/policy-core/live.ts";
import { actionPrice } from "../../src/modules/play/practice-evidence.ts";
import type { PracticeRoot } from "../../src/modules/play/practice.ts";

type Weights = Record<string, number>;
export type Beliefs = [Weights, Weights];
export type PublicSpot = Pick<
  PracticeRoot,
  "potCbb" | "stacksCbb" | "board" | "ranges" | "minBetCbb" | "betPotFractions"
>;

export function rankedSide(weights: Weights, board: readonly string[]) {
  return Object.entries(weights)
    .flatMap(([key, weight]) => {
      const a = key.slice(0, 2),
        b = key.slice(2);
      if (weight <= 0 || board.includes(a) || board.includes(b)) return [];
      return [{ key, a, b, weight, rank: practicalHandRank([a, b, ...board]) }];
    })
    .sort((a, b) => a.rank - b.rank);
}
type CardPair = ReturnType<typeof rankedSide>[number];
class Mass {
  total = 0;
  byCard = new Map<string, number>();
  add({ a, b, weight }: CardPair) {
    this.total += weight;
    this.byCard.set(a, (this.byCard.get(a) ?? 0) + weight);
    this.byCard.set(b, (this.byCard.get(b) ?? 0) + weight);
  }
  // If the same pair belongs to both sides, its weight was subtracted twice.
  available({ a, b }: CardPair, mirror: number) {
    return Math.max(
      0,
      this.total -
        (this.byCard.get(a) ?? 0) -
        (this.byCard.get(b) ?? 0) +
        mirror,
    );
  }
}

// Weighted showdown percentile *on this board*. A linear sweep after sorting
// accounts for ties and both blockers. This is not an equity over future cards.
export function madePercentiles(
  actor: Weights,
  other: Weights,
  board: readonly string[],
) {
  const ours = rankedSide(actor, board),
    theirs = rankedSide(other, board);
  const total = new Mass(),
    below = new Mass();
  for (const c of theirs) total.add(c);
  const result = new Map<string, number>();
  let i = 0;
  for (let j = 0; j < ours.length; ) {
    const rank = ours[j].rank;
    while (i < theirs.length && theirs[i].rank < rank) below.add(theirs[i++]);
    const equal = new Mass();
    let k = i;
    while (k < theirs.length && theirs[k].rank === rank) equal.add(theirs[k++]);
    while (j < ours.length && ours[j].rank === rank) {
      const row = ours[j++],
        mirror = other[row.key] ?? 0;
      const mass = total.available(row, mirror);
      if (mass > total.total * 1e-12) {
        result.set(
          row.key,
          Math.max(
            0,
            Math.min(
              1,
              (below.available(row, 0) + 0.5 * equal.available(row, mirror)) /
                mass,
            ),
          ),
        );
      } else {
        // Rare survivors must not be lost to cancellation after blockers.
        let n = 0,
          d = 0;
        for (const b of theirs) {
          if (row.a === b.a || row.b === b.a || row.a === b.b || row.b === b.b)
            continue;
          d += b.weight;
          if (b.rank <= rank) n += b.weight * (b.rank === rank ? 0.5 : 1);
        }
        if (d > 0) result.set(row.key, n / d);
      }
    }
    // Leave ties for the next, strictly stronger group to count as wins.
  }
  return result;
}

function drawPotential(key: string, board: readonly string[]) {
  if (board.length === 5) return 0;
  const cards = [key.slice(0, 2), key.slice(2), ...board];
  const ranks = new Set(cards.map((c) => c[0]));
  const runs = "A23456789TJQKA";
  for (let n = 0; n <= 9; n++)
    if ([...runs.slice(n, n + 5)].filter((r) => ranks.has(r)).length === 4)
      return 1;
  return +cards
    .slice(0, 2)
    .some((c) => cards.filter((x) => x[1] === c[1]).length === 4);
}
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** An explicit, noisy action model for training. No lookup of a strategy,
 * actual other hand, known seed, showdown result or unrevealed board. */
export function publicBeliefs(
  spot: PublicSpot,
  raw: PublicObservation,
): Beliefs {
  return conditionRanges(spot, publicPolicyFacts(raw));
}
// Finished histories can include a folded blind. Use the verified public
// street ledger directly, without manufacturing starting stacks for dead chips.
export function conditionRanges(
  spot: PublicSpot,
  s: Pick<
    PublicObservation,
    "board" | "history" | "pot" | "street" | "stacks" | "bets"
  >,
): Beliefs {
  if (spot.board.some((c, i) => s.board[i] !== c))
    throw Error("行动与起始牌面不匹配");
  const ranges: Beliefs = [{ ...spot.ranges[0] }, { ...spot.ranges[1] }];
  const stacks = [...spot.stacksCbb],
    bets = [0, 0];
  let pot = spot.potCbb,
    street = spot.board.length - 2;
  for (const event of s.history) {
    if (event.street !== street) {
      if (event.street !== street + 1 || bets[0] !== bets[1])
        throw Error("公开行动未闭合");
      street = event.street;
      bets.fill(0);
    }
    const board = s.board.slice(0, street + 2);
    const { actor, addedCbb, callCbb, contestablePotCbb, toCbb } = actionPrice(
      { bets, stacks, pot, street },
      event,
    );
    if (event.kind === "fold") throw Error("弃牌后不能继续推演");
    const values = madePercentiles(ranges[actor], ranges[1 - actor], board);
    const afterCall = contestablePotCbb + callCbb;
    const odds = callCbb / afterCall;
    const size =
      event.kind === "raise"
        ? Math.min(stacks[1 - actor], addedCbb - callCbb) / afterCall
        : 0;
    const next: Weights = {};
    let max = 0;
    for (const [key, rank] of values) {
      const draw = drawPotential(key, board);
      const value = sigmoid((rank - 0.69 - Math.min(0.15, 0.08 * size)) / 0.09);
      const aggression = 0.06 + 0.78 * value + 0.13 * draw * (1 - value);
      const continuation = sigmoid((rank + draw * 0.12 - odds) / 0.085);
      const likely =
        event.kind === "check"
          ? 1 - aggression
          : event.kind === "call"
            ? continuation * (1 - 0.72 * aggression)
            : aggression * (callCbb ? 0.2 + 0.8 * continuation : 1);
      const weight = ranges[actor][key] * (0.03 + 0.94 * likely);
      next[key] = Math.max(Number.MIN_VALUE, weight);
      max = Math.max(max, next[key]);
    }
    if (!(max > 0)) throw Error("公开前缀下没有相容的对手范围");
    for (const key in next) next[key] /= max;
    ranges[actor] = next;
    pot += addedCbb;
    stacks[actor] -= addedCbb;
    bets[actor] = toCbb;
  }
  if (s.street !== street) {
    if (street + 1 !== s.street || bets[0] !== bets[1])
      throw Error("公开行动与街道不符");
    bets.fill(0);
  }
  if (
    pot !== s.pot ||
    stacks.some((v, i) => v !== s.stacks[i] || bets[i] !== s.bets[i])
  )
    throw Error("公开行动与筹码不符");
  for (const side of ranges)
    for (const k in side)
      if (
        !(side[k] > 0) ||
        s.board.includes(k.slice(0, 2)) ||
        s.board.includes(k.slice(2))
      )
        delete side[k];
  return ranges;
}
