import type {
  ArchivedStudyView,
  OfflineTurnView,
} from "../../../contracts/solver/offline-turn-source.ts";
import { normalizeCombo, type RangeWeights } from "../study/domain.ts";
import { buildOfflineRangeDetails } from "./offline-range-details.ts";
import {
  rangeText,
  effectiveStudyRanges,
  fractionWeight,
} from "./range-text.ts";
import { newStudyDraft, studyDraftSchema } from "./study-draft.ts";

function amount(value: number) {
  return (
    Number.isFinite(value) &&
    value > 0 &&
    value <= 10000 &&
    Math.round(value * 100) / 100 === value
  );
}

/** A fresh study starts OOP with no outstanding wager. Copying amounts
 * after a bet or check would silently invent a different action history. */
export function copyAmounts(view: ArchivedStudyView) {
  return (
    view.actor === 0 &&
    !!view.stacksBb &&
    view.stacksBb.length === 2 &&
    amount(view.stacksBb[0]) &&
    view.stacksBb[0] === view.stacksBb[1] &&
    view.investedBb?.length === 2 &&
    view.investedBb.every((n) => n === 0) &&
    amount(view.potBb)
  );
}

function identity(v: ArchivedStudyView) {
  return JSON.stringify([
    v.study.gameId,
    v.study.contextId,
    v.study.profile,
    v.study.scope,
    v.study.mode,
    v.study.path,
    v.study.absoluteReach,
    v.actor,
    v.potBb,
    v.stacksBb,
    v.investedBb,
  ]);
}

function seatText(view: ArchivedStudyView) {
  const w: RangeWeights = {};
  for (const r of view.rows ?? []) {
    const key = normalizeCombo(r.combo);
    if (!key || r.availability === "dead" || r.ownReachWeight > 1)
      throw Error("range-archive-reach");
    // The report is in fractions. Never normalize by a maximum or use
    // compatibleMass / conditionalProbability, which include the opponent.
    if (r.ownReachWeight > 0) w[key] = fractionWeight(r.ownReachWeight);
  }
  return rangeText(w);
}

export function archiveRangeDraft(
  a: OfflineTurnView,
  b: OfflineTurnView,
  en = false,
) {
  if (
    a.nonterminalEv !== "ARCHIVED" ||
    b.nonterminalEv !== "ARCHIVED" ||
    !/^[a-f0-9]{64}$/.test(a.identity) ||
    a.key !== "study-" + a.identity ||
    identity(a) !== identity(b) ||
    !(a.study.absoluteReach > 0) ||
    a.study.units.frequency !== "fraction" ||
    b.study.units.frequency !== "fraction" ||
    (a.actor !== 0 && a.actor !== 1) ||
    !a.path.every((p) => Number.isSafeInteger(p) && p >= 0)
  )
    throw Error("range-archive-position");
  const [left, right] = a.player === 0 ? [a, b] : [b, a];
  // Shared with the two-sided details view. Verifies position, seat, board,
  // distinct physical hands, and the independent compatible joint marginals.
  buildOfflineRangeDetails([left, right]);
  const board = a.publicBoard.join(" ");
  const oop = seatText(left),
    ip = seatText(right);
  effectiveStudyRanges(oop, ip, board);
  const include = copyAmounts(a);
  const path = a.path.length ? a.path.join(".") : "root";
  const from = en ? "Archive reach" : "档案到达范围";
  return studyDraftSchema.parse({
    ...newStudyDraft,
    name: from + " · " + board,
    preflopSource: [
      from,
      a.identity,
      path,
      board,
      en
        ? "New input · original preflop positions unknown"
        : "独立输入 · 原翻前位置未知",
      include
        ? ""
        : en
          ? "Enter new pot and effective stack"
          : "请另设底池与有效后手",
    ]
      .filter(Boolean)
      .join(" · "),
    board,
    oop,
    ip,
    pot: include ? String(a.potBb) : "",
    stack: include && a.stacksBb ? String(a.stacksBb[0]) : "",
  });
}
