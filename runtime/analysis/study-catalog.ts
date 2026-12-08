import { existsSync } from "node:fs";
import { join } from "node:path";
import type { RealState } from "../../src/modules/analysis/real-domain.ts";
import type { RuntimeState, Ref } from "../../src/modules/analysis/domain.ts";
import type {
  StudyRecord,
  StudyCatalogEntry,
} from "../../src/modules/analysis/study-library.ts";
import { caseTreeHash } from "./model.ts";

/** References are the authority; catalog descriptions are derived, never another source of input facts. */
export function describeStudy(
  state: RuntimeState,
  real: RealState,
  study: StudyRecord,
  directory: string,
): StudyCatalogEntry {
  const fixed = <T extends { ref: Ref }>(values: Record<string, T>, r?: Ref) =>
    r ? (values[`${r.id}@${r.version}`] ?? values[r.id]) : undefined;
  const c = fixed(real.cases, study.input.caseRef);
  const solution = fixed(real.solutions, study.input.view?.solution);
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
