import type { HandView, LegalAction } from "./domain.ts";
import { headsUpTableContext } from "./heads-up-context.ts";
import { positions, sixmaxPositions, sixmaxRing } from "./seating.ts";
import { z } from "zod";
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

const seat = z.enum(sixmaxRing);
const exactReach = z.strictObject({
  status: z.literal("available"),
  approximate: z.literal(false),
  canUseActionTemplate: z.literal(false).optional(),
  adjustments: z.tuple([]),
  actualDepthBb: z.literal(100),
  heroPosition: seat,
  source: z.strictObject({
    name: z.string().trim().min(1).max(200),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    depthBb: z.literal(100),
    practice: z.strictObject({
      players: z.literal(6),
      purpose: z.literal("cash-practice"),
      weightUnit: z.literal("combo-reach"),
    }),
  }),
  path: z.array(
    z.union([
      z.strictObject({
        position: seat,
        kind: z.enum(["fold", "check", "call"]),
      }),
      z.strictObject({
        position: seat,
        kind: z.literal("raise"),
        amount: z.number().int().positive().max(10000),
      }),
    ]),
  ),
  weights: z.record(
    z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/),
    z.number().min(0).max(1),
  ),
});

/** An independent reach probability for each physical pair, never a class
 * percentage or a normalized distribution. The service, not a data file,
 * must qualify an exact cash practice source before returning this shape.
 */
export function sixmaxReference(
  view: HandView,
  result?: HeroReferenceRange | null,
) {
  if (
    view.players !== 6 ||
    view.actor !== view.hero ||
    view.stackBb !== 100 ||
    view.sng ||
    view.practice ||
    view.complete ||
    view.stopped ||
    !Number.isInteger(view.hero) ||
    view.hero < 0 ||
    view.hero >= 6 ||
    (view.session && view.session.heroSeat !== view.hero) ||
    !Array.isArray(view.board) ||
    view.board.length !== [0, 3, 4, 5][view.street] ||
    new Set(view.board).size !== view.board.length ||
    view.board.some((c) => !/^[2-9TJQKA][cdhs]$/.test(c)) ||
    !Array.isArray(view.events)
  )
    return;
  const names = sixmaxPositions(view.session);
  const parsed = exactReach.safeParse(result);
  if (
    !names ||
    !parsed.success ||
    parsed.data.heroPosition !== names[view.hero]
  )
    return;
  const { source, path, weights: raw } = parsed.data;
  const events = view.events.filter((e) => e.street === 0);
  if (
    events.length !== path.length ||
    events.some((e, i) => {
      const action = path[i];
      return (
        !Number.isInteger(e.actor) ||
        action.position !== names[e.actor] ||
        action.kind !== e.kind ||
        (action.kind === "raise" ? action.amount : undefined) !== e.amount
      );
    })
  )
    return;
  const weights: Record<string, number> = {};
  const seen = new Set<string>();
  for (const [combo, w] of Object.entries(raw)) {
    const first = combo.slice(0, 2),
      second = combo.slice(2);
    if (first === second || seen.has(second + first)) return;
    seen.add(combo);
    if (w && !view.board.includes(first) && !view.board.includes(second))
      weights[combo] = w;
  }
  if (Object.keys(weights).length) return { source, weights };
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
