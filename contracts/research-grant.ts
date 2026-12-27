import { z } from "zod";
import {
  readOperations,
  type ResearchOperation,
  type ResearchFocus,
} from "./research.ts";

// The renderer may request less authority than the desktop session has.
// Nothing here grants direct submit or cancel access to the model.
export const researchGrant = z
  .strictObject({
    read: z.enum(["dialogue", "current", "library"]),
    plans: z.boolean(),
    revision: z.uuid().optional(),
  })
  .refine((g) => g.read !== "dialogue" || !g.plans);
export type ResearchGrant = z.infer<typeof researchGrant>;
export const currentOnly: ResearchGrant = { read: "current", plans: false };
type Scope = {
  config: { grant?: ResearchGrant };
  focus: ResearchFocus | null;
  resultJobId?: string;
};
const idOf = (data: unknown) =>
  data && typeof data === "object" ? (data as Record<string, unknown>) : {};
export function researchOpAllowed(
  q: Scope,
  name: ResearchOperation,
  input?: unknown,
) {
  const g = q.config.grant ?? currentOnly;
  const args = idOf(input);
  if (name === "theory.lookup" || name === "theory.search") return true;
  if (
    g.read === "dialogue" ||
    name === "solve.submit" ||
    name === "experiment.submit"
  )
    return false;
  if (name === "job.get")
    return (
      g.read === "library" ||
      (!!q.focus && !!q.resultJobId && args.jobId === q.resultJobId)
    );
  if (name === "study.list" || name === "job.list") return g.read === "library";
  if (name === "job.cancel") return g.read === "library" && g.plans;
  if (name === "solve.preview") return g.plans;
  if (name === "constraint.preview") {
    if (!g.plans) return false;
  } else if (!readOperations.has(name)) return false;
  if (name === "range.preview") return true;
  if (g.read === "library") return true;
  const id = q.focus?.studyId;
  if (!id)
    return name === "capabilities.get" && g.plans && args.studyId === undefined;
  return [args.studyId, args.otherStudyId].every(
    (x) => x === undefined || x === id,
  );
}
