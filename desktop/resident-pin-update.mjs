// A pin update binds only the newly audited source identity. Never silently
// remove a capability/protocol reviewed by the previous storage gate.
const revisionPattern = /^[a-f0-9]{40}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const matches = (pattern, value) => typeof value === "string" && pattern.test(value);
export function residentPinCandidate(current, revision, digest, files) {
  if (!current || typeof current !== "object" || Array.isArray(current) ||
      !matches(revisionPattern, current.mainlineWorkerSource) ||
      !matches(digestPattern, current.residentEvaluationSourceSha256) ||
      !matches(revisionPattern, revision) || !matches(digestPattern, digest))
    throw Error("Invalid resident pin identity");
  const required = ["study/stream.py", "study/policy_codec.hpp", "cuda/worker/worker.py"];
  if (current.storageTargetProtocol !== undefined) {
    if (current.storageTargetProtocol !== "asksolver-storage-target/1")
      throw Error("Unreviewed resident storage protocol");
    required.push("study/frozen_source.py", "study/storage_target.py",
      "study/cpu_frozen.py", "cuda/worker/packed_native.py");
  }
  if (!required.every((path) => files.some((file) => file.path === path)))
    throw Error("Incomplete Solver sources for existing resident capabilities");
  return { ...current, mainlineWorkerSource: revision,
    residentEvaluationSourceSha256: digest };
}
