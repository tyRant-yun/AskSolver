import test from "node:test";
import assert from "node:assert/strict";
import { residentResearchFocus } from "../../src/modules/analysis/resident-research-focus.ts";
import { researchFocus } from "../../contracts/research.ts";

const session = { id: "fixture-session", manifest: "a".repeat(64) };
const verified = {
  ...session,
  evaluation: { studyDigest: "b".repeat(64) },
  evaluationState: "ready" as const,
};
const path = [
  { kind: "action" as const, index: 2 },
  { kind: "deal" as const, card: "Jh" },
  { kind: "action" as const, index: 0 },
];
test("published focus uses the Full receipt, physical cards, viewed seat and confirmed hand, not RLP id", () => {
  const result = residentResearchFocus(session, verified, path, 1, false, "77");
  assert.deepEqual(researchFocus.parse({ ...result, panel: "strategy" }), {
    studyId: verified.evaluation.studyDigest,
    path: [2, "Jh", 0],
    seat: 1,
    hand: "77",
    panel: "strategy",
  });
  assert.deepEqual(residentResearchFocus(session, verified, [], 0, false), {
    studyId: verified.evaluation.studyDigest,
    path: [],
    seat: 0,
  });
});
test("never promote another solution, raw/live EV, incomplete or malformed evaluations to AI context", () => {
  for (const view of [
    undefined,
    { ...verified, id: "previous" },
    { ...verified, manifest: "c".repeat(64) },
    { ...verified, evaluationState: "invalid" as const },
    { ...verified, evaluation: undefined },
    { ...verified, evaluation: { studyDigest: undefined } },
    { ...verified, evaluation: { studyDigest: "not-a-study" } },
  ]) {
    assert.equal(
      residentResearchFocus(session, view, path, 0, false),
      undefined,
    );
  }
  assert.equal(
    residentResearchFocus(session, verified, path, 0, true),
    undefined,
  );
});
