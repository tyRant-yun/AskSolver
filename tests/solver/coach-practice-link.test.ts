import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { opponentPracticeUrl } from "../../src/modules/analysis/coach-practice-link.ts";

const study = "a".repeat(64);
const jobId = randomUUID();
const evidence = "b".repeat(64);
const report = {
  version: "node-lock/2" as const,
  mode: "response" as const,
  referenceStudyId: study,
  referenceRoot: [],
  jobId,
  evidenceSha256: evidence,
};
const base = "/play?practiceStudy=" + study;
const expected =
  base + "&experimentJob=" + jobId + "&experimentReceipt=" + evidence;
test("only the active, full-window fixed opponent can be sent for manual practice verification", () => {
  const requests: string[][] = [];
  const open = (...args: string[]) => {
    requests.push(args);
    return expected;
  };
  for (const input of [
    { ...report, mode: "equilibrium" as const },
    { ...report, referenceRoot: [0] },
    { ...report, jobId: jobId + "&seed=111" },
    { ...report, evidenceSha256: "" },
  ]) {
    assert.equal(opponentPracticeUrl(input, study, open), undefined);
  }
  assert.equal(opponentPracticeUrl(report, "d".repeat(64), open), undefined);
  assert.equal(opponentPracticeUrl(report, undefined, open), undefined);
  assert.equal(opponentPracticeUrl(report, study, undefined), undefined);
  assert.deepEqual(requests, []);
  assert.equal(opponentPracticeUrl(report, study, open), expected);
  assert.deepEqual(requests, [[study, jobId, evidence]]);
});

test("a partial, changed or overbroad launcher cannot silently route to another table", () => {
  for (const link of [
    base,
    expected + "&hero=0",
    expected + "&autoDeal=1",
    expected + "&combo=QcAc",
    expected.replace(evidence, study),
    expected.replace(jobId, randomUUID()),
    "https://example.invalid" + expected,
  ])
    assert.equal(
      opponentPracticeUrl(report, study, () => link),
      undefined,
    );
});
