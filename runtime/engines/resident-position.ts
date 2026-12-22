import { runEquityWorker } from "../analysis/offline-turn-source.cjs";
import { calculateShowdownEquity } from "../analysis/offline-showdown-equity.cjs";
import type { ResidentPage } from "./resident-flop.ts";
type Decision = Extract<ResidentPage, { kind: "decision" }>;
type Path = ResidentPage["path"];
type Frozen = {
  board: string[];
  ranges: Record<string, number>[];
  pot: number;
  stack: number;
};
const id = (card: string) =>
  "23456789TJQKA".indexOf(card[0]) * 4 + "cdhs".indexOf(card[1]);
const deck = Array.from(
  { length: 52 },
  (_, i) => "23456789TJQKA"[i >> 2] + "cdhs"[i % 4],
);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("CUDA_QUERY_BINDING_FAILED");
}
function same(a: number, b: number) {
  return Math.abs(a - b) <= 1e-11 + Math.abs(b) * 1e-9;
}
function label(a: Decision["actions"][number]) {
  if (a.kind === "bet-to" || a.kind === "raise-to") {
    check(a.toCbb);
    return (
      (a.jam ? "AllIn" : a.kind === "bet-to" ? "Bet" : "Raise") +
      "(" +
      a.toCbb +
      ")"
    );
  }
  return { fold: "Fold", call: "Call", check: "Check" }[a.kind];
}
function hands(range: Record<string, number>) {
  return Object.entries(range)
    .filter(([, w]) => w > 0)
    .map(([combo, w]) => {
      const [a, b] = [id(combo.slice(0, 2)), id(combo.slice(2))].sort(
        (a, b) => a - b,
      );
      check(a >= 0 && b < 52 && a !== b && w <= 1);
      return { a, b, combo: deck[a] + deck[b], w };
    })
    .sort((x, y) => x.a - y.a || x.b - y.b);
}
type Hand = ReturnType<typeof hands>[number];
function mass(h: Hand, opp: Hand[]) {
  let sum = 0;
  for (const v of opp)
    if (h.a !== v.a && h.b !== v.a && h.a !== v.b && h.b !== v.b) sum += v.w;
  return sum;
}
// Replay the actor's full policy at each prefix. A player's reach does
// not include the other player's actions or the chance denominator.
export async function readResidentPosition(
  input: Frozen,
  path: Path,
  read: (path: Path) => Promise<ResidentPage>,
) {
  const ranges = input.ranges.map(hands),
    board = input.board.slice();
  const history = [];
  const root = ranges.map((side, s) =>
    side.map((h) => ({
      combo: h.combo,
      ownReachWeight: h.w,
      compatibleMass: h.w * mass(h, ranges[1 - s]),
    })),
  );
  let previous:
    | {
        actor: 0 | 1;
        action: string;
        context: {
          actor: 0 | 1 | null;
          potBb: number;
          investedBb: number[];
          bigBlind: number;
        };
        comboContributions: {
          combo: string;
          reach: number;
          frequency: number;
        }[];
      }
    | undefined;
  const initial = root[0].reduce((sum, h) => sum + h.compatibleMass, 0);
  const paid = [0, 0],
    street = [0, 0];
  for (let depth = 0; depth <= path.length; depth++) {
    const page = await read(path.slice(0, depth));
    check(
      page.board.join("") === board.join("") &&
        ranges.every((r, s) => r.length === page.counts[s]),
    );
    const actor = page.kind === "decision" ? page.actor : null;
    const actions = page.kind === "decision" ? page.actions.map(label) : [];
    const context = {
      actor,
      potBb: (input.pot + paid[0] + paid[1]) / 100,
      investedBb: street.map((v) => v / 100),
      bigBlind: 100,
    };
    if (page.kind === "decision") {
      check(page.rows.length === ranges[page.actor].length);
      page.rows.forEach((row, j) => {
        const h = ranges[page.actor][j];
        check(row.combo === h.combo && same(row.reach, h.w));
        if (row.strategy)
          check(
            row.strategy.length === actions.length &&
              same(
                row.strategy.reduce((a, b) => a + b, 0),
                1,
              ),
          );
      });
    }
    const step = path[depth];
    if (!step) {
      const rows = ranges.map((side, s) =>
        side.flatMap((h, j) => {
          if (board.includes(deck[h.a]) || board.includes(deck[h.b])) return [];
          const compatibleMass = mass(h, ranges[1 - s]);
          const row =
            page.kind === "decision" && s === actor ? page.rows[j] : undefined;
          if (row) check(same(row.compatibleMass, compatibleMass));
          return [
            {
              combo: h.combo,
              ownReachWeight: h.w,
              // The worker reports opponent mass. The shared range views use joint mass.
              compatibleMass: h.w * compatibleMass,
              conditionalProbability: h.w * compatibleMass,
              allocation: row?.strategy ?? null,
              equity: null as number | null,
            },
          ];
        }),
      );
      const totals = rows.map((side) =>
        side.reduce((v, r) => v + r.conditionalProbability, 0),
      );
      check(
        same(totals[0], totals[1]) &&
          same(
            page.absoluteReach,
            totals[0] / initial / [1, 45, 1980][board.length - 3],
          ),
      );
      const blocked = new Map<string, number>();
      for (const side of rows)
        for (const r of side) {
          if (totals[0]) r.conditionalProbability /= totals[0];
          for (const card of [r.combo.slice(0, 2), r.combo.slice(2)])
            blocked.set(
              card,
              (blocked.get(card) ?? 0) + r.conditionalProbability,
            );
        }
      // The two blocker events are disjoint under the joint hand distribution.
      // Recompute the tiny tail directly to avoid cancelling a legal deal.
      const deals =
        page.kind === "chance"
          ? page.deals.map((card, index) => {
              let free = 1 - (blocked.get(card) ?? 0);
              if (totals[0] > 0 && free < 1e-10) {
                const keep = ranges.map((side) =>
                  side.filter(
                    (h) => h.w > 0 && h.a !== id(card) && h.b !== id(card),
                  ),
                );
                free =
                  keep[0].reduce((sum, h) => sum + h.w * mass(h, keep[1]), 0) /
                  totals[0];
              }
              const probability =
                totals[0] > 0 ? free / (48 - board.length) : 0;
              return { card, index, allowed: probability > 0, probability };
            })
          : undefined;
      if (deals && totals[0] > 0)
        check(
          same(
            deals.reduce((n, d) => n + d.probability, 0),
            1,
          ),
        );
      return {
        board,
        kind: page.kind,
        actor,
        actions,
        context,
        history,
        root,
        previous,
        deals,
        absoluteReach: page.absoluteReach,
        rows,
        equityUnavailable: false,
        hasShowdownEquity: totals[0] > 0 &&
          !(page.kind === "terminal" && page.reason === "fold"),
        stacks: paid.map((v) => (input.stack - v) / 100),
      };
    }
    if (step.kind === "deal") {
      check(page.kind === "chance" && page.deals.includes(step.card));
      board.push(step.card);
      street.fill(0);
      for (const side of ranges)
        for (const h of side)
          if (h.a === id(step.card) || h.b === id(step.card)) h.w = 0;
      history.push(null);
    } else {
      check(page.kind === "decision");
      const s = page.actor,
        a = page.actions[step.index];
      check(a);
      history.push({ actor: s, actions, context });
      if (depth + 1 === path.length) {
        previous = {
          actor: s,
          action: actions[step.index],
          context,
          comboContributions: ranges[s].flatMap((h, j) => {
            const frequency = page.rows[j].strategy?.[step.index];
            return h.w > 0 && frequency
              ? [{ combo: h.combo, reach: h.w, frequency }]
              : [];
          }),
        };
      }
      ranges[s].forEach(
        (h, j) => (h.w *= page.rows[j].strategy?.[step.index] ?? 0),
      );
      if (a.kind === "fold") paid[1 - s] = paid[s];
      const to = a.kind === "call" ? street[1 - s] : (a.toCbb ?? street[s]);
      check(to >= street[s] && paid[s] + to - street[s] <= input.stack);
      paid[s] += to - street[s];
      street[s] = to;
    }
  }
  throw Error("CUDA_QUERY_BINDING_FAILED");
}

type Position = Awaited<ReturnType<typeof readResidentPosition>>;

export async function readResidentEquity(position: Position, signal?: AbortSignal) {
  const board = position.board.map(id);
  const live = position.rows.map((side) => side.filter((row) => row.conditionalProbability > 0));
  const inputs = live.map((side) => side.map((row) => [
    id(row.combo.slice(0, 2)),
    id(row.combo.slice(2)),
    row.ownReachWeight,
  ]));
  try {
    const equity = await Promise.all(inputs.map((hero, seat) => {
      const input = { hero, opponent: inputs[1 - seat], board };
      // A completed board needs a single sweep and no worker startup.
      return board.length === 5
        ? calculateShowdownEquity(input)
        : runEquityWorker(input, signal);
    }));
    return live.map((side, seat) => new Map(
      side.map((row, index) => [row.combo, equity[seat].values[index]]),
    ));
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
}

export function withResidentEquity(
  position: Position,
  equity: Awaited<ReturnType<typeof readResidentEquity>>,
): Position {
  return {
    ...position,
    equityUnavailable: !equity,
    rows: equity ? position.rows.map((side, seat) => side.map((row) => ({
      ...row,
      equity: equity[seat].get(row.combo) ?? null,
    }))) : position.rows,
  };
}

export async function residentPosition(...args: Parameters<typeof readResidentPosition>) {
  const position = await readResidentPosition(...args);
  return position.hasShowdownEquity
    ? withResidentEquity(position, await readResidentEquity(position))
    : position;
}
