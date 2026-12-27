import { z } from "zod";
import type { PracticeSeat } from "./practice";
import type { PracticeReview } from "./practice-evidence";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().uuid();
const step = z.number().int().min(0).max(299);
export type StudyLaunch = {
  kind: "study";
  studyId: string;
  hero: PracticeSeat | "random";
  experiment?: { jobId: string; evidenceSha256: string };
};
type ReviewLaunch = { kind: "review"; handId: string; decision: number };
export function practiceStudyUrl(studyId: string, hero?: PracticeSeat) {
  const query = new URLSearchParams({ practiceStudy: digest.parse(studyId) });
  if (hero !== undefined) query.set("hero", String(hero));
  return "/play?" + query;
}
export function practiceExperimentUrl(
  studyId: string,
  jobId: string,
  evidenceSha256: string,
) {
  return (
    "/play?" +
    new URLSearchParams({
      practiceStudy: digest.parse(studyId),
      experimentJob: id.parse(jobId),
      experimentReceipt: digest.parse(evidenceSha256),
    })
  );
}
export function practiceReviewUrl(handId: string, decision: number) {
  return (
    "/play?" +
    new URLSearchParams({
      hand: id.parse(handId),
      decision: String(step.parse(decision)),
      review: "1",
    })
  );
}
// These links only preselect local records. Never parse ranges, scores,
// seeds, cards, opponent assumptions or an auto-deal instruction from a URL.
export function practiceEntry(
  q: URLSearchParams,
): StudyLaunch | ReviewLaunch | { kind: "invalid" } | null {
  const only = (keys: string[]) =>
    [...q.keys()].every((k) => keys.includes(k) && q.getAll(k).length === 1);
  if (q.has("experimentJob") || q.has("experimentReceipt")) {
    const study = digest.safeParse(q.get("practiceStudy")),
      job = id.safeParse(q.get("experimentJob")),
      evidence = digest.safeParse(q.get("experimentReceipt"));
    if (
      !study.success ||
      !job.success ||
      !evidence.success ||
      !only(["practiceStudy", "experimentJob", "experimentReceipt"])
    )
      return { kind: "invalid" };
    return {
      kind: "study",
      studyId: study.data,
      hero: "random",
      experiment: { jobId: job.data, evidenceSha256: evidence.data },
    };
  }
  if (q.has("practiceStudy")) {
    const studyId = digest.safeParse(q.get("practiceStudy")),
      seat = q.get("hero");
    if (
      !studyId.success ||
      !only(["practiceStudy", "hero"]) ||
      (seat !== null && seat !== "0" && seat !== "1")
    )
      return { kind: "invalid" };
    return {
      kind: "study",
      studyId: studyId.data,
      hero: seat === null ? "random" : seat === "0" ? 0 : 1,
    };
  }
  if (!q.has("review")) return null;
  const handId = id.safeParse(q.get("hand")),
    raw = q.get("decision");
  if (
    !only(["hand", "decision", "review"]) ||
    q.get("review") !== "1" ||
    !handId.success ||
    !raw ||
    !/^(?:0|[1-9]\d{0,2})$/.test(raw) ||
    !step.safeParse(Number(raw)).success
  )
    return { kind: "invalid" };
  return { kind: "review", handId: handId.data, decision: Number(raw) };
}
export function practiceOriginalUrl(r: PracticeReview) {
  if (
    !r.study ||
    r.indexPath === null ||
    !["exact", "off-tree"].includes(r.coverage)
  )
    return;
  return (
    "/solver/real?" +
    new URLSearchParams({
      offlineStudy: "study-" + r.study.studyId,
      offlineProfile: "solutions",
      offlinePath: r.indexPath,
      offlineSeat: String(r.seat),
    })
  );
}
