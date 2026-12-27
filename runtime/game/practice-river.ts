import type { PublicObservation } from "../../engines/policy-core/live.ts";
import type { GameAction } from "../../src/modules/play/domain.ts";
import { rankedSide, type Beliefs } from "./practice-belief.ts";

export const riverBudget = {
  maxPairs: 4096,
  passes: 128,
  smallPasses: 1024,
  smallPairs: 64,
} as const;
type Leaf = { payoff: [number, number, number] };
type Choice = {
  seat: number;
  children: Branch[];
  menu: GameAction[];
  strategy: Float64Array;
  regret: Float64Array;
  delta: Float64Array;
  average: Float64Array;
};
type Branch = Leaf | Choice;

// All branches use the root decision as the accounting origin. Values are
// OOP's share of the existing pot, net of subsequent chips. IP minimizes it.
// There are no bet-size substitutions: one actual offered sizing and at most
// one further raise are modeled. No public solution or EV is returned to play.
function tree(
  s: PublicObservation,
  actions: GameAction[],
  sizes: number[],
  fraction: number,
  minBet: number,
) {
  const nodes: Choice[] = [];
  function choose(seat: number, children: Branch[], menu: GameAction[]) {
    const cells = sizes[seat] * children.length;
    const node: Choice = {
      seat,
      children,
      menu,
      strategy: new Float64Array(cells),
      regret: new Float64Array(cells),
      delta: new Float64Array(cells),
      average: new Float64Array(cells),
    };
    nodes.push(node);
    return node;
  }
  const a = s.actor,
    b = 1 - a;
  const call = Math.min(s.stacks[a], Math.max(0, s.bets[b] - s.bets[a]));
  const pot = s.pot - Math.max(0, s.bets[b] - s.bets[a] - call);
  const limit = Math.min(s.stacks[a] - call, s.stacks[b]);
  const paid = (seat: number) => (seat === a ? call : 0);
  function fold(winner: number, matched: number): Leaf {
    const value = winner === 0 ? pot + paid(1) + matched : -paid(0) - matched;
    return { payoff: [value, value, value] };
  }
  function showdown(matched: number): Leaf {
    const lost = -paid(0) - matched,
      won = pot + paid(1) + matched;
    return { payoff: [lost, (won + lost) / 2, won] };
  }
  const response = (actor: number): GameAction[] => [
    { actor, kind: "fold" },
    { actor, kind: "call" },
  ];
  function wager(bettor: number, extra: number, allowRaise: boolean): Choice {
    const replies: Branch[] = [fold(bettor, 0), showdown(extra)];
    const menu = response(1 - bettor);
    if (allowRaise && extra < limit) {
      const increment = Math.max(
        extra,
        minBet,
        Math.round((pot + 2 * extra) * fraction),
      );
      const total = Math.min(limit, extra + increment);
      menu.push({ actor: 1 - bettor, kind: "raise", amount: total });
      replies.push(
        choose(
          bettor,
          [fold(1 - bettor, extra), showdown(total)],
          response(bettor),
        ),
      );
    }
    return choose(1 - bettor, replies, menu);
  }
  const root = choose(
    a,
    actions.map((action) => {
      if (action.kind === "fold") {
        // The pending call has not been paid.
        const v = a === 0 ? 0 : pot;
        return { payoff: [v, v, v] } as Leaf;
      }
      if (action.kind === "call") return showdown(0);
      if (action.kind === "check") {
        if (s.history.at(-1)?.street === 3 || limit <= 0) return showdown(0);
        const size = Math.min(
          limit,
          Math.max(minBet, Math.round(pot * fraction)),
        );
        return choose(
          b,
          [showdown(0), wager(b, size, true)],
          [
            { actor: b, kind: "check" },
            { actor: b, kind: "raise", amount: size },
          ],
        );
      }
      const extra = Math.min(limit, action.amount! - s.bets[a] - call);
      if (extra <= 0) throw Error("河牌模型加注额无效");
      return wager(a, extra, call === 0);
    }),
    actions,
  );
  return { nodes, root };
}

function normalize(node: Choice, source: Float64Array) {
  const n = node.children.length;
  for (let j = 0; j < source.length; j += n) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += source[j + i];
    for (let i = 0; i < n; i++)
      node.strategy[j + i] = sum > 0 ? source[j + i] / sum : 1 / n;
  }
}

/** Simultaneous, linearly averaged regret matching+ over physical deals.
 * Strategies and pass counts depend only on the public range pair. */
export function riverPolicy(
  s: PublicObservation,
  ranges: Beliefs,
  actions: GameAction[],
  fraction: number,
  minBet: number,
  follow?: { prefix: GameAction[]; menu: GameAction[] },
) {
  if (s.street !== 3 || s.board.length !== 5)
    throw Error("仅河牌支持局部决策树");
  const sizes = ranges.map((side) => Object.keys(side).length);
  if (sizes[0] * sizes[1] > riverBudget.maxPairs) return undefined;
  const rows = ranges.map((side) => rankedSide(side, s.board));
  const { root, nodes } = tree(
    s,
    actions,
    rows.map((r) => r.length),
    fraction,
    minBet,
  );
  const same = (a: GameAction, b: GameAction) =>
    a.actor === b.actor && a.kind === b.kind && a.amount === b.amount;
  let target = root;
  if (follow) {
    for (const action of follow.prefix) {
      const index = target.menu.findIndex((a) => same(a, action));
      if (index < 0) return undefined;
      const next = target.children[index];
      if ("payoff" in next) return undefined;
      target = next;
    }
    if (
      follow.menu.length !== target.menu.length ||
      follow.menu.some((x) => !target.menu.some((a) => same(a, x)))
    )
      return undefined;
  }
  const ordered = (follow?.menu ?? actions).map((x) =>
    target.menu.findIndex((a) => same(a, x)),
  );
  const deals: {
    i: number;
    j: number;
    show: number;
    w0: number;
    w1: number;
  }[] = [];
  for (const [i, x] of rows[0].entries())
    for (const [j, y] of rows[1].entries()) {
      if (x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b) continue;
      deals.push({
        i,
        j,
        show: x.rank < y.rank ? 0 : x.rank === y.rank ? 1 : 2,
        w0: x.weight,
        w1: y.weight,
      });
    }
  if (!deals.length) throw Error("河牌没有相容底牌");
  let pass = 0;
  function walk(
    branch: Branch,
    d: (typeof deals)[number],
    r0: number,
    r1: number,
  ): number {
    if ("payoff" in branch) return branch.payoff[d.show];
    const { seat, children, strategy, delta, average } = branch,
      n = children.length;
    const offset = n * (seat === 0 ? d.i : d.j);
    const reach = seat === 0 ? r0 : r1;
    const cross = seat === 0 ? r1 * d.w1 : -r0 * d.w0;
    let value = 0;
    for (let i = 0; i < n; i++) {
      const p = strategy[offset + i];
      const next = walk(
        children[i],
        d,
        seat === 0 ? r0 * p : r0,
        seat === 1 ? r1 * p : r1,
      );
      value += p * next;
      if (pass > 8) average[offset + i] += (pass - 8) * reach * p;
      delta[offset + i] += cross * next;
    }
    for (let i = 0; i < n; i++) delta[offset + i] -= cross * value;
    return value;
  }
  const passes =
    deals.length <= riverBudget.smallPairs
      ? riverBudget.smallPasses
      : riverBudget.passes;
  for (pass = 1; pass <= passes; pass++) {
    for (const node of nodes) normalize(node, node.regret);
    for (const d of deals) walk(root, d, 1, 1);
    for (const { regret, delta } of nodes) {
      for (let j = 0; j < delta.length; j++)
        regret[j] = Math.max(0, regret[j] + delta[j]);
      delta.fill(0);
    }
  }
  normalize(target, target.average);
  const result: Record<string, number[]> = {};
  for (const [i, row] of rows[target.seat].entries()) {
    const offset = i * ordered.length;
    result[row.key] = ordered.map((j) => target.strategy[offset + j]);
  }
  return result;
}
