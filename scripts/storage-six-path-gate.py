"""Fail-closed batch acceptance for six real storage save/reopen routes.

This is a test-only evidence consumer. It never trains, mutates a study, starts
CUDA, publishes a catalog, or creates a receipt. A successful *frozen-source*
batch is not evidence that fresh GPU training/D2H or a wide tree was exercised.
Shared Core FrozenPolicySource and authenticated S3 readers are authoritative.
"""
import argparse
from hashlib import file_digest
import json
import math
from pathlib import Path
import re
import subprocess
import sys

SCHEMA = "asksolver-storage-batch/1"
ROUTE_SCHEMA = "asksolver-storage-route/1"
MODES = {
    "full": ("s3-valued-full/1", "physical", "raw-average-fp32"),
    "standard": ("s3-valued-standard/1", "physical-3", "river-positive-simplex/1"),
    "compact": ("s3-valued-compact/1", "physical-2", "river-positive-simplex/2"),
}
KEYS = {(b, m) for b in ("cpu", "gpu") for m in MODES}
# Current Core study/S3.md; stricter than generic UX display tolerances.
ERROR_LIMITS = {
    "full": dict(strategy=0, normalization=1e-6, eq=0, evBb=0, actionEvBb=0, rootEvBb=0, nashConvBb=0),
    "standard": dict(strategy=1e-6, normalization=1e-6, eq=1e-5, evBb=.0005, actionEvBb=.0005, rootEvBb=1e-5, nashConvBb=1e-5),
    "compact": dict(strategy=1e-4, normalization=1e-6, eq=1e-4, evBb=.001, actionEvBb=.001, rootEvBb=1e-4, nashConvBb=1e-4),
}
STAGES = ("source-auth-map", "raw-replay", "decoded-replay", "residual", "codec-write", "flush-publish",
          "byte-verify", "catalog", "first-strategy", "first-ev")
FAULTS = {"cancel-save", "corrupt-unread-block", "restart-recovery", "source-mismatch", "budget-admission", "writer-failure"}
HEX = re.compile(r"[0-9a-f]{64}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
MAX_JSON_BYTES = 8 * 1024 * 1024


def require(condition, label):
    if not condition:
        raise ValueError(label)


def sha(value):
    return isinstance(value, str) and bool(HEX.fullmatch(value))


def number(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def positive_int(value):
    return type(value) is int and value > 0


def true(value):
    return value is True


def false(value):
    return value is False


def exact_keys(obj, expected, label):
    require(isinstance(obj, dict) and set(obj) == set(expected), label)


def read_json(path):
    require(path.stat().st_size <= MAX_JSON_BYTES, "oversized receipt")
    def unique(rows):
        result = dict(rows)
        require(len(result) == len(rows), "duplicate JSON property")
        return result
    def invalid(_):
        raise ValueError("nonfinite JSON number")
    with path.open("r", encoding="utf-8") as stream:
        return json.load(stream, object_pairs_hook=unique, parse_constant=invalid)


class Evidence:
    """Resolve only bounded, ordinary files under this batch, once per digest."""
    def __init__(self, root, max_bytes):
        self.root = Path(root).resolve(strict=True)
        require(self.root.is_dir(), "evidence root")
        self.limit = max_bytes
        self.cache = {}

    def resolve(self, item):
        exact_keys(item, {"file", "sha256", "bytes"}, "artifact shape")
        rel = item["file"]
        require(isinstance(rel, str) and rel and "\\" not in rel and ":" not in rel and not Path(rel).is_absolute()
                and all(part not in ("", ".", "..") for part in rel.split("/")), "unsafe evidence path")
        require(sha(item["sha256"]) and positive_int(item["bytes"]), "artifact pin")
        path = self.root
        for part in rel.split("/"):
            path = path / part
            require(not path.is_symlink(), "symlink evidence")
        require(path.is_file() and path.resolve().is_relative_to(self.root), "missing artifact")
        require(path.stat().st_size == item["bytes"] <= self.limit, "artifact size/budget")
        old = self.cache.get(path)
        if old is None:
            before = path.stat()
            with path.open("rb") as fd:
                actual = file_digest(fd, "sha256").hexdigest()
            after = path.stat()
            require((before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns) ==
                    (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns), "artifact changed while hashing")
            self.cache[path] = (actual, after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns)
        else:
            st = path.stat()
            require((st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns) == old[1:], "artifact changed during batch")
        require(self.cache[path][0] == item["sha256"], "artifact SHA-256 mismatch")
        return path

    def json(self, item):
        return read_json(self.resolve(item))


def validate_source(row, evidence, digest_receipt, canonical_sha):
    exact_keys(row, {"descriptor", "sourceQuality", "rawFiles", "origin"}, "source evidence shape")
    require(row["origin"] in ("controlled-frozen-fixture", "authenticated-existing-frozen"), "source origin")
    descriptor = evidence.json(row["descriptor"])
    require(descriptor.get("format") == "asksolver-frozen-policy-source/1", "source format")
    pin = digest_receipt(descriptor)  # calls authoritative candidate Core validation
    require(sha(pin), "invalid canonical source pin")
    quality = evidence.json(row["sourceQuality"])
    require(isinstance(quality, dict) and canonical_sha(quality) == descriptor.get("sourceQualitySha256"), "source quality file not bound")
    raw = row["rawFiles"]
    require(isinstance(raw, list) and raw, "missing actual frozen input files")
    require(len({e["file"] for e in raw}) == len(raw), "duplicate source raw file")
    for item in raw:
        evidence.resolve(item)
    if descriptor.get("backend") == "cpu":
        require(any(item["sha256"] == descriptor.get("artifactSha256") and item["bytes"] == descriptor.get("artifactBytes") for item in raw),
                "CPU raw artifact not bound by descriptor")
        if descriptor.get("encoding") == "physical-average-native/1":
            require(any(item["sha256"] == descriptor.get("mappingSha256") for item in raw), "missing raw CPU descriptor file")
    require(positive_int(descriptor.get("artifactBytes")) and positive_int(descriptor.get("logicalPolicyBytes")), "source sizes")
    # Native/manifest hashes are not generic file hashes. The concrete adapter
    # authenticates interpretation; the batch binds actual raw file content too.
    require(sha(descriptor.get("gameId")) and sha(descriptor.get("sourceQualitySha256")), "source game/quality pin")
    return descriptor, pin, quality


def check_timings(timings, mode):
    require(isinstance(timings, list) and tuple(x.get("stage") for x in timings) == STAGES, "missing/duplicate/out-of-order timings")
    for t in timings:
        stage = t["stage"]
        if t.get("status") == "measured":
            require(number(t.get("seconds")) and isinstance(t.get("method"), str) and bool(t["method"]), "unobserved stage " + stage)
        else:
            require(mode == "full" and stage in ("decoded-replay", "residual") and t.get("status") == "not-applicable"
                    and t.get("seconds") is None and isinstance(t.get("reason"), str) and bool(t["reason"]),
                    "unjustified stage skip " + stage)


def check_faults(rows, source_pin, mode):
    require(isinstance(rows, list) and {r.get("fault") for r in rows} == FAULTS and len(rows) == len(FAULTS), "incomplete failure injection suite")
    for row in rows:
        require(row.get("observedRoute") == "product-save" and row.get("frozenSourceSha256") == source_pin
                and row.get("requestedMode") == mode, "fault evidence scope")
        require(true(row.get("sourceRetained")) and false(row.get("retrained")), "fault lost or retrained the source")
        require(type(row.get("catalogBefore")) is int and type(row.get("catalogAfterFailure")) is int and
                0 <= row["catalogBefore"] == row["catalogAfterFailure"], "failed explicit verification/candidate reached catalog")
        require(row.get("terminal") in ("cancelled", "failed", "blocked") and type(row.get("partialAfter")) is int
                and row["partialAfter"] == 0, "fault cleanup/terminal")
        if row["fault"] == "cancel-save":
            require(row.get("observedStage") == "saving" and row["terminal"] == "cancelled", "not an actual save-phase cancel")
        elif row["fault"] == "corrupt-unread-block":
            # A normal freshly written indexed archive need not sweep all river
            # blocks twice. Its grade MUST be indexed only, corrupted access
            # must fail, and explicit full verification must reject publication.
            require(row.get("observedStage") == "before-catalog" and row["terminal"] == "failed"
                    and row.get("corruptedBlock") == "unread-river" and false(row.get("integrityVerified"))
                    and row.get("defaultGrade") == "writer-index" and true(row.get("defaultReadRejected"))
                    and true(row.get("explicitFullRejected")),
                    "unread river corruption/default grade/full verification contract")
        elif row["fault"] == "restart-recovery":
            require(true(row.get("freshProcess")) and row.get("recoveredSourceSha256") == source_pin
                    and true(row.get("recoveredArchiveOpened")) and true(row.get("recoveredArchiveByteVerified")),
                    "unproven frozen-source restart recovery")
        elif row["fault"] == "budget-admission":
            require(row["terminal"] == "blocked" and false(row.get("encoderStarted")), "budget refusal started encoding")


def check_readback(rows, archive_sha, game_id):
    require(isinstance(rows, list) and [len(r.get("board", [])) for r in rows] == [3, 4, 5], "root/turn/river readback missing")
    for row in rows:
        require(row.get("archiveManifestSha256") == archive_sha and row.get("gameId") == game_id and
                true(row.get("freshReader")) and row.get("kind") == "decision" and row.get("actions"), "wrong readback identity")
        require(isinstance(row.get("path"), list) and isinstance(row.get("summary"), dict) and isinstance(row.get("page"), dict), "readback actual responses missing")
        require(row["summary"].get("board") == row["board"] and row["summary"].get("actions") == row["actions"], "readback response differs")
        require(row.get("seat") in (0, 1) and type(row.get("seat")) is int, "readback seat")


def check_oracle(report, mode, source_pin, manifest, block_count, physical_policy_sha):
    require(report.get("source") == "independent-fixed-policy-oracle" and report.get("frozenSourceSha256") == source_pin
            and report.get("archiveManifestSha256") == manifest and report.get("scope") == "complete-blocks-sampled-values", "oracle scope/identity")
    require(true(report.get("archivedSourceTripleVerified")) and
            report.get("archivedPhysicalPolicySha256") == physical_policy_sha and
            type(report.get("missingArchivedBindingFieldsRejected")) is int and
            report["missingArchivedBindingFieldsRejected"] == 3, "oracle actual archived provenance binding/negative proof missing")
    require(positive_int(block_count) and type(report.get("authenticatedBlocks")) is int
            and report["authenticatedBlocks"] == block_count and type(report.get("semanticBlocks")) is int
            and report["semanticBlocks"] == block_count, "oracle block coverage")
    require(positive_int(report.get("physicalRowsCompared")) and positive_int(report.get("rowsCompared"))
            and positive_int(report.get("actionsCompared")) and type(report.get("supportMismatches")) is int
            and report["supportMismatches"] == 0 and type(report.get("identityMismatches")) is int
            and report["identityMismatches"] == 0, "oracle incomplete/support mismatch")
    paths = report.get("sampledPaths")
    require(isinstance(paths, list) and all(isinstance(p, list) for p in paths) and [] in paths
            and any(len(p) >= 3 and isinstance(p[2], str) for p in paths)
            and any(len(p) >= 6 and isinstance(p[5], str) for p in paths), "oracle root/turn/river sample missing")
    # Exhaustive codec/source comparison is a separate gate from a separately
    # implemented arithmetic oracle. Full's raw FP32 preservation can be exact;
    # a separately ordered FP64 mathematical calculation need not be bit-identical.
    codec = report.get("codecMaximumError")
    require(isinstance(codec, dict) and set(ERROR_LIMITS[mode]) <= set(codec), "missing existing profile codec error evidence")
    for key, limit in ERROR_LIMITS[mode].items():
        require(number(codec[key]) and codec[key] <= limit, "profile codec error exceeds existing S3 contract: " + key)
    require(true(report.get("frontPolicyExact")) and (mode != "full" or true(report.get("rawPolicyExact"))),
            "lossless raw/front strategy identity missing")
    actual = report.get("maximumError")
    math_limits = dict(strategy=.001, normalization=1e-6, eq=.001, evBb=.01,
                       actionEvBb=.01, rootEvBb=.01, nashConvBb=.01)
    require(isinstance(actual, dict) and set(math_limits) <= set(actual), "missing sampled independent arithmetic evidence")
    for key, limit in math_limits.items():
        require(number(actual[key]) and actual[key] <= limit, "independent arithmetic tolerance exceeded: " + key)
    display = report.get("display", {})
    require(display.get("reachDefinition") == "joint-mass" and number(display.get("nearZeroJointMassThreshold")) and
            positive_int(display.get("reachableRows")) and type(display.get("nearZeroRows")) is int and display["nearZeroRows"] >= 0 and
            type(display.get("blockedOrAbsentRows")) is int and display["blockedOrAbsentRows"] >= 0,
            "display coverage/near-zero reach missing")
    require(display["reachableRows"] + display["nearZeroRows"] + display["blockedOrAbsentRows"] == report["rowsCompared"],
            "display coverage does not partition compared rows")
    for k, limit in (("evBb", .01), ("actionEvBb", .01), ("frequency", .001), ("eq", .001)):
        require(number(display.get(k)) and display[k] <= limit, "observable EV/frequency tolerance exceeded: " + k)


def validate_batch(batch, evidence, product, core, digest_receipt, read_archive, canonical_sha, verify_target):
    require(batch.get("schema") == SCHEMA and batch.get("scope") == "frozen-product" and batch.get("candidate") ==
            {"productCommit": product, "coreCommit": core}, "batch exact source identity/scope")
    require(COMMIT.fullmatch(product) and COMMIT.fullmatch(core) and isinstance(batch.get("batchId"), str) and batch["batchId"], "candidate commit/batch id")
    stage = evidence.json(batch["runtimeStage"])
    require(stage.get("schema") == "asksolver-storage-stage/1" and stage.get("productCommit") == product and
            stage.get("coreCommit") == core and isinstance(stage.get("platform"), str) and bool(stage["platform"]),
            "actual staged runtime identity")
    exact_keys(stage.get("engines"), {"cpu", "gpu"}, "two staged engine proofs")
    for backend, engine in stage["engines"].items():
        require(engine.get("sourceCommit") == core and sha(engine.get("producerBuildSha256")) and
                sha(engine.get("sourceBuildSha256")) and sha(engine.get("studySourceSha256")) and
                set(engine.get("supportedProfiles", [])) >= {p[0] for p in MODES.values()} and
                true(engine.get("abiProbePassed")) and true(engine.get("sourceManifestVerified")), "staged runtime pin/capability/ABI")
        require(isinstance(engine.get("artifacts"), list) and engine["artifacts"], "missing staged engine artifact evidence")
        for artifact in engine["artifacts"]: evidence.resolve(artifact)
    exact_keys(batch.get("sources"), {"cpu", "gpu"}, "two frozen source descriptors")
    sources = {backend: validate_source(row, evidence, digest_receipt, canonical_sha) for backend, row in batch["sources"].items()}
    require(sources["cpu"][1] != sources["gpu"][1], "two backend sources must not collapse")
    # CPU source receipts identify the stage candidate manifest, while the
    # native capability/dispatch pins the executable. GPU native typically
    # binds the same worker inventory in both positions. Both are checked,
    # never compared as interchangeable hashes. Cross-pin source migration
    # requires a separate authenticated compatibility gate, not this batch.
    for backend, (descriptor, _, _) in sources.items():
        require(descriptor.get("sourceCommit") == core and
                descriptor.get("buildSha256") == stage["engines"][backend]["sourceBuildSha256"],
                "frozen source producing build mismatch")
    routes = batch.get("routes")
    require(isinstance(routes, list) and len(routes) == 6, "all six production-mode routes required")
    observed, jobs, physical = set(), set(), {}
    summary = []
    for entry in routes:
        exact_keys(entry, {"backend", "mode", "route", "archive", "readback", "oracle", "faults", "limits"}, "route evidence references")
        key = (entry["backend"], entry["mode"])
        require(key in KEYS and key not in observed, "unknown/duplicate route")
        observed.add(key)
        backend, mode = key
        profile, layout, encoding = MODES[mode]
        source, source_pin, source_quality = sources[backend]
        require(source.get("backend") == backend and source.get("encoding") in
                (("physical-average/2", "physical-average-native/1") if backend == "cpu" else
                 ("resident-policy/1", "research-gpu-packed-native/1")), "source backend/encoding mismatch")
        r = evidence.json(entry["route"])
        require(r.get("schema") == ROUTE_SCHEMA and r.get("status") == "succeeded" and r.get("backend") == backend and
                r.get("productCommit") == product and r.get("coreCommit") == core and r.get("requestedMode") == mode and
                r.get("actualMode") == mode and r.get("targetProfile") == profile, "actual route/profile substitution or failure")
        require(r.get("frozenSourceSha256") == source_pin and r.get("gameId") == source["gameId"], "route consumed wrong frozen game/source")
        policy = r.get("physicalPolicySha256")
        require(sha(policy) and (source.get("policySha256") is None or policy == source["policySha256"]), "missing/mismatching consumed physical policy")
        require(physical.setdefault(backend, policy) == policy, "different physical policy between modes")
        consumed = r.get("logicalPolicyBytesConsumed")
        intent, target = r.get("targetIntent"), r.get("targetWitness")
        require(intent == {"profile": profile, "audit": "writer-and-index", "qualityAudit": False}, "default target intent changed")
        # Use the shared Core semantic contract, do not infer target mode from labels.
        verify_target(intent, target, source, start_street="flop", consumed_policy_sha256=policy,
                      consumed_policy_bytes=consumed, release_gate=False)
        require(target["verification"]["byteScope"] == "writer-index", "fresh target witness overstates byte verification")
        job = r.get("jobId")
        require(isinstance(job, str) and job and job not in jobs, "duplicate/missing actual job identity")
        jobs.add(job)
        dispatch = r.get("dispatch", {})
        endpoint = "/api/compact" if backend == "cpu" else "/api/analysis/resident-flop"
        require(dispatch.get("entry") == endpoint and isinstance(dispatch.get("producer"), str) and dispatch["producer"] and
                true(dispatch.get("productionPath")) and dispatch.get("mode") == mode and false(dispatch.get("trainingStarted")) and
                dispatch.get("producerBuildSha256") == stage["engines"][backend]["producerBuildSha256"], "not the actual staged frozen-source Product route")
        req, resp = dispatch.get("request", {}), dispatch.get("response", {})
        require(req.get("mode") == mode and req.get("targetIntent") == intent and
                resp.get("status") == 200 and resp.get("jobId") == job and resp.get("archiveManifestSha256") == r.get("archiveManifestSha256"),
                "missing observed HTTP request/response binding")
        verify = r.get("verification", {})
        require(true(verify.get("sourceComplete")) and verify.get("byteReadback") == "writer-index" and true(verify.get("rootSemantic")) and
                verify.get("qualityBasis") == source.get("qualityBasis") and type(verify.get("qualityTargetMet")) in (bool, type(None)) and
                false(verify.get("independentNumericAudit")), "unqualified or overstated fresh archive/source/quality verification")
        if batch["sources"][backend]["origin"] == "controlled-frozen-fixture":
            require(source.get("sourceCommit") == core, "controlled fixture produced by wrong Core")
        if source.get("qualityBasis") in ("gpu-checkpoint-not-evaluated", "not-evaluated"):
            require(verify.get("qualityTargetMet") is None, "invented target quality for unevaluated source")
        if "targetMet" in source_quality:
            require(verify.get("qualityTargetMet") == source_quality["targetMet"], "source target quality changed")
        inventory = r.get("inventory", {})
        require(type(inventory.get("durableIntermediateRlpBytes")) is int and inventory["durableIntermediateRlpBytes"] == 0 and
                type(inventory.get("partialAfter")) is int and inventory["partialAfter"] == 0, "durable intermediate RLP/partial on normal S3 path")
        manifest_sha = r.get("archiveManifestSha256")
        require(sha(manifest_sha), "missing archive manifest")
        catalog = r.get("catalog", {})
        require(true(catalog.get("published")) and catalog.get("studyId") == manifest_sha and catalog.get("mode") == mode and
                catalog.get("integrity") == "writer-index", "catalog publication identity/fresh indexed grade (not whole verified)")
        limits = entry["limits"]
        exact_keys(limits, {"maxSaveSeconds", "maxTempBytes", "maxRssBytes"}, "explicit pre-agreed route budget")
        require(all(number(v) and v > 0 for v in limits.values()), "invalid limits")
        perf = r.get("performance", {})
        require(number(perf.get("saveSeconds")) and perf["saveSeconds"] <= limits["maxSaveSeconds"] and
                positive_int(perf.get("sampledTempPeakBytes")) and perf["sampledTempPeakBytes"] <= limits["maxTempBytes"] and
                positive_int(perf.get("sampledPeakRssBytes")) and perf["sampledPeakRssBytes"] <= limits["maxRssBytes"] and
                positive_int(perf.get("resourceSamples")) and false(perf.get("limitsExceeded")), "unobserved/exceeded route budget")
        counters = perf.get("defaultPasses", {})
        require(type(counters.get("independentFp64Audit")) is int and counters["independentFp64Audit"] == 0 and
                type(counters.get("fullByteReadback")) is int and counters["fullByteReadback"] == 0,
                "redundant default independent numeric audit or full-byte sweep")
        check_timings(perf.get("stages"), mode)
        readback = evidence.json(entry["readback"])
        require(readback.get("jobId") == job, "wrong readback job")
        rows = readback.get("rows")
        check_readback(rows, manifest_sha, source["gameId"])
        path = evidence.resolve(entry["archive"])
        require(perf["sampledTempPeakBytes"] >= path.stat().st_size and perf.get("archiveBytes") == path.stat().st_size, "output/peak accounting")
        manifest = read_archive(path, manifest_sha, rows)  # authenticates every on-disk block and fresh query responses
        # Only the independent lab verification above can upgrade this separate
        # lab witness to full-readback. This never changes the shipped record.
        lab_witness = dict(target, verification=dict(target["verification"], byteScope="full-readback"))
        verify_target(intent, lab_witness, source, start_street="flop", consumed_policy_sha256=policy,
                      consumed_policy_bytes=consumed, release_gate=True)
        require(manifest.get("layout") == layout and manifest.get("storageMode") == mode and
                manifest.get("meta", {}).get("strategyEncoding") == encoding, "actual archive layout/encoding mismatch")
        meta = manifest["meta"]
        require(meta.get("gameId") == source["gameId"] and meta.get("provenance", {}).get("frozenSource") == source and
                meta["provenance"].get("frozenSourceSha256") == source_pin, "archive provenance not bound to frozen source")
        require(meta["provenance"].get("physicalPolicySha256") == policy,
                "archive physical policy pin mismatch")
        check_oracle(evidence.json(entry["oracle"]), mode, source_pin, manifest_sha, len(manifest["blocks"]), policy)
        check_faults(evidence.json(entry["faults"]), source_pin, mode)
        summary.append(dict(backend=backend,mode=mode,manifestSha256=manifest_sha,archiveBytes=path.stat().st_size,
                            saveSeconds=perf["saveSeconds"],peakTempBytes=perf["sampledTempPeakBytes"],peakRssBytes=perf["sampledPeakRssBytes"]))
    require(observed == KEYS, "six-path batch incomplete")
    return dict(outcome="frozen-product-six-path-pass", acceptanceByteReadback="full-independent-lab-only", productCommit=product, coreCommit=core, batchId=batch["batchId"], routes=summary,
                excludes=["fresh CPU/GPU training", "live GPU transfer", "wide-tree latency or capacity", "changed production defaults"])


def git_identity(path):
    def call(*args): return subprocess.check_output(["git", "-C", str(path), *args], text=True, timeout=10).strip()
    require(not call("status", "--porcelain", "--untracked-files=no"), "dirty candidate checkout")
    return call("rev-parse", "HEAD")


def core_reader(core):
    sys.path.insert(0, str(core))
    from study.capacity import directory
    from study.store import open_study
    from study.frozen_source import receipt_sha256, canonical_sha
    from study.storage_target import verify_target_facets
    def read_archive(path, manifest_sha, rows):
        with path.open("rb") as fp:
            manifest, _, _ = directory(fp, manifest_sha)
        # This is deliberately an independent acceptance read, not a second
        # semantic replay on normal product save. All unread blocks are hashed.
        with open_study(path, manifest_sha) as db:
            require(db.verify(), "independent full byte verification failed")
        for row in rows:
            with open_study(path, manifest_sha) as db:
                actual = db.summary(row["path"])
                for field in ("board", "kind", "actions", "actor", "path", "gameId", "frequencies", "ev", "eq"):
                    require(field in row["summary"] and actual.get(field) == row["summary"][field], "fresh Core vs Product readback differs: " + field)
                page = db.page(row["path"], row["seat"], row["page"].get("start", 0))
                require(page.get("rows") == row["page"].get("rows") and page.get("total") == row["page"].get("total"), "fresh Core vs Product combo rows differ")
        return manifest
    return receipt_sha256, read_archive, canonical_sha, verify_target_facets


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("batch", type=Path, help="batch.json from the actual Product fixture route runner")
    parser.add_argument("--product", type=Path, required=True)
    parser.add_argument("--core", type=Path, required=True)
    parser.add_argument("--expected-product", required=True)
    parser.add_argument("--expected-core", required=True)
    parser.add_argument("--max-artifact-bytes", type=int, default=128 * 1024 * 1024, help="explicit bounded QA artifact size; no implicit wide run")
    args = parser.parse_args()
    require(positive_int(args.max_artifact_bytes), "artifact budget")
    product, core = args.product.resolve(strict=True), args.core.resolve(strict=True)
    require(git_identity(product) == args.expected_product and git_identity(core) == args.expected_core, "actual checkout pin mismatch")
    digest_receipt, read_archive, canonical_sha, verify_target = core_reader(core)
    proof = validate_batch(read_json(args.batch), Evidence(args.batch.parent, args.max_artifact_bytes),
                           args.expected_product, args.expected_core, digest_receipt, read_archive, canonical_sha, verify_target)
    print(json.dumps(proof, allow_nan=False, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, ImportError) as exc:
        print(f"STORAGE BATCH FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
