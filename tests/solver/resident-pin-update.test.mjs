import { test } from "node:test";
import assert from "node:assert/strict";
import { residentPinCandidate } from "../../desktop/resident-pin-update.mjs";

const old = { mainlineWorkerSource: "a".repeat(40),
  residentEvaluationSourceSha256: "b".repeat(64),
  storageTargetProtocol: "asksolver-storage-target/1",
  reviewedOptions: { storageTargets: ["full", "standard", "compact"] } };
const revision = "c".repeat(40), digest = "d".repeat(64);
const files = ["study/stream.py", "study/policy_codec.hpp", "cuda/worker/worker.py",
  "study/frozen_source.py", "study/storage_target.py", "study/cpu_frozen.py",
  "cuda/worker/packed_native.py"].map(path => ({ path }));
test("replacing source identity preserves verified resident storage capabilities", () => {
  const candidate = residentPinCandidate(old, revision, digest, files);
  assert.deepEqual(candidate, {...old, mainlineWorkerSource: revision,
    residentEvaluationSourceSha256: digest});
  assert.equal(old.mainlineWorkerSource, "a".repeat(40));
  assert.equal(old.residentEvaluationSourceSha256, "b".repeat(64));
});
test("incomplete new source cannot silently remove the native storage annex", () => {
  assert.throws(() => residentPinCandidate(old, revision, digest,
    files.filter(x => x.path !== "cuda/worker/packed_native.py")), /Incomplete Solver sources/);
  assert.throws(() => residentPinCandidate({...old, storageTargetProtocol: "unknown"},
    revision, digest, files), /Unreviewed resident storage protocol/);
  assert.throws(() => residentPinCandidate(old, "main", digest, files), /Invalid resident pin/);
  assert.throws(() => residentPinCandidate(old, revision, "", files), /Invalid resident pin/);
});
test("a legacy pin is not silently upgraded to native storage support", () => {
  const {storageTargetProtocol, ...legacy} = old;
  const candidate = residentPinCandidate(legacy, revision, digest, files.slice(0,3));
  assert.equal(candidate.storageTargetProtocol, undefined);
});
