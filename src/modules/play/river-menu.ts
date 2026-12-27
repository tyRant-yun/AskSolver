import type { GameAction, LegalAction } from "./domain";

// Public prices only. Neither a dealt pair nor a future card belongs here.
// The resource limit rejects the whole game, never part of its actions.
export const menuBudget = Object.freeze({
  maxPrefix: 12,
  maxNodes: 64,
  maxRounds: 1024,
  rowVisits: 7000000,
  deadlineMs: 1400,
});
export function menuRounds(width: number, nodes: number) {
  const passes = menuBudget.rowVisits / ((width + 32) * (nodes / 2));
  return Math.max(
    16,
    Math.min(menuBudget.maxRounds, Math.floor(passes / 8) * 8),
  );
}
export type RiverMenu = {
  extraBetBps: number;
  raiseBps: number;
  regularRaises: number;
};
type Addition = { step: number; toCbb: number; effectiveCbb: number };
export type RiverNode = {
  actor: number;
  high: number;
  paid: number;
  min: number;
  max: number;
  targetsCbb: number[];
  actions: GameAction[];
  next: (number | null)[];
};
export type RiverGame = {
  pot: number;
  effectiveCbb: number;
  nodes: RiverNode[];
  current: number;
  added: Addition[];
};

export function riverGame(
  pot: number,
  stacks: readonly number[],
  minimum: number,
  fraction: number,
  menu: RiverMenu,
  prefix: readonly GameAction[],
): RiverGame | "depth" | "menu" {
  if (prefix.length > menuBudget.maxPrefix) return "depth";
  if (
    stacks.length !== 2 ||
    ![pot, minimum, ...stacks].every((x) => Number.isSafeInteger(x) && x > 0) ||
    !(fraction >= 0.1 && fraction <= 2) ||
    ![menu.extraBetBps, menu.raiseBps].every(
      (x) => Number.isInteger(x) && x >= 1000 && x <= 20000,
    ) ||
    !Number.isInteger(menu.regularRaises) ||
    menu.regularRaises < 0 ||
    menu.regularRaises > 3
  )
    return "menu";
  const effectiveCbb = Math.min(...stacks);
  const nodes: RiverNode[] = [],
    added: Addition[] = [];
  let current = -1;
  const main = Math.round(fraction * 10000);
  function visit(
    actor: number,
    paid: number,
    high: number,
    increment: number,
    raised: number,
    step: number,
  ): number {
    const index = nodes.length;
    if (index >= menuBudget.maxNodes) return -1;
    const event = step >= 0 ? prefix[step] : undefined;
    const max = stacks[actor];
    const min = Math.min(max, high + increment);
    const offers = new Set<number>();
    if (high < effectiveCbb) {
      // A large stack may have to announce more than the other seat can
      // contest. One representative per payoff. Preserve a real declaration.
      const last = Math.max(min, effectiveCbb);
      offers.add(last);
      const price = (extra: number) =>
        offers.add(Math.min(last, Math.max(min, high + extra)));
      if (!high) {
        price(
          main / 10000 === fraction
            ? Math.round((pot * main) / 10000)
            : Math.round(pot * fraction),
        );
        price(Math.round((pot * menu.extraBetBps) / 10000));
      } else if (raised < menu.regularRaises)
        price(Math.round(((pot + 2 * high) * menu.raiseBps) / 10000));
      if (event?.actor === actor && event.kind === "raise") {
        const to = event.amount!;
        if (
          Number.isSafeInteger(to) &&
          to >= min &&
          to <= max &&
          !offers.has(to)
        ) {
          if (to >= effectiveCbb) offers.delete(last);
          offers.add(to);
          added.push({
            step,
            toCbb: to,
            effectiveCbb: Math.min(effectiveCbb, to),
          });
        }
      }
    }
    const targetsCbb = [...offers].sort((a, b) => a - b);
    const actions: GameAction[] = high
      ? [
          { actor, kind: "fold" },
          { actor, kind: "call" },
        ]
      : [{ actor, kind: "check" }];
    for (const amount of targetsCbb)
      actions.push({ actor, kind: "raise", amount });
    const next: (number | null)[] = [];
    nodes.push({ actor, paid, high, min, max, targetsCbb, actions, next });
    if (step === prefix.length) current = index;
    for (const action of actions) {
      const follow =
        event?.actor === actor &&
        event.kind === action.kind &&
        event.amount === action.amount
          ? step + 1
          : -1;
      if (action.kind === "check" && actor === 0)
        next.push(visit(1, 0, 0, minimum, 0, follow));
      else if (action.kind === "raise") {
        const to = action.amount!;
        next.push(
          visit(
            1 - actor,
            high,
            to,
            to - high,
            raised + Number(high > 0),
            follow,
          ),
        );
      } else next.push(null);
    }
    return index;
  }
  visit(0, 0, 0, minimum, 0, 0);
  if (nodes.some((n) => n.next.includes(-1))) return "depth";
  return current < 0 ? "menu" : { pot, effectiveCbb, nodes, current, added };
}

export function matchesRiverMenu(
  game: RiverGame,
  actor: number,
  bets: readonly number[],
  legal: readonly LegalAction[],
) {
  const node = game.nodes[game.current];
  const call = legal.find((a) => a.kind === "call");
  const raise = legal.find((a) => a.kind === "raise");
  const kinds = new Set(node.actions.map((a) => a.kind));
  return (
    actor === node.actor &&
    bets[actor] === node.paid &&
    bets[1 - actor] === node.high &&
    legal.length === kinds.size &&
    [...kinds].every((kind) => legal.some((a) => a.kind === kind)) &&
    (!call ||
      call.amount === undefined ||
      call.amount === Math.min(game.effectiveCbb, node.high) - node.paid) &&
    (!raise || (raise.min === node.min && raise.max === node.max))
  );
}
export function menuReceipt(game: RiverGame, fraction: number, width: number) {
  return {
    status: "menu" as const,
    fraction,
    effectiveCbb: game.effectiveCbb,
    targetsCbb: game.nodes[game.current].targetsCbb,
    added: game.added,
    nodeCount: game.nodes.length,
    rounds: menuRounds(width, game.nodes.length),
  };
}
