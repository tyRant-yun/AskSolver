"""Bounded frozen-policy benchmark runner and strict evidence gate.

No solver training or checkpoint resumption is implemented here. The source
archive is opened read-only, never copied. The worker writes exactly one
isolated output file; the supervisor owns resource/time/cancel enforcement.
"""
import argparse
from contextlib import contextmanager
import ctypes
from hashlib import sha256
import json
import math
import ntpath
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
from threading import Event, Thread
import time
import uuid

SCHEMA = "asksolver-e2e-perf/1"
STAGES = (
    "plan", "train", "check", "freeze", "transfer", "save", "verify",
    "open-first-strategy", "open-first-ev", "turn", "river", "cache", "cancel",
)
FROZEN_NA = {"train", "check", "freeze", "transfer"}
HEX = re.compile(r"^[0-9a-f]{64}$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
MIB = 1 << 20
PRODUCT = Path(__file__).resolve().parents[1]


def check(ok, message):
    if not ok:
        raise ValueError(message)


def finite(x):
    return type(x) in (int, float) and math.isfinite(x) and x >= 0


def integer(x, minimum=0):
    return type(x) is int and x >= minimum


def digest(obj):
    return sha256(json.dumps(obj, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def file_digest(path):
    with path.open("rb") as fp:
        return __import__("hashlib").file_digest(fp, "sha256").hexdigest()


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True, timeout=15).strip()


def identity(path):
    s = path.stat()
    return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns)


def validate(r, expected=None):
    """Validate a completed evidence envelope; omissions never pass."""
    check(type(r) is dict and r.get("schema") == SCHEMA, "receipt schema")
    check(r.get("tier") in ("T0", "T1", "T2", "T3"), "receipt tier")
    check(r.get("method") in ("synthetic-fixture", "frozen-rlp-host", "production-installed"),
          "receipt method")
    strategy_only = r.get("scope") == "archive-strategy"
    check(r.get("scope") in ("archive-strategy","archive-and-metrics"),"receipt scope")
    check(r.get("outcome") == ("saved-verified-strategy-opened" if strategy_only else "saved-verified-opened"),
          "receipt not successful for requested scope")
    check(isinstance(r.get("runId"), str) and len(r["runId"]) <= 64 and r["runId"], "run identity")
    ids = r["identity"]
    for key in ("productCommit", "coreCommit"):
        check(isinstance(ids.get(key), str) and COMMIT.fullmatch(ids[key]), key)
    if strategy_only:
        check(ids.get("evaluatorSha256") is None and ids.get("evaluatorIdentityReason")=="no evaluator invoked",
              "strategy-only evaluator identity")
    else:
        check(isinstance(ids.get("evaluatorSha256"),str) and HEX.fullmatch(ids["evaluatorSha256"]),
              "evaluator identity")
    for key in ("sourceManifestSha256", "gameSpecSha256", "rangeSha256", "legalTreeSha256",
                "archiveManifestSha256"):
        check(isinstance(ids.get(key), str) and HEX.fullmatch(ids[key]), key)
    if expected is not None:
        for key, value in expected.items():
            check(key in ids and ids[key] == value, "identity mismatch: " + key)
    formats={"s3-physical-2":("compact","precomputed-front-and-residual-river"),
             "s3-physical-3":("standard","precomputed-front-and-residual-river"),
             "s3-physical":("full","raw-river-policy-metrics-on-read"),
             "policy-lossless-1":("strategy-only","fixed-policy-metrics-on-demand")}
    check(ids["sourceFormat"] in ("rlp-physical-frozen-average/1","cpu-physical-average/2",
                                  "resident-packed-average/1") and ids["archiveFormat"] in formats,
          "format mismatch")
    check((ids["archiveMode"],ids["archiveValueSemantics"])==formats[ids["archiveFormat"]],
          "archive mode/value semantics mismatch")
    check(ids.get("workerSha256") is None and ids.get("workerIdentityReason") or
          isinstance(ids.get("workerSha256"),str) and HEX.fullmatch(ids["workerSha256"]),
          "worker identity or explicit unknown")
    check(ids["sourceRole"] == "frozen-average-not-optimizer-checkpoint", "source role")
    check(strategy_only == (ids["archiveMode"]=="strategy-only"),"scope/archive mismatch")
    if strategy_only:
        check(isinstance(ids.get("sourcePolicySha256"),str) and HEX.fullmatch(ids["sourcePolicySha256"]),
              "missing verified consumed policy hash")
    check(integer(ids["sourceBytes"], 1), "source bytes")
    for k in ("physicalNodes", "physicalActionCells"):
        check(integer(ids[k], 1), k)
    check(type(ids.get("widths")) is list and len(ids["widths"]) == 2 and
          all(integer(x, 1) for x in ids["widths"]), "hand widths")
    check(ids.get("representativeNodes") is None and ids.get("representativeReason") or
          integer(ids.get("representativeNodes"), 1), "representative count or explicit unknown")
    quality = r["quality"]
    check(quality["status"] in ("source-reported", "not-observed"), "quality source")
    check(quality["unit"] == "half-nashconv-fraction-root-pot", "quality units")
    check(quality["value"] is None or finite(quality["value"]), "quality value")
    check(quality["target"] is None or finite(quality["target"]), "quality target")
    check((quality["value"] is not None) == (quality["status"] == "source-reported"),
          "fabricated or missing source quality")
    check(quality["actualRounds"] is None or integer(quality["actualRounds"], 1), "round count")
    check(isinstance(r["host"].get("platform"), str) and r["host"]["platform"], "host")
    check(integer(r["host"]["logicalCpu"], 1), "logical CPU count")
    stages = r["stages"]
    check(type(stages) is list and tuple(x.get("stage") for x in stages) == STAGES, "missing/duplicate/out-of-order stage")
    elapsed=0.
    for item in stages:
        name = item["stage"]
        check(isinstance(item.get("method"), str) and item["method"], "stage method: " + name)
        if item.get("status") == "measured":
            check(finite(item.get("seconds")), "stage seconds: " + name)
            elapsed+=item["seconds"]
            check(not(strategy_only and name=="open-first-ev"),"strategy benchmark must not call EV")
        elif item.get("status") == "not-applicable":
            check((r["method"] != "production-installed" and name in FROZEN_NA or
                   strategy_only and name=="open-first-ev") and
                  item.get("seconds") is None and bool(item.get("reason")), "unjustified N/A: " + name)
        else:
            raise ValueError("stage missing or not measured: " + name)
        if name == "cache":
            obs=item.get("observationsSeconds")
            check(item.get("samples")==3 and item.get("percentiles") is None and
                  type(obs) is list and len(obs)==3 and all(finite(x) for x in obs) and
                  sum(obs) <= item["seconds"]+1e-6,"cache sample claim")
        if strategy_only and name in ("open-first-strategy","turn","river","cache"):
            check(item.get("observationKind")=="policy-only","strategy route not identified")
        if name == "cancel":
            check(item.get("acknowledged") is True and item.get("archiveRetained") is True and
                  item.get("scope") in ("archive-checksum-read","fixed-policy-metrics","production-job"),
                  "cancel was not proven")
    for key in ("sourceBytes", "finalBytes"):
        check(integer(r["disk"].get(key), 1), "disk " + key)
    check(r["disk"]["sourceBytes"] == ids["sourceBytes"], "input byte identity")
    check(integer(r["disk"].get("sampledPeakBytes"), 1) and
          r["disk"]["sampledPeakBytes"] >= r["disk"]["finalBytes"], "disk peak")
    resources = r["resources"]
    check(integer(resources.get("samples"), 1), "resource samples")
    check(integer(resources.get("peakRssBytes"), 1) and finite(resources.get("cpuSeconds")),
          "resource measurement")
    check((resources.get("peakVramBytes") is None and resources.get("vramStatus") == "not-applicable-host-only")
          or (integer(resources.get("peakVramBytes"),1) and resources.get("vramStatus")=="measured-process"),
          "VRAM unsupported or fabricated")
    check(resources.get("limitsExceeded") is False and
          integer(resources.get("memoryLimitBytes"),1) and
          max(resources["peakRssBytes"],resources.get("peakPrivateBytes") or 0) <= resources["memoryLimitBytes"] and
          finite(resources.get("wallSeconds")) and finite(resources.get("timeLimitSeconds")) and
          resources["wallSeconds"] <= resources["timeLimitSeconds"] and
          elapsed <= resources["wallSeconds"]+1e-6 and
          integer(r["disk"].get("limitBytes"),1) and r["disk"]["sampledPeakBytes"] <= r["disk"]["limitBytes"],
          "resource budget exceeded or unobserved")
    check(r["verification"]["checksum"] is True and r["verification"].get("sourceBankShaVerified") is True and
          r["verification"]["sourceUnchanged"] is True and
          r["verification"]["archiveReopened"] is True and (
              r["verification"].get("rootMetricsMaterialized") is False if strategy_only
              else r["verification"].get("rootFinite") is True),"verification incomplete")
    check(isinstance(r["verification"].get("pathsSha256"), str) and
          HEX.fullmatch(r["verification"]["pathsSha256"]), "path identity")
    return r


def evaluator_path(core):
    # Match the Core host evaluator's byte-derived cache key without invoking
    # the compiler. The benchmark is never permission to rebuild a DLL.
    src = core / "study/stream_eval.cpp"
    flags = ["-std=c++20", "-O3", "-ffp-contract=off", "-Wall", "-Wextra", "-Werror", "-shared"]
    flags += ["-static"] if os.name == "nt" else ["-fPIC", "-D__declspec(x)="]
    version = sha256(src.read_bytes() + src.with_name("policy_codec.hpp").read_bytes() +
                     (core/"cuda/worker/native.cpp").read_bytes() + repr(flags).encode()).hexdigest()
    return core/"target/study"/("stream-"+version+(".dll" if os.name=="nt" else ".so"))


def require_checkout(root, commit):
    check(COMMIT.fullmatch(commit) and git(root, "rev-parse", "HEAD") == commit, "checkout pin mismatch")
    check(not git(root, "status", "--porcelain", "--untracked-files=no"), "checkout is dirty")


def node_paths(db):
    # Choose a deterministic check/call runout. Never expand the whole tree.
    from cuda.worker.game import DECK
    path = ()
    found = {}
    for _ in range(32):
        position = db._position(path)
        node = db._node(position.index)
        street = len(position.board)
        if node.kind == "d" and street not in found:
            found[street] = path
            if street == 5:
                break
        if node.kind == "d":
            i = next((i for i, (move, _) in enumerate(node.edges) if move == 0),
                     next((i for i, (move, _) in enumerate(node.edges) if move == -1), None))
            check(i is not None, "no check/call probe path")
            path += (i,)
        elif node.kind == "c":
            # Keep as many private cards live as possible, deterministic on
            # the actual ranges. Explicit path digest records this choice.
            card = min((DECK[c] for c in db._game.cards if DECK[c] not in position.board),
                       key=lambda c: (sum(1 for side in db._game.hands for h in side
                                          if c in (h[:2],h[2:])), c))
            path += (card,)
        else:
            break
    check(set(found) == {3, 4, 5}, "probe must contain a decision on all three streets")
    return found


def run_worker(q):
    core = Path(q["core"])
    sys.path.insert(0, str(core))
    from study import archive, rlp, stream
    from study.capacity import Budget, directory
    from study.store import open_study
    from study.stream_eval import _library
    if q["mode"]=="strategy-only":
        return run_strategy_worker(q)
    source = Path(q["source"])
    work = Path(q["work"])
    dest = work/"result.rls"
    cancelled = lambda:(work/"cancel").exists()
    def stop():
        if cancelled():
            raise InterruptedError("benchmark cancelled")
    proof = {"schema": SCHEMA, "runId": q["runId"], "tier": q["tier"], "method": q["method"],
             "outcome": "failed", "scope":"archive-and-metrics", "stages": [], "identity": {
                 "productCommit":q["productCommit"], "coreCommit":q["coreCommit"],
                 "evaluatorSha256":q["evaluatorSha256"]},
             "quality":{}, "verification":{}, "disk":{}, "host":q["host"]}
    def persist():
        (work/"worker-evidence.json").write_text(json.dumps(proof, indent=2, allow_nan=False), encoding="utf-8")
    @contextmanager
    def measured(stage, method, **detail):
        stop()
        t=time.perf_counter()
        try:
            yield detail
        except BaseException:
            proof["stages"].append(dict(stage=stage,status="failed",seconds=time.perf_counter()-t,
                                        method=method,**detail))
            persist()
            raise
        proof["stages"].append(dict(stage=stage,status="measured",seconds=time.perf_counter()-t,
                                    method=method,**detail))
        persist()
    try:
        lib = Path(_library()._name)
        check(lib.resolve() == evaluator_path(core).resolve() and file_digest(lib) == q["evaluatorSha256"],
              "actual evaluator mismatch")
        if q["method"] == "synthetic-fixture":
            from study.test_evaluate import spot
            from study.test_stream_eval import fixture
            spec=spot("jam")
            spec["streetMenus"]["flop"][0]["bet"]="jam"
            spec["ranges"]=[{"AcAd":1,"QcQd":.5},{"KcKd":1,"8h8s":.6}]
            source_manifest=fixture(source,spec)
        else:
            source_manifest=q["sourceManifestSha256"]
        initial=identity(source)
        if q["method"] != "synthetic-fixture":
            check(initial[2] == q["expectedSourceBytes"], "source size mismatch")
        reader=rlp._reader(q.get("algorithm"))
        with reader.open_session_archive(source) as fp:
            # This is the one authenticated source read. No source copy or
            # extra full-file checksum just to construct the receipt.
            with measured("plan", "authenticated RLP manifest + source bank checksums + public geometry"):
                source_id=reader.file_identity(fp)
                game,tree,summary=reader.metadata(fp, source_manifest)
                check(tree.nodes <= q["maxNodes"], "node budget")
                spec=game.spec
                p=proof["identity"]
                p.update(sourceManifestSha256=source_manifest, sourceFormat="rlp-physical-frozen-average/1",
                         sourceRole="frozen-average-not-optimizer-checkpoint", sourceBytes=initial[2],
                         gameSpecSha256=digest(spec),rangeSha256=digest(spec["ranges"]),
                         legalTreeSha256=digest({k:v for k,v in spec.items() if k!="ranges"}),
                         physicalNodes=tree.nodes,physicalActionCells=tree.turn_cells+tree.river_cells,
                         representativeNodes=None,representativeReason="RLP does not persist exact representative geometry",
                         widths=game.widths,archiveMode=q["mode"],algorithm=summary["algorithm"],
                         workerSha256=None,workerIdentityReason="source RLP does not authenticate worker executable")
                proof["quality"]=dict(status="not-observed",unit="half-nashconv-fraction-root-pot",
                    value=None,target=None,actualRounds=None if q["method"]=="synthetic-fixture" else summary.get("rounds",summary.get("gpu",{}).get("rounds")),
                    precision=summary.get("trainingLayout","not-observed"),
                    reason="RLP metadata does not establish policy quality or original stop conditions")
                estimate=archive.estimate(tree,q["mode"])
                check(estimate <= q["maxDiskBytes"], "estimated output exceeds budget")
                proof["disk"].update(sourceBytes=initial[2],estimatedArchiveBytes=estimate)
            for stage in ("train","check","freeze","transfer"):
                proof["stages"].append(dict(stage=stage,status="not-applicable",seconds=None,
                    method="frozen-policy input, no training or GPU transfer",
                    reason="no training work, freeze or D2H performed by host benchmark"))
            persist()
            meta=stream._meta(game,tree,summary)
            inputs=archive._inputs(fp,game,tree,meta,source_id,reader)
            # The old S3 path's source decoding and bank replay are part of
            # save; time that actual product-relevant cost rather than subtract.
            with measured("save","shared S3 writer; atomic publication; independent verification follows") as detail:
                result=archive.save_banks(dest,*inputs,mode=q["mode"],budget=Budget(library=work,
                    library_bytes=q["maxDiskBytes"],study_bytes=q["maxDiskBytes"]),
                    cancel=cancelled,audit=False)
                detail["nativeSpans"]=result.get("saveTimings",{})
                proof["disk"]["finalBytes"]=dest.stat().st_size
                proof["identity"]["archiveManifestSha256"]=result["manifestSha256"]
                with dest.open("rb") as out:
                    manifest,_,_=directory(out,result["manifestSha256"])
                proof["identity"]["archiveFormat"]="s3-"+manifest["layout"]
                proof["identity"]["archiveValueSemantics"]=("raw-river-policy-metrics-on-read" if q["mode"]=="full"
                    else "precomputed-front-and-residual-river")
                check(result["nodes"] == tree.nodes and result["gameId"]==meta["gameId"], "archive identity mismatch")
        check(identity(source)==initial, "source changed")
        proof["verification"]["sourceUnchanged"]=True
        proof["verification"]["sourceBankShaVerified"]=True
        source_size=initial[2]
        del inputs, game, tree, meta
        archive_pin=result["manifestSha256"]
        with measured("verify","independent S3 block checksums and root identity"):
            with open_study(dest,archive_pin) as db:
                check(db.verify(stop), "archive checksum")
                check(db.meta["gameId"]==result["gameId"],"fresh archive game")
            proof["verification"]["checksum"]=True
        # Fresh reader object per cold query: OS file cache is not purged.
        # The legacy S3 root block may decode values as part of strategy read.
        with measured("open-first-strategy","fresh host reader root policy+reach; legacy block may contain EV") as info:
            with open_study(dest,archive_pin) as db:
                pos=db._position(())
                check(pos.mix is not None and len(pos.mix)>0,"root strategy unavailable")
                info["actorHandRows"]=len(pos.mix)
        t=time.perf_counter()
        with open_study(dest,archive_pin) as db:
            paths=node_paths(db)
        proof["auxiliary"]={"pathSelectionSeconds":time.perf_counter()-t}
        proof["verification"]["pathsSha256"]=digest([paths[k] for k in (3,4,5)])
        with measured("open-first-ev","fresh host reader root summary"):
            with open_study(dest,archive_pin) as db:
                root=db.summary([])
                check(len(root["ev"])==2 and all(type(v) in (int,float) and math.isfinite(v) for v in root["ev"]),
                      "root EV unavailable")
                proof["verification"]["rootFinite"]=True
        for street,name in ((4,"turn"),(5,"river")):
            with measured(name,"fresh host reader targeted summary; OS file cache not purged"):
                with open_study(dest,archive_pin) as db:
                    row=db.summary(list(paths[street]))
                    check(len(row["board"])==street and row["actor"] is not None and
                          any(x is not None for x in row["ev"]),name+" query unavailable")
        with measured("cache","same host reader repeated river summary; three observations",
                      samples=3,percentiles=None) as detail:
            with open_study(dest,archive_pin) as db:
                db.summary(list(paths[5]))
                times=[]
                for _ in range(3):
                    stop(); t=time.perf_counter(); db.summary(list(paths[5]));times.append(time.perf_counter()-t)
                detail["observationsSeconds"]=times
        with measured("cancel","actual archive checksum reader cancellation callback then fresh reopen",
                      scope="archive-checksum-read",acknowledged=False,archiveRetained=False) as detail:
            def cancel_probe():
                raise InterruptedError("controlled benchmark verify cancel")
            with open_study(dest,archive_pin) as db:
                try:
                    db.verify(cancel_probe)
                except InterruptedError:
                    detail["acknowledged"]=True
            check(detail["acknowledged"],"verify ignored cancellation")
            with open_study(dest,archive_pin) as db:
                check(db.summary([])["ev"]==root["ev"],"archive reopen changed root")
            detail["archiveRetained"]=dest.stat().st_size==proof["disk"]["finalBytes"]
            proof["verification"]["archiveReopened"]=True
        check(identity(source)==initial, "source changed after verification")
        proof["outcome"]="saved-verified-opened"
        proof["workerCpuSeconds"]=time.process_time()
        persist()
    except BaseException as exc:
        proof["workerCpuSeconds"]=time.process_time()
        proof["failure"]=type(exc).__name__
        proof["outcome"]="cancelled" if isinstance(exc,InterruptedError) else "failed"
        persist()
        raise


def run_strategy_worker(q):
    """New strategy-only writer: one authenticated source stream; no EV call."""
    from study import policy_archive
    from study.capacity import Budget
    work=Path(q["work"]);source=Path(q["source"]);dest=work/"result.rls"
    stop_requested=lambda:(work/"cancel").exists()
    def stop():
        if stop_requested(): raise InterruptedError("benchmark cancelled")
    proof=dict(schema=SCHEMA,runId=q["runId"],tier=q["tier"],method=q["method"],
        scope="archive-strategy",outcome="failed",stages=[],identity=dict(
            productCommit=q["productCommit"],coreCommit=q["coreCommit"],evaluatorSha256=None,
            evaluatorIdentityReason="no evaluator invoked",
            sourceFormat="rlp-physical-frozen-average/1",sourceRole="frozen-average-not-optimizer-checkpoint",
            archiveMode="strategy-only",archiveFormat="policy-lossless-1",
            archiveValueSemantics="fixed-policy-metrics-on-demand",workerSha256=None,
            workerIdentityReason="source RLP does not authenticate worker executable"),
        quality={},verification={},disk={},host=q["host"])
    def persist():
        (work/"worker-evidence.json").write_text(json.dumps(proof,indent=2,allow_nan=False),encoding="utf-8")
    @contextmanager
    def measured(stage,method,**detail):
        stop();t=time.perf_counter()
        try: yield detail
        except BaseException:
            proof["stages"].append(dict(stage=stage,status="failed",seconds=time.perf_counter()-t,method=method,**detail))
            persist();raise
        proof["stages"].append(dict(stage=stage,status="measured",seconds=time.perf_counter()-t,method=method,**detail))
        persist()
    try:
        if q["method"]=="synthetic-fixture":
            from study.test_evaluate import spot
            from study.test_stream_eval import fixture
            spec=spot("jam");spec["streetMenus"]["flop"][0]["bet"]="jam"
            spec["ranges"]=[{"AcAd":1,"QcQd":.5},{"KcKd":1,"8h8s":.6}]
            source_manifest=fixture(source,spec)
        else:
            source_manifest=q["sourceManifestSha256"]
        with measured("plan","source stat + explicit host RAM/time/disk limits; writer authenticates geometry"):
            initial=identity(source)
            if q["method"]!="synthetic-fixture": check(initial[2]==q["expectedSourceBytes"],"source bytes mismatch")
            proof["identity"].update(sourceManifestSha256=source_manifest,sourceBytes=initial[2])
            proof["disk"].update(sourceBytes=initial[2])
        for stage in ("train","check","freeze","transfer"):
            proof["stages"].append(dict(stage=stage,status="not-applicable",seconds=None,
                method="frozen input; no training or GPU transfer",reason="not run in host-only strategy benchmark"))
        persist()
        with measured("save","save_rlp_policy: source manifest and per-bank SHA authenticated in one consumed stream") as detail:
            result=policy_archive.save_rlp_policy(source,source_manifest,dest,algorithm=q.get("algorithm"),
                budget=Budget(library=work,library_bytes=q["maxDiskBytes"],study_bytes=q["maxDiskBytes"]),
                cancel=stop_requested)
            check(result.get("layout")=="policy-lossless-1","unexpected policy-only format")
            detail["nativeSpans"]=result.get("saveTimings",{})
            proof["disk"]["finalBytes"]=dest.stat().st_size
            proof["identity"]["archiveManifestSha256"]=result["manifestSha256"]
        check(identity(source)==initial,"source changed")
        proof["verification"]["sourceUnchanged"]=True
        proof["verification"]["sourceBankShaVerified"]=True
        pin=result["manifestSha256"]
        with measured("verify","independent output chunk hashes and decompressed full policy SHA"):
            with policy_archive.open_policy(dest,pin) as db:
                check(db.meta["gameId"]==result["gameId"],"game identity")
                spec=db.meta["spec"];tree=db._tree
                check(tree.nodes <= q["maxNodes"],"node budget exceeded")
                check(db._blocks.verify(stop),"output policy verification")
                proof["identity"].update(gameSpecSha256=digest(spec),rangeSha256=digest(spec["ranges"]),
                    legalTreeSha256=digest({k:v for k,v in spec.items() if k!="ranges"}),
                    physicalNodes=tree.nodes,physicalActionCells=tree.turn_cells+tree.river_cells,
                    sourcePolicySha256=db.meta["provenance"]["policySha256"],
                    representativeNodes=None,representativeReason="source does not persist exact representative geometry",
                    widths=list(tree.widths),algorithm=db.meta["provenance"]["algorithm"])
                sq=db.meta.get("sourceQuality",{})
                proof["quality"]=dict(status="not-observed",value=None,target=None,
                    unit="half-nashconv-fraction-root-pot",actualRounds=None if q["method"]=="synthetic-fixture" else sq.get("rounds"),
                    precision=db.meta["provenance"].get("trainingLayout","not-observed"),
                    reason="checkpoint metadata is not a verified stored-policy quality score")
            proof["verification"]["checksum"]=True
        def no_metrics(x):
            check(x["metricsState"]=="not-materialized" and x["ev"]==[None,None] and
                  x["eq"]==[None,None],"strategy reader unexpectedly evaluated metrics")
        with measured("open-first-strategy","fresh strategy-only reader, actual root frequencies and policy page, no EV",
                      observationKind="policy-only"):
            with policy_archive.open_policy(dest,pin) as db:
                info=db.policy_summary([]);no_metrics(info)
                check(info["actor"] is not None and info["frequencies"] is not None,"root strategy missing")
                page=db.policy_page([],info["actor"],0)
                check(any(row["strategy"] is not None for row in page["rows"]),"root policy rows missing")
            proof["verification"]["rootMetricsMaterialized"]=False
        t=time.perf_counter()
        with policy_archive.open_policy(dest,pin) as db:
            paths=node_paths(db)
        proof["auxiliary"]={"pathSelectionSeconds":time.perf_counter()-t}
        proof["stages"].append(dict(stage="open-first-ev",status="not-applicable",seconds=None,
            method="intentionally excluded from archive benchmark",reason="root EV separately scheduled; no metrics call"))
        proof["verification"]["pathsSha256"]=digest([paths[k] for k in (3,4,5)])
        for street,name in ((4,"turn"),(5,"river")):
            with measured(name,"fresh strategy-only reader targeted policy summary; not EV",observationKind="policy-only"):
                with policy_archive.open_policy(dest,pin) as db:
                    info=db.policy_summary(list(paths[street]));no_metrics(info)
                    check(len(info["board"])==street and info["actor"] is not None,"strategy node unavailable")
        with measured("cache","same reader repeated river policy summary, no EV",samples=3,percentiles=None,
                      observationKind="policy-only") as detail:
            with policy_archive.open_policy(dest,pin) as db:
                db.policy_summary(list(paths[5]))
                times=[]
                for _ in range(3):
                    stop();t=time.perf_counter();no_metrics(db.policy_summary(list(paths[5])));times.append(time.perf_counter()-t)
                detail["observationsSeconds"]=times
        with measured("cancel","actual output checksum verification callback + reopen",scope="archive-checksum-read",
                      acknowledged=False,archiveRetained=False) as detail:
            def cancel_probe(): raise InterruptedError("controlled verify cancellation")
            with policy_archive.open_policy(dest,pin) as db:
                try: db._blocks.verify(cancel_probe)
                except InterruptedError: detail["acknowledged"]=True
            check(detail["acknowledged"],"verify ignored cancellation")
            with policy_archive.open_policy(dest,pin) as db:
                no_metrics(db.policy_summary([]))
            detail["archiveRetained"]=dest.stat().st_size==proof["disk"]["finalBytes"]
            proof["verification"]["archiveReopened"]=True
        check(identity(source)==initial,"source changed after output verification")
        proof["outcome"]="saved-verified-strategy-opened";proof["workerCpuSeconds"]=time.process_time();persist()
    except BaseException as exc:
        proof["failure"]=type(exc).__name__;proof["outcome"]="cancelled" if isinstance(exc,InterruptedError) else "failed"
        proof["workerCpuSeconds"]=time.process_time();persist();raise


def sample_process(pid):
    """A single worker is the only compute process in the frozen host route."""
    if os.name == "nt":
        from ctypes import wintypes
        class Counter(ctypes.Structure):
            _fields_=[("cb",wintypes.DWORD),("PageFaultCount",wintypes.DWORD)] + [
                (name,ctypes.c_size_t) for name in (
                    "PeakWorkingSetSize","WorkingSetSize","QuotaPeakPagedPoolUsage","QuotaPagedPoolUsage",
                    "QuotaPeakNonPagedPoolUsage","QuotaNonPagedPoolUsage","PagefileUsage","PeakPagefileUsage","PrivateUsage")]
        kernel=ctypes.windll.kernel32
        kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD]
        kernel.OpenProcess.restype=wintypes.HANDLE
        kernel.CloseHandle.argtypes=[wintypes.HANDLE]
        handle=kernel.OpenProcess(0x1000|0x10,False,pid)
        if not handle:
            return None
        try:
            counters=Counter()
            counters.cb=ctypes.sizeof(counters)
            query=ctypes.windll.psapi.GetProcessMemoryInfo
            query.argtypes=[wintypes.HANDLE,ctypes.POINTER(Counter),wintypes.DWORD]
            query.restype=wintypes.BOOL
            if not query(handle,ctypes.byref(counters),counters.cb):
                return None
            return (int(counters.PeakWorkingSetSize),int(max(counters.PrivateUsage,counters.PeakPagefileUsage)))
        finally:
            kernel.CloseHandle(handle)
    if sys.platform.startswith("linux"):
        try:
            fields={row.split(":",1)[0]:row.split(":",1)[1].strip()
                    for row in Path(f"/proc/{pid}/status").read_text().splitlines() if ":" in row}
            return (int(fields["VmHWM"].split()[0])*1024,None)
        except (FileNotFoundError,KeyError,ProcessLookupError):
            return None
    raise ValueError("memory measurement unavailable for this OS")


# WDDM's C+G context is common for the Windows desktop and browser.
# Only recognized graphics executables with observed G/C+G type and low
# GPU utilization are exempt. N/A memory alone grants no exemption.
GRAPHICS_NAMES={
    "dwm.exe","explorer.exe","shellhost.exe","crossdeviceresume.exe","searchhost.exe",
    "startmenuexperiencehost.exe","shellexperiencehost.exe","textinputhost.exe","taskmgr.exe",
    "nvidia overlay.exe","msedgewebview2.exe","msedge.exe","chrome.exe","firefox.exe",
    "legionzone.exe","steamwebhelper.exe","qq.exe","razerappengine.exe","tailscale-ipn.exe",
    "chatgpt.exe","codex-computer-use-swift.exe","applicationframehost.exe","systemsettings.exe",
    "widgets.exe","lockapp.exe",
}


def wddm_processes(text):
    """Extract PID/type/basename only. Never record private executable paths."""
    result={}
    pid=None
    for line in text.splitlines():
        key, sep, value=line.strip().partition(":")
        if not sep: continue
        key,value=key.strip(),value.strip()
        if key=="Process ID":
            pid=int(value) if value.isdigit() else None
            if pid is not None:result[pid]={}
        elif pid is not None and key=="Type":
            result[pid]["type"]=value.upper()
        elif pid is not None and key=="Name":
            result[pid]["name"]=ntpath.basename(value).lower()
    return result


def wddm_busy(compute_pids, details, utilization, excluded):
    if not finite(utilization) or utilization >= 35:
        return True
    for pid in (set(compute_pids)|set(details))-excluded:
        process=details.get(pid,{})
        if process.get("type") not in ("G","C+G") or process.get("name") not in GRAPHICS_NAMES:
            return True
    return False


def competing_solver(excluded, telemetry=None):
    """Conservative field admission; WDDM graphics contexts aren't compute evidence."""
    names={"python.exe","pythonw.exe","python","python3","compact-cpu.exe","compact-cpu",
           "riverline-solver.exe","riverline-solver","asksolver-worker.exe","asksolver-worker","py.exe"}
    def solver_process(name):
        return name.lower() in names or bool(re.fullmatch(r"python3(?:\.\d+)?(?:w)?(?:\.exe)?",name.lower()))
    flags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0
    if os.name=="nt":
        import csv,io
        rows=csv.reader(io.StringIO(subprocess.check_output(
            ["tasklist","/FO","CSV","/NH"],text=True,encoding="mbcs",errors="replace",timeout=5,
            creationflags=flags)))
        for row in rows:
            if len(row)>=2 and solver_process(row[0]) and row[1].isdigit() and int(row[1]) not in excluded:
                return True
    else:
        for p in Path("/proc").iterdir():
            if p.name.isdigit() and int(p.name) not in excluded:
                try:
                    if solver_process((p/"comm").read_text().strip()): return True
                except (FileNotFoundError,PermissionError,ProcessLookupError): pass
    nvidia=shutil.which("nvidia-smi")
    if not nvidia:
        if telemetry is not None:telemetry.update(gpuObservation="nvidia-smi-unavailable")
        return False
    def gpu_query(*args):
        return subprocess.check_output([nvidia,*args],text=True,timeout=3,stderr=subprocess.DEVNULL,
                                       creationflags=flags)
    try:
        text=gpu_query("--query-compute-apps=pid","--format=csv,noheader,nounits")
        pids={int(s.strip()) for s in text.splitlines() if s.strip().isdigit()}
    except (OSError,subprocess.SubprocessError):
        if telemetry is not None:telemetry.update(gpuObservation="compute-query-unavailable")
        return False
    try:
        gpu_rows=[s.split(",") for s in gpu_query("--query-gpu=driver_model.current,utilization.gpu",
                  "--format=csv,noheader,nounits").splitlines() if s.strip()]
        wddm=bool(gpu_rows) and all(x[0].strip()=="WDDM" for x in gpu_rows)
        util=max(float(x[1].strip()) for x in gpu_rows) if wddm else None
    except (OSError,subprocess.SubprocessError,ValueError,IndexError):
        wddm=False;util=None
    if os.name=="nt" and wddm:
        details=wddm_processes(gpu_query("-q","-d","PIDS"))
        if telemetry is not None:
            types={}
            for item in details.values():
                kind=item.get("type","unknown");types[kind]=types.get(kind,0)+1
            telemetry.update(gpuObservation="wddm-graphics-aware",gpuUtilizationPct=util,
                             reportedContextTypes=types,reportedContextCount=len(details))
        return wddm_busy(pids,details,util,excluded)
    if telemetry is not None:telemetry.update(gpuObservation="strict-compute-pids",reportedComputeCount=len(pids))
    return bool(pids-excluded)


def allocated_files(work):
    # Only the new isolated work directory is enumerated. The original source
    # can be many GiB and is deliberately never traversed or copied.
    return sum(p.stat().st_size for p in work.iterdir() if p.is_file())


def safe_cleanup(work, parent, keep_result=False):
    check(work.resolve().parent == parent.resolve() and work.name.startswith("solver-perf-"),
          "refuse cleanup outside isolated benchmark directory")
    for p in work.iterdir():
        if p.name in ("fixture.rlp","cancel","request.private.json",".study-save.lock") or (
            p.name=="result.rls" and not keep_result) or (
            p.name.startswith(".study-") and p.name.endswith(".partial")):
            check(p.is_file() and not p.is_symlink(), "refuse cleanup of unexpected path")
            p.unlink()


def run_supervisor(a):
    require_checkout(PRODUCT,a.product_commit)
    core=Path(a.core).resolve(strict=True)
    require_checkout(core,a.core_commit)
    if a.mode=="strategy-only":
        check(a.evaluator_sha256 is None,"strategy-only does not use an evaluator")
    else:
        evaluator=evaluator_path(core)
        check(a.evaluator_sha256 is not None and evaluator.is_file() and file_digest(evaluator)==a.evaluator_sha256 and
              evaluator.with_suffix(".sha256").read_text().strip()==a.evaluator_sha256,
              "prebuilt evaluator pin missing or mismatched; no compiler launched")
    check(os.name=="nt" or sys.platform.startswith("linux"),"hard memory sampling unsupported")
    check(a.max_memory_mib>=64 and a.max_disk_mib>=1 and finite(a.max_seconds) and a.max_seconds>0 and a.max_nodes>0,
          "explicit positive limits required")
    parent=Path(a.output).resolve()
    parent.mkdir(parents=True,exist_ok=True)
    check(shutil.disk_usage(parent).free >= (a.max_disk_mib+64)*MIB,"insufficient isolated output disk")
    if a.source:
        check(a.allow_field_read and a.source_manifest and HEX.fullmatch(a.source_manifest) and
              a.expected_source_bytes>0,"T2 requires explicit field-read approval, expected bytes and manifest")
        check(not Path(a.source).is_symlink(),"source symlink refused")
        source=Path(a.source).resolve(strict=True)
        check(source.is_file() and source.suffix.lower()==".rlp","source is not a regular RLP")
        initial=identity(source)
        check(initial[2]==a.expected_source_bytes,"source bytes mismatch")
        admission={}
        check(not competing_solver({os.getpid()},admission),"competing solver/Python or GPU compute process; defer field run")
        method,tier="frozen-rlp-host","T2"
    else:
        check(a.fixture,"select public fixture or authorised RLP")
        source=initial=None
        admission={}
        method,tier="synthetic-fixture","T1"
    work=Path(tempfile.mkdtemp(prefix="solver-perf-",dir=parent))
    q=dict(runId=str(uuid.uuid4()),tier=tier,method=method,core=str(core),work=str(work),
           productCommit=a.product_commit,coreCommit=a.core_commit,evaluatorSha256=a.evaluator_sha256,
           source=str(source or work/"fixture.rlp"),sourceManifestSha256=a.source_manifest,
           expectedSourceBytes=a.expected_source_bytes,algorithm=a.algorithm,mode=a.mode,maxNodes=a.max_nodes,
           maxDiskBytes=a.max_disk_mib*MIB,host=dict(platform=platform.platform(),cpu=platform.processor(),
               logicalCpu=os.cpu_count() or 1,python=platform.python_version(),
               runtime="single host-only frozen writer; no browser or native training",
               cache="fresh reader objects; host filesystem cache not flushed",
               concurrency="field process-name / GPU compute guard; WDDM graphics contexts distinguished; operator also ensures no competing work",
               initialGpuGuard=admission))
    request=work/"request.private.json"
    request.write_text(json.dumps(q),encoding="utf-8")
    peak_rss=peak_private=peak_disk=samples=0
    limit=None
    started=time.monotonic()
    external_cancel=Path(a.cancel_file).resolve() if a.cancel_file else None
    flags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0
    with (work/"worker.log").open("wb") as log:
        proc=subprocess.Popen([sys.executable,"-B",str(Path(__file__).resolve()),"_worker",str(request)],
            cwd=work,stdout=log,stderr=subprocess.STDOUT,creationflags=flags)
        cancel_at=None
        guard_stop, guard_conflict=Event(),Event()
        def guard():
            while not guard_stop.wait(2):
                try:
                    if competing_solver({os.getpid(),proc.pid}):
                        guard_conflict.set();return
                except Exception:
                    # Losing monitoring on a field run is a reason to stop,
                    # not an invitation to claim uncontended measurement.
                    guard_conflict.set();return
        guard_thread = Thread(target=guard,daemon=True) if source else None
        if guard_thread: guard_thread.start()
        try:
            while True:
                row=sample_process(proc.pid)
                if row is not None:
                    samples+=1
                    peak_rss=max(peak_rss,row[0])
                    peak_private=max(peak_private,row[1] or 0)
                try:
                    peak_disk=max(peak_disk,allocated_files(work))
                except FileNotFoundError:
                    pass # writer atomically renames/removes its own temp file
                age=time.monotonic()-started
                if limit is None:
                    if max(peak_rss,peak_private)>a.max_memory_mib*MIB: limit="memory-budget"
                    elif peak_disk>a.max_disk_mib*MIB: limit="disk-budget"
                    elif age>a.max_seconds: limit="time-budget"
                    elif external_cancel and external_cancel.exists(): limit="external-cancel"
                    elif row is None and age>1 and not samples and proc.poll() is None: limit="memory-observability"
                    elif guard_conflict.is_set(): limit="competing-solver-process-or-guard-failure"
                    if limit is not None:
                        (work/"cancel").touch()
                        cancel_at=time.monotonic()
                if proc.poll() is not None:
                    # Time/disk limits are checked against final sampled state
                    # even when the worker just exited.
                    break
                if cancel_at is not None and time.monotonic()-cancel_at>=2:
                    proc.kill()
                    proc.wait()
                    break
                time.sleep(.05)
        except BaseException:
            (work/"cancel").touch()
            try: proc.wait(timeout=2)
            except subprocess.TimeoutExpired: proc.kill();proc.wait()
            limit=limit or "supervisor-interrupted"
        finally:
            guard_stop.set()
        returncode=proc.wait()
    evidence=work/"worker-evidence.json"
    if evidence.exists():
        try: r=json.loads(evidence.read_text(encoding="utf-8"))
        except (ValueError,OSError): r={}
    else: r={}
    r.setdefault("schema",SCHEMA)
    r.setdefault("runId",q["runId"])
    r.setdefault("tier",tier)
    r.setdefault("method",method)
    r.setdefault("disk",{})
    final=work/"result.rls"
    if final.exists():
        peak_disk=max(peak_disk,final.stat().st_size)
    r["disk"]["sampledPeakBytes"]=peak_disk
    r["disk"]["limitBytes"]=a.max_disk_mib*MIB
    r["resources"]=dict(samples=samples,peakRssBytes=peak_rss,
        peakPrivateBytes=peak_private if os.name=="nt" else None,
        cpuSeconds=r.pop("workerCpuSeconds",None),peakVramBytes=None,
        vramStatus="not-applicable-host-only",limitsExceeded=limit is not None,
        sampling="50 ms polling + OS high water RSS; Windows private commit high water" if os.name=="nt"
                 else "50 ms polling + Linux VmHWM; private commit unavailable",
        memoryLimitBytes=a.max_memory_mib*MIB,timeLimitSeconds=a.max_seconds,wallSeconds=time.monotonic()-started)
    r["supervisor"]=dict(exitCode=returncode,stopReason=limit,outputKept=False)
    if source:
        try: same_source = identity(source)==initial
        except OSError: same_source=False
        if not same_source:
            limit="source-changed"
            r["verification"]={"sourceUnchanged":False}
    error=None
    if returncode!=0 or limit is not None:
        r["outcome"]="cancelled" if limit=="external-cancel" else "failed"
        error=limit or "worker-failed"
    else:
        try:
            validate(r,dict(productCommit=a.product_commit,coreCommit=a.core_commit,evaluatorSha256=a.evaluator_sha256,
                            **({"sourceManifestSha256":a.source_manifest,"sourceBytes":a.expected_source_bytes} if a.source else {})))
        except (ValueError,KeyError,TypeError) as exc:
            r["outcome"]="failed"; error=str(exc)
    r["supervisor"]["gateError"]=error
    r["supervisor"]["outputKept"]=bool(not error and a.keep_output)
    finish=work/"receipt.json"
    finish.write_text(json.dumps(r,indent=2,allow_nan=False),encoding="utf-8")
    safe_cleanup(work,parent,keep_result=r["supervisor"]["outputKept"])
    print(str(finish))
    if error:
        raise ValueError("benchmark gate failed: "+error)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest="action",required=True)
    v=sub.add_parser("validate",help="fail closed on missing or false stage evidence")
    v.add_argument("receipt",type=Path)
    v.add_argument("--expected",type=Path,help="JSON object of identity fields to match")
    a=sub.add_parser("run",help="single bounded offline frozen RLP save/open probe")
    src=a.add_mutually_exclusive_group(required=True)
    src.add_argument("--fixture",action="store_true")
    src.add_argument("--source",type=Path)
    a.add_argument("--allow-field-read",action="store_true",help="requires explicit permission; never inferred")
    a.add_argument("--source-manifest")
    a.add_argument("--expected-source-bytes",type=int,default=0)
    a.add_argument("--algorithm")
    a.add_argument("--core",required=True)
    a.add_argument("--core-commit",required=True)
    a.add_argument("--product-commit",required=True)
    a.add_argument("--evaluator-sha256")
    a.add_argument("--mode",required=True,choices=("compact","standard","full","strategy-only"))
    a.add_argument("--output",type=Path,required=True)
    a.add_argument("--max-memory-mib",type=int,required=True)
    a.add_argument("--max-disk-mib",type=int,required=True)
    a.add_argument("--max-seconds",type=float,required=True)
    a.add_argument("--max-nodes",type=int,required=True)
    a.add_argument("--cancel-file",type=Path)
    a.add_argument("--keep-output",action="store_true")
    w=sub.add_parser("_worker",help=argparse.SUPPRESS);w.add_argument("request",type=Path)
    args=p.parse_args()
    if args.action=="validate":
        expect=json.loads(args.expected.read_text()) if args.expected else None
        validate(json.loads(args.receipt.read_text(encoding="utf-8")),expect)
        print("Evidence gate passed")
    elif args.action=="run":
        run_supervisor(args)
    else:
        run_worker(json.loads(args.request.read_text(encoding="utf-8")))


if __name__=="__main__":
    try:
        main()
    except (ValueError,KeyError,TypeError,OSError,subprocess.SubprocessError) as exc:
        print(str(exc),file=sys.stderr)
        sys.exit(1)
