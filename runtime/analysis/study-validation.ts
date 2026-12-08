import { restoreStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import {
  studyRecordSchema,
  type StudyRecord,
} from "../../src/modules/analysis/study-library.ts";
import type { RealState } from "../../src/modules/analysis/real-domain.ts";
import type { Ref } from "../../src/modules/analysis/domain.ts";
import { hash } from "../store.ts";
import { usesTypedPath } from "../../contracts/solver/model-capabilities.ts";

export function validateStudy(
  state: RealState,
  study: StudyRecord,
  workspaceId: string,
) {
  studyRecordSchema.parse(study);
  if (
    study.workspaceId !== workspaceId ||
    Buffer.byteLength(JSON.stringify(study)) > 110000
  )
    throw Error("独立研究工作区或容量不正确");
  const fixed = <T extends { ref: Ref }>(
    values: Record<string, T>,
    r: Ref,
  ): T => {
    const value = values[`${r.id}@${r.version}`] ?? values[r.id];
    if (!value || hash(value.ref) !== hash(r))
      throw Error("独立研究固定引用缺失或损坏");
    return value;
  };
  const { input } = study;
  restoreStudyDraft(input.draft);
  if (input.caseRef) fixed(state.cases, input.caseRef);
  if (study.copiedFrom) fixed(state.solutions, study.copiedFrom);
  if (input.view) {
    const solution = fixed(state.solutions, input.view.solution);
    const spec = fixed(state.specs, solution.spec);
    if (!input.caseRef || hash(spec.situation) !== hash(input.caseRef))
      throw Error("独立研究解与输入不匹配");
    if (
      usesTypedPath(solution.queryModel)
        ? input.view.path.length
        : input.view.turnPath.length
    )
      throw Error("独立研究路径与型号不匹配");
  }
  if (input.jobId) {
    const job = state.jobs[input.jobId];
    if (
      !job ||
      !input.caseRef ||
      hash(fixed(state.specs, job.spec).situation) !== hash(input.caseRef)
    )
      throw Error("独立研究作业与输入不匹配");
  }
}
