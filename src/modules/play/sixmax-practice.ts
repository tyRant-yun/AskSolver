import type { HandView, LegalAction } from "./domain.ts";
import { headsUpTableContext } from "./heads-up-context.ts";
import { positions } from "./seating.ts";
import type { HeroReferenceRange } from "./review.ts";

export const sixmaxBot = "sixmax-reference/0.2";
export const basicBot = "baseline-heuristic/1";
/** At a new rotating table the button starts at the user's seat. Random
 * positions are unknown until the service actually deals the hand. */
export function previewSeats(mode: string) {
  const order = positions(6);
  if (mode === "random") return order.map(() => "—");
  const first = mode === "rotate" ? 5 : Number(mode);
  return order.map((_, seat) => order[(seat + first + 1) % 6]);
}
export const sixmaxUrl = (id?: string, decision?: number) => {
  const q = new URLSearchParams({ table: "6" });
  if (id) q.set("hand", id);
  if (decision !== undefined) q.set("decision", String(decision));
  return "/play?" + q;
};

export const chips = (n: number) => (n / 100).toFixed(n % 100 ? 2 : 0);
export const bb = (n: number) => chips(n) + " bb";
export const signed = (n: number) => (n > 0 ? "+" : "") + bb(n);

/** Only present exact six-seat reach returned by the existing review port.
 * An empty, off-tree, wrong-seat or wholly blocked range cannot explain a decision.
 * Qualification of the underlying pack remains with the policy service.
 */
export function sixmaxReference(
  view: HandView,
  result?: HeroReferenceRange | null,
) {
  if (
    view.players !== 6 ||
    view.actor !== view.hero ||
    result?.status !== "available" ||
    result.approximate !== false ||
    typeof result.source?.hash !== "string" ||
    !result.source.hash ||
    typeof result.source.name !== "string" ||
    result.source.depthBb !== 100 ||
    (result.actualDepthBb !== undefined && result.actualDepthBb !== 100) ||
    !Array.isArray(result.path) ||
    !result.weights ||
    typeof result.weights !== "object"
  )
    return;
  const names = view.session?.positions ?? positions(6);
  const path = view.events.filter((event) => event.street === 0);
  if (
    path.length !== result.path.length ||
    path.some((e, i) => {
      const action = result.path[i];
      return (
        !action ||
        action.position !== names[e.actor] ||
        action.kind !== e.kind ||
        (e.kind === "raise" && action.amount !== e.amount)
      );
    })
  )
    return;
  const weights: Record<string, number> = {};
  const seen = new Set<string>();
  for (const [combo, w] of Object.entries(result.weights)) {
    if (
      !Number.isFinite(w) ||
      w < 0 ||
      !/^(?:[2-9TJQKA][cdhs]){2}$/.test(combo)
    )
      return;
    const first = combo.slice(0, 2),
      second = combo.slice(2);
    if (first === second || seen.has(second + first)) return;
    seen.add(combo);
    if (w && !view.board.includes(first) && !view.board.includes(second))
      weights[combo] = w;
  }
  if (Object.keys(weights).length) return { source: result.source, weights };
}

export function raiseTo(value: string, legal: LegalAction) {
  if (legal.kind !== "raise" || !/^\d+(?:\.\d{1,2})?$/.test(value)) return;
  const [whole, fraction = ""] = value.split(".");
  const n = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (Number.isSafeInteger(n) && n >= legal.min! && n <= legal.max!) return n;
}

/** Raise to the current investment plus the call, then a share of the pot after calling. */
export function betSizes(view: HandView) {
  const raise = view.legal.find((a) => a.kind === "raise");
  if (!raise) return [];
  const call = view.legal.find((a) => a.kind === "call")?.amount ?? 0;
  const to = view.bets[view.hero] + call;
  const pot = view.pot + call;
  const sizes = new Map<number, string>();
  sizes.set(raise.min!, "min");
  for (const [n, label] of [
    [0.5, "½"],
    [0.75, "¾"],
    [1, "1"],
  ] as const) {
    const target = to + Math.round(n * pot);
    if (target > raise.min! && target < raise.max!) sizes.set(target, label);
  }
  sizes.set(
    raise.max!,
    raise.max === view.stacks[view.hero] + view.bets[view.hero] ? "all" : "max",
  );
  return [...sizes];
}

/** Original action prefixes contain raise-to, but calls have no amount.
 * Reconstruct the public contribution only. Payoffs always come from the rules service.
 */
export function pricedEvents(view: Pick<HandView, "session" | "events">) {
  const names = view.session?.positions ?? positions(6);
  const bets = names.map((p): number =>
    p === "SB" ? 50 : p === "BB" ? 100 : 0,
  );
  const stacks = bets.map((n) => 10000 - n);
  let street = 0;
  return view.events.map((event) => {
    if (event.street !== street) {
      bets.fill(0);
      street = event.street;
    }
    const seat = event.actor;
    const openingBet = event.kind === "raise" && Math.max(...bets) === 0;
    const added =
      event.kind === "raise"
        ? event.amount! - bets[seat]
        : event.kind === "call"
          ? Math.min(stacks[seat], Math.max(...bets) - bets[seat])
          : 0;
    bets[seat] += added;
    stacks[seat] -= added;
    return {
      ...event,
      added,
      openingBet,
      allIn: added > 0 && stacks[seat] === 0,
    };
  });
}

export function actionText(
  event: ReturnType<typeof pricedEvents>[number],
  en: boolean,
) {
  const { kind, amount, added, allIn, openingBet } = event;
  const label =
    kind === "raise"
      ? (openingBet
          ? en
            ? "Bet to "
            : "下注至 "
          : en
            ? "Raise to "
            : "加注至 ") + bb(amount!)
      : kind === "call"
        ? (en ? "Call " : "跟注 ") + bb(added)
        : kind === "fold"
          ? en
            ? "Fold"
            : "弃牌"
          : en
            ? "Check"
            : "过牌";
  return label + (allIn ? (en ? " · All-in" : " · 全下") : "");
}

/** Equal 100 bb starting stacks. A lone unmatched top contribution returns
 * to that seat before the pot is awarded, including a walk in the big blind. */
export function settlement(view: HandView) {
  if (view.players !== 6 || !view.complete) return;
  const totals = (view.session?.positions ?? positions(6)).map((p): number =>
    p === "SB" ? 50 : p === "BB" ? 100 : 0,
  );
  for (const e of pricedEvents(view)) totals[e.actor] += e.added;
  const [highest, second] = [...totals].sort((a, b) => b - a);
  const returned = highest - second;
  return {
    pot: totals.reduce((sum, v) => sum + v, 0) - returned,
    returned,
    seat: totals.indexOf(highest),
  };
}

/** The editor starts at the street root. Two remaining players at the
 * selected action alone are insufficient if a third player acted this street.
 * The view must be a replayed prefix, never the settlement or a live guess.
 */
export function sixmaxStudyBlock(view: HandView) {
  if (
    view.players !== 6 ||
    view.complete ||
    view.stopped ||
    view.actor !== view.hero
  )
    return "actor";
  if (view.street === 0) return "preflop";
  if (view.active.filter(Boolean).length !== 2) return "multiway";
  if (view.events.some((e) => e.street === view.street && e.kind === "fold"))
    return "multiway-root";
  try {
    const ctx = headsUpTableContext(view);
    if (
      ctx.uncallableExcess ||
      view.events.some((e) => e.street === view.street && !view.active[e.actor])
    )
      return "ledger";
  } catch {
    return "ledger";
  }
  return undefined;
}

export function sixmaxStudyNotice(
  block: ReturnType<typeof sixmaxStudyBlock>,
  en: boolean,
) {
  switch (block) {
    case "actor":
      return en ? "Select one of your own actions." : "请选择你自己的行动。";
    case "preflop":
      return en
        ? "Choose a postflop action for a local study."
        : "请选择翻后行动进入局部研究。";
    case "multiway":
      return en
        ? "Multiway pot. Replay only, no heads-up evaluation."
        : "多人仍在池中，仅回放，不做双人求解或评分。";
    case "multiway-root":
      return en
        ? "This street began multiway. Choose a later street that started heads-up."
        : "本街从多人底池开始。请选后续仅两人在池的街。";
    case "ledger":
      return en
        ? "The public ledger cannot be mapped to a two-player study."
        : "公开筹码或座位无法还原为双人局面，保留回放。";
    default:
      return en
        ? "Local heads-up model with dead money. Folded-card effects are excluded."
        : "仅研究本街两席，底池保留弃牌者投入，忽略弃牌阻断。";
  }
}
