import { pairedResult } from "../../../contracts/research-paired-report.ts";
import type { PairedBrief } from "./coach-paired";

type Experiment = Pick<
  PairedBrief,
  | "mode"
  | "version"
  | "referenceRoot"
  | "referenceStudyId"
  | "jobId"
  | "evidenceSha256"
>;
export type LaunchExperiment = (
  studyId: string,
  jobId: string,
  evidence: string,
) => string;

// This route is a lookup request, not a grant. Practice rereads the completed
// job in this workspace and verifies the study, receipt and every changed row.
export function opponentPracticeUrl(
  report: Experiment,
  activeStudy: string | undefined,
  launch?: LaunchExperiment,
) {
  const { referenceStudyId: study, jobId, evidenceSha256 } = report;
  const schema = pairedResult.shape;
  if (
    !launch ||
    report.version !== "node-lock/2" ||
    report.mode !== "response" ||
    report.referenceRoot.length ||
    study !== activeStudy ||
    !schema.referenceStudyId.safeParse(study).success ||
    !schema.jobId.safeParse(jobId).success ||
    !schema.evidenceSha256.safeParse(evidenceSha256).success
  )
    return;
  const url = launch(study, jobId, evidenceSha256);
  const query = new URLSearchParams({
    practiceStudy: study,
    experimentJob: jobId,
    experimentReceipt: evidenceSha256,
  });
  if (url === "/play?" + query) return url;
}
