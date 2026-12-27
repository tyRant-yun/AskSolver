import { orderedHandClasses } from "../../src/modules/analysis/range-builder-model.ts";
import type {
  HistoryStep,
  HistoryItem,
  HistorySeed,
} from "../../src/modules/play/history-record.ts";
import { practiceSeat } from "../../src/modules/play/practice-evidence.ts";
import { conditionRanges, type Beliefs } from "./practice-belief.ts";

// An editable hypothesis based on the Range Studio synthetic ordering, not
// a database of private cards or a measurement of anyone's playing frequency.
function prior(seat: number, players: number, prefix: HistoryStep[]) {
  const decisions = prefix.filter((s) => s.seat === seat && s.street === 0);
  const late = seat === players - 1;
  const raw: Record<string, number> = {};
  let max = 0;
  for (const [index, hand] of orderedHandClasses.entries()) {
    const rank = (index + 0.5) / orderedHandClasses.length;
    let weight = 1;
    for (const s of decisions) {
      const price = s.callCbb / Math.max(1, s.callCbb + s.contestablePotCbb);
      const aggressive = s.kind === "raise",
        limp =
          s.street === 0 &&
          s.kind === "call" &&
          s.owedCbb <= 100 &&
          Math.max(...s.betsCbb) === 100;
      if (s.kind === "check" || limp) {
        weight *= 0.35 + 0.65 * rank;
        continue;
      }
      const pressure = Math.max(...s.betsCbb) / 100;
      const opening = pressure <= 1;
      const width = opening
        ? players === 2
          ? 0.73
          : late
            ? 0.44
            : 0.23
        : Math.max(
            0.055,
            (aggressive ? 0.22 : 0.54) -
              0.3 * price -
              0.09 * Math.log2(pressure),
          );
      const likelihood = 1 / (1 + Math.exp((rank - width) * 13));
      // Retain some atypical play and slowplays without claiming exact reach.
      weight *=
        0.025 +
        0.95 *
          likelihood *
          (aggressive ? 1 : 0.35 + 0.65 * Math.min(1, rank * 24));
    }
    for (const key of hand.combos) raw[key] = weight;
    max = Math.max(max, weight);
  }
  for (const k in raw) raw[k] /= max;
  return raw;
}
export function historyTarget(item: HistoryItem, index: number) {
  const step = item.review.steps[index];
  if (
    !step ||
    !step.street ||
    step.initial.seats.length !== 2 ||
    !step.initial.seats.includes(item.record.hero) ||
    step.seat !== item.record.hero
  )
    throw Error("请选本人在翻后街起始即为双人的决定");
  const seats = item.review.steps[index].initial.seats as [number, number];
  const pair = (values: number[]): [number, number] => [
    values[seats[0]],
    values[seats[1]],
  ];
  const side = (s: number) => practiceSeat(seats.indexOf(s));
  const hero = side(item.record.hero);
  return { step, seats, pair, side, hero };
}
export function historySeed(item: HistoryItem, decision: number): HistorySeed {
  const { step, seats, pair, side, hero } = historyTarget(item, decision);
  const { potCbb, first } = step.initial,
    stacksCbb = pair(step.initial.stacksCbb);
  const { board } = step,
    before = item.review.steps.slice(0, first);
  let ranges: Beliefs = [
    prior(seats[0], item.record.cards.length, before),
    prior(seats[1], item.record.cards.length, before),
  ];
  const post = before.filter((s) => s.street > 0);
  let assumption: HistorySeed["assumption"] = "preflop";
  if (post.length && post[0].initial.seats.length === 2) {
    const flop = post[0];
    ranges = conditionRanges(
      {
        board: flop.board,
        potCbb: flop.initial.potCbb,
        minBetCbb: 100,
        stacksCbb: pair(flop.initial.stacksCbb),
        ranges,
      },
      {
        board,
        pot: potCbb,
        stacks: stacksCbb,
        bets: [0, 0],
        street: step.street,
        history: post.map((s) => ({
          actor: side(s.seat),
          street: s.street,
          kind: s.kind,
          ...(s.kind === "raise" ? { amount: s.toCbb } : {}),
        })),
      },
    );
    assumption = "public-prefix";
  } else if (post.length) assumption = "multiway-prefix";
  for (const weights of ranges) {
    for (const [k, w] of Object.entries(weights)) {
      if (
        board.includes(k.slice(0, 2)) ||
        board.includes(k.slice(2)) ||
        !(w > 0)
      )
        delete weights[k];
      else weights[k] = Math.max(1, Math.round(w * 1e6)) / 1e6;
    }
  }
  const line = item.review.steps
    .slice(first, decision + 1)
    .map((s) => ({ actor: side(s.seat), kind: s.kind, toCbb: s.toCbb }));
  return {
    version: "history-draft/1",
    id: item.id,
    decision,
    digest: item.digest,
    board,
    stacksCbb,
    potCbb,
    seats,
    hero,
    line,
    assumption,
    ranges,
  };
}
