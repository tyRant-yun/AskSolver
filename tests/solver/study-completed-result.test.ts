import assert from "node:assert/strict";
import test from "node:test";
import { completedStudyResult } from "../../runtime/analysis/study-catalog.ts";
import { realContract } from "../../src/modules/analysis/real-domain.ts";
import type { Ref } from "../../src/modules/analysis/domain.ts";
import type {
  RealCase,
  RealJob,
  RealSolution,
  RealSpec,
  RealState,
} from "../../src/modules/analysis/real-domain.ts";

test("standalone study selects latest exact finished job, independent of state key order", () => {
  function ref(id: string, version = 1): Ref {
    return { id, version, contentHash: id + "-" + version, kind: "test" };
  }
  const c1 = ref("case", 1);
  const c2 = ref("case", 2);
  const make = (
    id: string,
    at: string,
    situation: Ref,
    status: RealJob["status"],
    quality: RealSolution["quality"] = "target-met",
  ) => {
    const spec = { ref: ref("spec-" + id), situation } as RealSpec;
    const sol = {
      ref: ref("solution-" + id),
      spec: spec.ref,
      execution: "completed",
      availability: "available",
      quality,
    } as RealSolution;
    const job = {
      ref: ref(id),
      spec: spec.ref,
      result: status === "completed" ? sol.ref : undefined,
      status,
      events: [{ status: "queued", at: "2026-12-10T04:30:" + at + ".000Z" }],
    } as RealJob;
    return { spec, sol, job };
  };
  const older = make("z-older", "10", c1, "completed");
  const newer = make("a-newer", "12", c1, "completed");
  const otherVersion = make("latest-foreign", "15", c2, "completed");
  const active = make("new-active", "18", c1, "running");
  const preview = make("budget", "20", c1, "completed", "budget-exhausted");
  const state = (...cases: (typeof older)[]) =>
    ({
      contract: realContract,
      cases: {
        "case@1": { ref: c1 } as RealCase,
        case: { ref: c2 } as RealCase,
      },
      jobs: Object.fromEntries(cases.map(({ job }) => [job.ref.id, job])),
      specs: Object.fromEntries(cases.map(({ spec }) => [spec.ref.id, spec])),
      solutions: Object.fromEntries(cases.map(({ sol }) => [sol.ref.id, sol])),
    }) as RealState;
  assert.equal(
    completedStudyResult(state(newer, otherVersion, older), c1)?.ref.id,
    newer.sol.ref.id,
  );
  assert.equal(completedStudyResult(state(newer, active), c1), undefined);
  assert.equal(completedStudyResult(state(newer, preview), c1), undefined);
  assert.equal(
    completedStudyResult(state(newer, preview), c1, preview.job.ref.id)
      ?.quality,
    "budget-exhausted",
  );
  assert.equal(
    completedStudyResult(
      state(newer, otherVersion),
      c1,
      otherVersion.job.ref.id,
    ),
    undefined,
  );
  assert.equal(
    completedStudyResult(state(newer), { ...c1, contentHash: "bogus" }),
    undefined,
  );
});
