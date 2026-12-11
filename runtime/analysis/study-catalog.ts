import { existsSync } from "node:fs";
import { join } from "node:path";
import type {
  RealJob,
  RealState,
} from "../../src/modules/analysis/real-domain.ts";
import type { RuntimeState, Ref } from "../../src/modules/analysis/domain.ts";
import type {
  StudyRecord,
  StudyCatalogEntry,
} from "../../src/modules/analysis/study-library.ts";
import { caseTreeHash } from "./model.ts";

const sameRef = (a: Ref, b: Ref) =>
  a.id === b.id && a.version === b.version && a.contentHash === b.contentHash;

const fixed = <T extends { ref: Ref }>(
  values: Record<string, T>,
  ref?: Ref,
) => {
  if (!ref) return;
  const value = values[`${ref.id}@${ref.version}`] ?? values[ref.id];
  return value && sameRef(value.ref, ref) ? value : undefined;
};

/** Latest exact case job only. Never cross a case revision, job or saved view. */
export function completedStudyResult(
  real: RealState,
  caseRef: Ref,
  jobId?: string,
) {
  if (!fixed(real.cases, caseRef)) return;
  const exactJob = (job: RealJob) => {
    const spec = fixed(real.specs, job.spec);
    return spec && sameRef(spec.situation, caseRef);
  };
  const submittedAt = (job: RealJob) =>
    job.events.find((event) => event.status === "queued")?.at ??
    job.events[0]?.at ??
    "";
  const job = jobId
    ? real.jobs[jobId]
    : Object.values(real.jobs)
        .filter(exactJob)
        .sort(
          (a, b) =>
            submittedAt(b).localeCompare(submittedAt(a)) ||
            Number(a.status === "completed") -
              Number(b.status === "completed") ||
            a.ref.id.localeCompare(b.ref.id),
        )[0];
  if (!job || !exactJob(job) || job.status !== "completed") return;
  const solution = fixed(real.solutions, job.result);
  if (
    !solution ||
    !sameRef(solution.spec, job.spec) ||
    solution.execution !== "completed" ||
    solution.availability !== "available" ||
    (!jobId && solution.quality !== "target-met")
  )
    return;
  return solution;
}

/** References are the authority; catalog descriptions are derived, never another source of input facts. */
export function describeStudy(
  state: RuntimeState,
  real: RealState,
  study: StudyRecord,
  directory: string,
): StudyCatalogEntry {
  const c = fixed(real.cases, study.input.caseRef);
  const solution = study.input.view
    ? fixed(real.solutions, study.input.view.solution)
    : c && (study.input.jobId || !study.copiedFrom)
      ? completedStudyResult(real, c.ref, study.input.jobId)
      : undefined;
  const spec = fixed(real.specs, solution?.spec);
  const native = fixed(state.artifacts, solution?.native);
  const missing =
    solution && (!native || !existsSync(join(directory, "blobs", native.hash)));
  return {
    id: study.id,
    name: study.name,
    version: study.version,
    updated: study.updated,
    status: missing
      ? "missing-artifact"
      : solution
        ? "solution"
        : study.input.jobId
          ? "job"
          : "draft",
    catalog: {
      rules: "HU NLHE",
      positions: ["OOP", "IP"],
      rake: "none",
      board: c?.board,
      pot: c?.pot,
      stack: c?.stack,
      ranges: c?.ranges,
      treeHash: c ? caseTreeHash(c) : undefined,
      inputHash: spec?.inputHash,
      engineCommit: solution?.engineCommit,
      queryModel: solution?.queryModel,
      quality: solution?.quality ?? "not-computed",
      coverage: solution?.coverage ?? "input-only",
      missing: missing
        ? ["原生制品文件缺失，请恢复原备份"]
        : solution
          ? ["仅给定范围及声明树；离树分支未覆盖"]
          : ["尚无与当前输入匹配的固定解"],
      solution: solution?.ref,
      copiedFrom: study.copiedFrom,
    },
  };
}
