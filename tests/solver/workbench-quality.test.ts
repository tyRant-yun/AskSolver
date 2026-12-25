import { test } from "node:test";
import assert from "node:assert/strict";
import { workbenchQuality } from "../../contracts/study-quality.ts";

const receipt = {
  pot: 500,
  halfCbb: 79.371849537,
  targetCbb: 0.5,
  targetMet: false,
  scoreSource: "training",
  stop: "rounds",
};
test("workbench quality uses root pot even when deep node grew", () => {
  assert.deepEqual(workbenchQuality(receipt, 5), {
    state: "unmet",
    actualPct: 15.8743699074,
    targetPct: 0.1,
    basis: "training",
    stop: "rounds",
  });
  assert.deepEqual(workbenchQuality(receipt, 25), { state: "unknown" });
  assert.deepEqual(workbenchQuality(receipt, 5, { targetCbb: 1 }), {
    state: "unknown",
  });
  assert.deepEqual(
    workbenchQuality({ ...receipt, source: "CPU" }, 5, { halfCbb: 1 }),
    { state: "unknown" },
  );
});
test("an actual target met is distinct from successful archive audit", () => {
  assert.equal(
    workbenchQuality({ ...receipt, audited: true }, 5).state,
    "unmet",
  );
  assert.equal(
    workbenchQuality({ ...receipt, halfCbb: 0.35, targetMet: true }, 5).state,
    "met",
  );
  assert.equal(
    workbenchQuality({ ...receipt, targetMet: true }, 5).state,
    "unknown",
  );
});
test("old, untrusted or incomplete evidence never produces a convergence claim", () => {
  for (const r of [
    undefined,
    {},
    { ...receipt, targetMet: undefined },
    { ...receipt, targetCbb: 0 },
    { ...receipt, halfCbb: Infinity },
    { ...receipt, scoreSource: undefined },
    { ...receipt, pot: 499 },
  ]) {
    assert.deepEqual(workbenchQuality(r, 5), { state: "unknown" });
  }
});
test("missing stop evidence is explicit and not inferred from rounds", () => {
  const q = workbenchQuality({ ...receipt, stop: null }, 5);
  assert.equal(q.state, "unmet");
  if (q.state === "unmet") assert.equal(q.stop, "unknown");
});
