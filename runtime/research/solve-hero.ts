import { z } from "zod";
import { solvePlan } from "../../contracts/research-solve.ts";

const completed = z.object({
  status: z.literal("succeeded"),
  plan: solvePlan.pick({ kind: true, hero: true, board: true }),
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
