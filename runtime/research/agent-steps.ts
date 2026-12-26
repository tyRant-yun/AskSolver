import { z } from "zod";
import { coachStepEvent, stepAtFocus } from "../../src/modules/analysis/coach-steps.ts";
import { type askAgent } from "../../contracts/research-agent.ts";
import { type publicEvidenceRef } from "../../contracts/research-harness.ts";
import { type ResearchFocus } from "../../contracts/research.ts";
import { evidenceIdentity } from "./turn-recovery.ts";

type Question = z.infer<typeof askAgent>;
const range = z.object({
  jointMass: z.number().nonnegative(),
  classes: z.record(
    z.string().regex(/^[AKQJT2-9]{2}[so]?$/),
    z.object({
      share: z.number().nonnegative().nullable(),
      jointMass: z.number().nonnegative(),
    }),
  ),
});
const observation = z.object({
  node: z.object({
    potBb: z.number(),
    absoluteReach: z.number(),
    frequencies: z.number().array().nullable(),
    harnessSourceQuality: z.string().optional(),
    assessment: z
      .object({
        audited: z.boolean().optional(),
        scoreSource: z.string().optional(),
        targetMet: z.boolean().nullish(),
      })
      .nullish(),
  }),
  facts: z
    .object({
      combo: z.unknown().optional(),
      line: z.string().array().optional(),
    })
    .optional(),
});

// No question text, model output, credentials, paths or full range payloads.
export function verifiedStep(
  turn: string,
  attempt: string,
  focus: ResearchFocus | null,
  ref: z.infer<typeof publicEvidenceRef> | undefined,
  data: unknown,
) {
  if (
    !ref ||
    !["view.current", "combo.inspect", "range.report"].includes(ref.operation)
  )
    return;
  const parsed = observation.safeParse(data);
  if (!parsed.success) return;
  const { node, facts } = parsed.data,
    a = node.assessment;
  const quality =
    node.harnessSourceQuality === "not-evaluated"
      ? "not-evaluated"
      : a?.audited && a.scoreSource !== "training" && a.targetMet != null
        ? a.targetMet
          ? "met"
          : "unmet"
        : "unknown";
  const report =
    ref.operation === "range.report" ? range.safeParse(data).data : undefined;
  const step = coachStepEvent.safeParse({
    type: "coach-step",
    turn,
    attempt,
    ref,
    quality,
    potBb: node.potBb,
    absoluteReach: node.absoluteReach,
    frequencies: node.frequencies,
    line: facts?.line,
    hand: ref.operation === "combo.inspect" ? data : facts?.combo,
    range: report
      ? {
          jointMass: report.jointMass,
          positiveClasses: Object.values(report.classes).filter(
            (c) => c.jointMass > 0,
          ).length,
        }
      : undefined,
  });
  if (step.success && stepAtFocus(step.data, focus)) return step.data;
}

export function bothRangePlan(q: Question, evidence: unknown) {
  const i = evidenceIdentity(evidence);
  if (
    !i ||
    !q.focus ||
    q.selection ||
    q.resultJobId ||
    i.kind !== "decision" ||
    q.focus.studyId !== i.studyId ||
    JSON.stringify(q.focus.path) !== JSON.stringify(i.path) ||
    !/(?:双方|两家|两边|两位玩家)(?:的)?(?:条件|到达)?范围|(?:both players['’]?|both) (?:conditional |reached )?ranges/i.test(
      q.question,
    ) ||
    /(?:不必|禁止|不用|不要|别|无需|不查|不看|do not|don.t|without).{0,16}(?:双方|两家|两边|两位玩家|范围|range)|(?:instead|other (?:node|study)|上一|下一|换到|另一|切换|别的|其他节点|其它节点|锁定|重算|修改)/i.test(
      q.question,
    )
  )
    return;
  return ([0, 1] as const).map((seat) => ({
    studyId: i.studyId,
    path: i.path,
    seat,
  }));
}

// Typed summary for the first provider request. Full class tables stay in
// the desktop evidence cards. Mass is never a count of physical combinations.
export function rangeSummary(
  data: unknown,
  target: NonNullable<ReturnType<typeof bothRangePlan>>[number],
) {
  const r = range.safeParse(data).data;
  const i = evidenceIdentity(data, target.seat);
  if (
    !r ||
    !i ||
    i.studyId !== target.studyId ||
    JSON.stringify(i.path) !== JSON.stringify(target.path)
  )
    return;
  const live = Object.entries(r.classes)
    .filter(([, c]) => c.jointMass > 0)
    .sort(([, a], [, b]) => b.jointMass - a.jointMass);
  return {
    ...target,
    board: i.board,
    jointMass: r.jointMass,
    positiveClasses: live.length,
    complete: live.length <= 12,
    largestByCompatibleJointReach: live
      .slice(0, 12)
      .map(([hand, c]) => ({ hand, ...c })),
  };
}
