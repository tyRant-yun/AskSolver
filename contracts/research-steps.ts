import { z } from "zod";
import { mass, publicEvidenceRef } from "./research-harness.ts";
import { researchFocus, type ResearchFocus } from "./research.ts";
import { studyRange } from "./solver/offline-study.ts";

const handRow = studyRange.shape.rows.element.pick({
  combo: true,
  blocked: true,
  reach: true,
  opponentMass: true,
  jointMass: true,
  strategy: true,
  actionEv: true,
  ev: true,
  eq: true,
});
const lineStep = z
  .string()
  .regex(
    /^(?:发牌 [2-9TJQKA][cdhs]|(?:OOP|IP) (?:弃牌|过牌|跟注|(?:下注到|加注到) [0-9.]+ bb))$/,
  );
const rangeStats = z.strictObject({
  jointMass: mass,
  positiveClasses: z.number().int().nonnegative().max(169),
});
export const coachReading = z
  .strictObject({
    ref: publicEvidenceRef,
    potBb: mass,
    absoluteReach: mass,
    frequencies: studyRange.shape.node.shape.frequencies,
    quality: z.enum(["met", "unmet", "unknown", "not-evaluated"]),
    line: lineStep.array().max(96).optional(),
    hand: handRow.optional(),
    range: rangeStats.optional(),
  })
  .refine((e) => {
    const { identity: i, operation: op } = e.ref;
    const h = e.hand;
    if (
      !["view.current", "combo.inspect", "range.report"].includes(op) ||
      (op === "range.report") !== !!e.range ||
      (op === "combo.inspect" && !h) ||
      (e.range && h) ||
      (e.line && e.line.length !== i.path.length) ||
      (e.frequencies && e.frequencies.length !== i.actions.length)
    )
      return false;
    if (!h) return true;
    const cards = h.combo.match(/../g) ?? [];
    return (
      new Set([...i.board, ...cards]).size === i.board.length + 2 &&
      !h.blocked &&
      (!h.strategy ||
        (i.actor === i.seat && h.strategy.length === i.actions.length)) &&
      (!h.actionEv ||
        (i.actor === i.seat && h.actionEv.length === i.actions.length))
    );
  });
export type CoachReading = z.infer<typeof coachReading>;
export const coachStepEvent = coachReading.safeExtend({
  type: z.literal("coach-step"),
  turn: z.uuid(),
  attempt: z.uuid(),
});
export type CoachStep = z.infer<typeof coachStepEvent>;

// A second seat may have a range at this node, never an acting-hand strategy.
export function stepAtFocus(e: CoachStep, focus: ResearchFocus | null) {
  const i = e.ref.identity;
  if (
    !focus ||
    i.studyId !== focus.studyId ||
    JSON.stringify(i.path) !== JSON.stringify(focus.path)
  )
    return false;
  if (e.range) return true;
  if (i.seat !== focus.seat) return false;
  if (!e.hand) return true;
  const combo = researchFocus.shape.combo.safeParse(focus.combo);
  return (
    combo.success &&
    combo.data?.match(/../g)?.sort().join("") ===
      e.hand.combo.match(/../g)?.sort().join("")
  );
}
