import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Ref } from "../../src/modules/analysis/domain.ts";
import type { RealSolution } from "../../src/modules/analysis/real-domain.ts";
import type { AnalysisService } from "../service.ts";
import { validateStudy } from "./study-validation.ts";

export const fixedReferenceTools = new Set([
  "artifact_inspect",
  "artifact_page",
  "range_get",
  "real_analysis_get",
  "real_browse_get",
  "real_browse_save",
  "real_capabilities",
  "real_flop_report_sources",
  "real_range_aggregate",
  "real_range_presets",
  "real_solution_load",
  "real_solution_query",
  "real_study_get",
  "real_study_list",
  "real_turn_solution_query",
  "real_workspace_get",
]);
export const referenceId = "hu-v1";
export function readReferenceManifest(directory: string) {
  const manifest = join(directory, "reference-hu-v1.json");
  if (!existsSync(manifest)) return undefined;
  if (!existsSync(join(directory, "journal.jsonl")))
    throw Error("Fixed reference journal is missing.");
  const value = JSON.parse(readFileSync(manifest, "utf8")) as {
    schema?: string;
    studyId?: string;
    jobId?: string;
    solution?: Ref;
  };
  if (
    value.schema !== "riverline-local-hu-reference-v1" ||
    !value.studyId ||
    !value.jobId ||
    !/^[a-f0-9]{64}$/.test(value.solution?.contentHash ?? "")
  )
    throw Error("Invalid fixed reference manifest.");
  return {
    studyId: value.studyId,
    jobId: value.jobId,
    solutionHash: value.solution!.contentHash,
  };
}

const same = (a: Ref, b: Ref) =>
  a.kind === b.kind &&
  a.id === b.id &&
  a.version === b.version &&
  a.contentHash === b.contentHash;
const fixed = <T extends { ref: Ref }>(
  records: Record<string, T>,
  reference: Ref,
) => {
  const item =
    records[`${reference.id}@${reference.version}`] ?? records[reference.id];
  return item && same(item.ref, reference) ? item : undefined;
};

export async function loadFixedReference(
  service: AnalysisService,
  source: { studyId: string; jobId: string; solutionHash: string },
) {
  const state = service.state;
  const real = state.real;
  const study = real?.studies?.[source.studyId];
  const job = real?.jobs[source.jobId];
  if (!real || !study?.input.caseRef || !study.input.view || !job?.result)
    throw Error("Draft-only, missing, or unpublished reference records.");
  validateStudy(real, study, state.workspaceId);
  const situation = fixed(real.cases, study.input.caseRef);
  const spec = fixed(real.specs, job.spec);
  const solution = fixed(real.solutions, job.result);
  if (
    !situation ||
    situation.board.length !== 3 ||
    situation.pot <= 0 ||
    !spec ||
    !same(spec.situation, situation.ref) ||
    !solution ||
    !same(spec.ref, solution.spec) ||
    !same(study.input.view.solution, solution.ref) ||
    solution.ref.contentHash !== source.solutionHash ||
    job.status !== "completed" ||
    solution.execution !== "completed" ||
    solution.availability !== "available" ||
    solution.quality !== "target-met" ||
    !Number.isFinite(solution.nashConvBb) ||
    solution.nashConvBb < 0 ||
    solution.nashConvBb / (situation.pot / 100) > 0.005
  )
    throw Error("Reference failed exact identity or 0.5% total NashConv gate.");
  const load = await service.executeAsync("real_solution_load", {
    workspaceId: state.workspaceId,
    expectedRevision: state.revision,
    requestId: randomUUID(),
    solutionId: solution.ref.id,
  });
  if (!load.ok)
    throw Error(`Reference native load failed: ${load.code} · ${load.message}`);
  if (!same((load.data as RealSolution).ref, solution.ref))
    throw Error("Reference native artifact disagrees with the manifest.");
  return {
    studyId: study.id,
    name: study.name,
    ref: solution.ref,
    totalNashConvPotFraction: solution.nashConvBb / (situation.pot / 100),
  };
}
