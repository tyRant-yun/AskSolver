import type { Visual } from "../../contracts/research-agent.ts";
import type { ResearchFocus } from "../../contracts/research.ts";
import { decimal } from "../../contracts/research-lesson.ts";
import { cardWords } from "./workflows/cloud/targets.ts";

// The HU reader enumerates all physical deals. Given a compatible pair of
// holdings, four hole cards are unavailable in addition to the known board.
// P(deal c) = P(c not held | line) / (52 - board.length - 4).
// Use this inversion only for a complete ordinary HU deck.
export function heldPct(boardLength: number, legalDeals: number, probabilityPct: number) {
  if (![3, 4].includes(boardLength) || legalDeals !== 52 - boardLength || !Number.isFinite(probabilityPct))
    return;
  const result = 100 - probabilityPct * (legalDeals - 4);
  if (result < -1e-6 || result > 100 + 1e-6) return;
  return Math.abs(result) < 1e-7 ? 0 : Math.min(100, Math.max(0, result));
}

// The general agent retains free-text output for non-workflow research.
// If an explicit deal-probability claim conflicts with its authenticated
// current report, don't pass on that claim or numbers derived from it.
// A child's conditional action frequency is a different observation.
export function disputedDeal(
  answer: string,
  question: string,
  focus: Pick<ResearchFocus, "studyId" | "path">,
  visuals: readonly Visual[],
  en: boolean,
) {
  const found = visuals.filter(
    (v) =>
      v.kind === "chance" &&
      v.studyId === focus.studyId &&
      JSON.stringify(v.path) === JSON.stringify(focus.path),
  );
  if (found.length !== 1 || found[0].kind !== "chance") return;
  const { cards } = found[0];
  const current = new Map(cards.map((c) => [c.card, c.probability]));
  const pattern =
    /([2-9TJQKA][cdhs])\s*(?:(?:的|被)?(?:发出|发牌|出现|发到|抽到|被发到|落下)(?:的)?(?:概率|几率|机会)|(?:的)?(?:发牌率|抽中率)|(?:deal probability|chance of being dealt))\s*(?:(?:是|为|约|大约|等于|is|about|at|[=:：≈])\s*){0,3}(\d{1,3})(?:\.(\d{1,8}))?\s*%/giu;
  const claims = Array.from(cardWords(answer.replace(/[*_\x60]/g, "")).matchAll(pattern));
  const disputed = claims.some((m) => {
    const p = current.get(m[1]);
    if (p == null) return false;
    const digits = m[3]?.length ?? 0;
    const v = Number(m[2] + "." + (m[3] ?? "0"));
    return Math.abs(100 * p - v) > 0.5 * 10 ** -digits + 1e-7;
  });
  if (!disputed) return;
  const names = new Set([
    ...(cardWords(question).match(/[2-9TJQKA][cdhs]/g) ?? []),
    ...claims.map((m) => m[1]),
  ]);
  const values = [...names].flatMap((c) => {
    const p = current.get(c);
    return p == null ? [] : [c + " " + decimal(100 * p) + "%"];
  });
  if (!values.length) return;
  return en
    ? "The explanation conflicted with the current report. Verified deal probabilities for this line: " +
        values.join(", ") +
        ". These depend on which cards are still available given both ranges."
    : "解说中的百分比与公共牌报告不符，以下只保留复核结果。按当前行动线的相容范围，发牌概率分别为 " +
        values.join("、") +
        "。一张牌被双方手牌占用得越多，留给牌堆的机会就越小。";
}
