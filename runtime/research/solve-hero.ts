import { z } from "zod";
import { solvePlan } from "../../contracts/research-solve.ts";

const completed = z.object({
  status: z.literal("succeeded"),
  // solvePlan is strict. A picked strict schema would reject the other
  // approved fields (ranges, action tree, budget) on every real job.
  plan: z.object({
    kind: solvePlan.shape.kind,
    hero: solvePlan.shape.hero,
    board: solvePlan.shape.board,
  }),
  result: z.object({
    studyId: z.string().regex(/^[a-f0-9]{64}$/),
    receipt: z.object({ manifestSha256: z.string(), board: solvePlan.shape.board }),
  }),
});

// Recover only the physical selection from the approved local job. Never
// restore the conversation across the change of active study.
export function solvedHero(raw: unknown, board?: string[]) {
  const parsed = completed.safeParse(raw);
  if (!parsed.success) return;
  const { plan, result } = parsed.data;
  if (!plan.hero || result.studyId !== result.receipt.manifestSha256 ||
      plan.board.join("") !== result.receipt.board.join("") ||
      (board && board.join("") !== plan.board.join(""))) return;
  const cards = [...plan.board, ...plan.hero.combo.match(/../g)!];
  if (new Set(cards).size !== cards.length) return;
  return plan.hero;
}
