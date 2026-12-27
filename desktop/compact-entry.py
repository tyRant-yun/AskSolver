"""Product adapter for the pinned Compact CPU job and the shared Study S3 writer."""
import json
import math
import os
import stat
from itertools import islice
from hashlib import sha256
from time import perf_counter
from pathlib import Path
import sys
from types import SimpleNamespace

HOME = Path(__file__).resolve().parent / "compact"
sys.path.insert(0, str(HOME / "solver"))

from study import candidate
from study.capacity import Budget
from study.store import open_study


def send(stage, **fields):
    print(json.dumps(dict(stage=stage, **fields), allow_nan=False), flush=True)


# Native fields are durations in seconds. train_s includes checks_s;
# replay_and_final_s includes the final evaluation (and optional audit).
NATIVE_TIMINGS = ("plan_s", "prepare_s", "train_s", "checks_s", "audit_s",
                  "replay_and_final_s", "freeze_s", "step_s", "final_quality_s")


# Optional receipt telemetry for the CPU Full spool. Task spans run concurrently
# and must not be added to pipeline or writer wall time.
SAVE_TIMINGS = (
    "geometry_prepare_wall_s", "spool_read_wall_s",
    "spool_sha256_wall_s", "group_encoder_prepare_wall_s",
    "group_setup_task_s", "group_native_eval_task_s",
    "group_finite_check_task_s", "group_front_pack_task_s",
    "group_shuffle_task_s", "group_river_pack_task_s",
    "group_hash_task_s", "group_wait_wall_s",
    "group_reduce_wall_s", "group_write_wall_s",
    "group_pipeline_wall_s", "root_quality_pack_wall_s",
    "root_write_hash_wall_s", "manifest_encode_hash_wall_s",
    "manifest_write_wall_s", "flush_wall_s",
    "fsync_wall_s", "publication_wall_s",
    "save_total_wall_s", "source_wait_wall_s", "spool_bank_read_wall_s",
    "spool_hash_wall_s", "raw_prepare_wall_s", "raw_eval_wall_s", "bank_wait_wall_s",
    "bank_validate_wall_s", "block_index_hash_wall_s", "file_write_wall_s",
    "front_pack_task_s", "river_policy_codec_task_s", "decoded_replay_task_s",
    "river_residual_task_s", "river_compress_task_s", "root_check_wall_s", "optional_verify_wall_s",
    "encoder_workers", "bank_groups_started", "bank_groups_completed", "failed_task_count",
    "maximum_pending_banks", "planned_encoder_workers", "memory_fallback",
    "admission_room_bytes", "admission_disk_bytes",
    "source_logical_bank_bytes", "dense_evaluation_bytes", "owned_policy_banks",
    "policy_copy_bytes", "policy_copy_wall_s", "archive_packet_bytes",
)


# New writer counters are exact nonnegative integers, not measured disk traffic.
SAVE_INTEGER_COUNTERS = frozenset({
    "source_logical_bank_bytes", "dense_evaluation_bytes", "owned_policy_banks",
    "policy_copy_bytes", "archive_packet_bytes",
})


def timing_data(fields, keys=NATIVE_TIMINGS):
    result = {}
    if not isinstance(fields, dict):
        return result
    for key in keys:
        if key in fields and type(fields[key]) in (int, float, str):
            try:
                value = float(fields[key])
                if key in SAVE_INTEGER_COUNTERS and not (math.isfinite(value) and
                        value.is_integer() and 0 <= value <= 2**53 - 1):
                    continue
                if math.isfinite(value) and value >= 0:
                    result[key] = f"{value:.6f}"
            except (TypeError, ValueError, OverflowError):
                pass
    return result


def native_progress(fields):
    """The native totals precede the next phase, not the work just completed."""
    data = timing_data(fields)
    if "freeze_bytes" in fields and "freeze_bits" in fields:
        data["freeze_bytes"] = str(fields["freeze_bytes"])
        data["freeze_bits"] = str(fields["freeze_bits"])
    if "replay_and_final_s" in data or "freeze_s" in data or "freeze_bytes" in data:
        return "freezing", data
    if "quality_profile" in fields:
        for key in ("quality_profile", "quality_checks", "final_checked_round", "quality_max_gap"):
            if key in fields:
                data[key] = str(fields[key])
        return "check", data
    if "train_s" in data or "audit_s" in data or "checks_s" in data:
        return "check", data
    if "prepare_s" in data:
        return "running", data
    return None, data


def validate(path, digest, *, fresh=False, measures=None, policy_only=False):
    with path.open("rb") as fp:
        magic = fp.read(8)
        fp.seek(-8, 2)
        footer = fp.read()
    version = {b"RLSTUDY3": "s3", b"RLSTREAM": "s2"}.get(magic)
    if not version and footer == b"RLSTUDY1":
        version = "s1"
    if not version:
        raise ValueError("unknown format")
    started = perf_counter()
    if policy_only:
        from study.policy_archive import open_policy
        reader = open_policy
    else:
        reader = open_study
    with reader(path, digest) as db:
        if measures is not None:
            measures["fresh_open_s"] = f"{perf_counter()-started:.6f}"
        if not fresh and not db.verify():
            raise ValueError("checksum")
        started = perf_counter()
        root = db.summary([])
        if measures is not None:
            measures["fresh_root_summary_s"] = f"{perf_counter()-started:.6f}"
        if fresh and policy_only:
            if root["ev"] != [None,None] or root["eq"] != [None,None]:
                raise ValueError("policy archive fabricated metrics")
        elif fresh:
            # Preserve a real root decode/readback. The Core writer's numerical
            # comparison is not a substitute for reading the published bytes.
            for key in ("ev", "eq"):
                values = root[key]
                if len(values) != 2 or any(v is not None and not math.isfinite(v) for v in values) or (key == "ev" and any(v is None for v in values)):
                    raise ValueError("verification")
                if key == "eq" and any(v is not None and not -1e-9 <= v <= 1+1e-9 for v in values):
                    raise ValueError("verification")
        meta = db.meta
        p = meta["provenance"]
        mode = meta.get("storageMode", "standard") if version=="s3" else version
        if version == "s1" and meta.get("scope") != "complete-subtree":
            raise ValueError("expected S1 subtree")
        backend = "CPU" if policy_only or p.get("backend")=="compact-cpu" else "GPU" if p.get("trainingLayout") or p.get("algorithm")=="alternating-dcfr-1.5-0-2-f32/1" else "Study"
        if p.get("producer") == "gpu-direct-full/1" and p.get("quality", {}).get("method") == "physical-fp64/1":
            pct = p["quality"]["halfPct"]
            target = p.get("targetHalfPct")
            p = dict(p, halfCbb=pct*meta["spec"]["pot"]/100, scoreSource="physical",
                     targetMet=None if target is None else pct <= target)
        return dict(board=root["board"], gameId=meta["gameId"], nodes=p["nodes"],
                    source=backend, scoreSource=p.get('scoreSource'),
                    **({"analysisProfile":"fixed-policy-lazy/1"} if policy_only else {}),
                    strategyEncoding=meta.get("strategyEncoding"),
                    targetCbb=p.get("targetCbb"),
                    solverTargetMet=p.get('solverTargetMet'),
                    rounds=p.get("rounds"), bits=p.get("bits"), halfCbb=p.get("halfCbb"),
                    targetMet=p.get("targetMet"), stop=p.get("stop"),
                    pot=meta["spec"]["pot"] if "spec" in meta else None,
                    mode=mode, archiveBytes=path.stat().st_size,
                    manifestSha256=digest,
                    **({key:p[key] for key in ("policySourceEncoding","policySha256",
                          "nativePolicySha256","nativePolicyDescriptorSha256","nativePolicy")
                        if key in p} if p.get("policySourceEncoding") == "physical-average-native/1" else {}),
                    **({"qualityCadence":p["qualityCadence"]} if "qualityCadence" in p else {}))


def retire_refused_plan(folder, output, expected):
    """Only the current native preflight can prove its unpublished witness."""
    if (folder is None or folder.parent != output.parent or output.suffix != ".rls"
            or folder.name != ".cpu-frozen-" + output.stem or not expected):
        return
    plan = folder / "plan"
    witness = plan / "topology.tsv"

    def identity(path, check):
        st = path.lstat()
        if (not check(st.st_mode) or getattr(st, "st_file_attributes", 0) & 0x400
                or (check is stat.S_ISREG and st.st_nlink != 1)):
            raise ValueError("Unexpected preflight artifact")
        return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns

    def owned():
        root = identity(folder, stat.S_ISDIR)
        child = identity(plan, stat.S_ISDIR)
        if list(islice(folder.iterdir(), 2)) != [plan] or list(islice(plan.iterdir(), 2)) != [witness]:
            raise ValueError("Additional files in preflight")
        return root, child, identity(witness, stat.S_ISREG)

    try:
        before = owned()
        digest = sha256()
        with witness.open("rb") as source:
            fp = os.fstat(source.fileno())
            if (fp.st_dev, fp.st_ino, fp.st_size, fp.st_mtime_ns) != before[2]:
                return
            for chunk in iter(lambda: source.read(256 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() == expected and owned() == before:
            witness.unlink()
            plan.rmdir()
            folder.rmdir()
    except (OSError, ValueError):
        # Never recursively remove an unknown entry or obscure the refusal.
        return


def main():
    q = json.load(sys.stdin)
    out = Path(q["output"])
    if q["action"] in ("report", "parts"):
        from study import reports, analysis
        with open_study(out, q["digest"]) as db:
            if q["action"] == "report":
                result = reports.chance(db, q["path"])
            else:
                result = analysis.contributions(db, q["path"], q["seat"], q["combo"])
            send("saved", result=result)
        return
    if q["action"] == "release-source":
        from study.cpu_frozen import release_source
        result=release_source(Path(q["freezeDir"]),out.parent,q["recoverySha256"],q["frozenReceiptSha256"],out,q["digest"])
        send("released",result=result)
        return
    if q["action"] == "verify":
        send("verifying")
        start = perf_counter()
        receipt = validate(out, q["digest"])
        send("saved", receipt=receipt, data=dict(verify_readback_s=f"{perf_counter()-start:.6f}"))
        return
    cancel = Path(q["work"]) / "cancel"
    # The desktop reports a total library ceiling, including retained files.
    # Core accounts for existing entries once and rechecks free disk at save.
    quota = q.get("libraryBytes", Budget().library_bytes)
    grant = q.get("desktopGrant")
    if type(quota) is not int or not 0 <= quota < 2**53:
        raise ValueError("STORAGE_SAMPLE_FAILED")
    if grant is not None and (type(grant) is not dict or set(grant) != {"memoryBytes", "diskBytes", "cpuThreads"}
            or any(type(n) is not int or not 0 < n < 2**53 for n in grant.values())):
        raise ValueError("PLATFORM_UNAVAILABLE")
    native_export = q.get("nativeExport", False)
    cadence = q.get("qualityCadence")
    if type(native_export) is not bool:
        raise ValueError("CPU_NATIVE_EXPORT_UNAVAILABLE")
    if cadence is not None and (type(cadence) is not dict or set(cadence) != {"profile","maxGap"}
            or cadence["profile"] != "adaptive-v1" or type(cadence["maxGap"]) is not int):
        raise ValueError("CPU_ADAPTIVE_CADENCE_INVALID")
    target_intent=q.get("targetIntent")
    if native_export or cadence is not None or target_intent is not None:
        raw = (HOME / "manifest.json").read_bytes()
        dist = json.loads(raw)
        options = dist.get("cpuOptions", {})
        if (sha256(raw).hexdigest() != q["pin"] or dist["sourceCommit"] != q["source"]
                or dist["studySourceCommit"] != q["source"]):
            raise ValueError("CPU_OPTIONAL_SOURCE_MISMATCH")
        if target_intent is not None:
            proof=dist.get("storageTargets",{})
            if proof.get("protocol")!="asksolver-storage-target/1" or target_intent.get("profile") not in proof.get("profiles",[]):
                raise ValueError("CPU_STORAGE_TARGET_UNAVAILABLE")
        if native_export and options.get("nativeFreeze") != "physical-average-native/1":
            raise ValueError("CPU_NATIVE_EXPORT_UNAVAILABLE")
        if cadence is not None and options.get("adaptiveCadence") != "compact-quality-cadence/1":
            raise ValueError("CPU_ADAPTIVE_CADENCE_UNAVAILABLE")
    args = SimpleNamespace(
        action=q["action"], exe=HOME/"compact-cpu.exe", source=q["source"], pin=q["pin"],
        output=out, library=out.parent, library_bytes=quota, archive_bytes=None,
        cancel_file=cancel, mode=q["mode"], bits=q["bits"], threads=q["threads"],
        rounds=q["rounds"], memory="auto", symmetry="iso", time_ms=q["ms"],
        audit=q.get('audit', False), target=q["target"], interval=min(10, q["rounds"]),
        native_export=native_export, quality_cadence=cadence["profile"] if cadence else "fixed-target",
        quality_max_gap=cadence["maxGap"] if cadence else None,
        target_intent=target_intent,
        freeze_dir=Path(q["freezeDir"]) if q.get("freezeDir") else None,
        frozen_receipt_sha256=q.get("frozenReceiptSha256"),recovery_sha256=q.get("recoverySha256"),
    )

    post_train_started = None
    native_plan = {}
    partial_timings = {}

    def emit(stage, **event):
        nonlocal post_train_started, native_plan
        if cancel.exists() and stage not in ("saved","frozen","frozen-recovered"):
            raise InterruptedError()
        if stage == "preflight":
            p = event["result"]
            if "nodes" not in p:
                raise ValueError("unsupported-template")
            reasons = [key for key in p["blocked"] if key != "library"]
            reasons.extend(p["library"]["reasons"])
            durable = p.get("durableLibrary", {})
            reasons.extend(durable.get("reasons", []))
            disk = max(p["temporaryPeakBytes"], durable.get("estimatedFileBytes", 0))
            room = p["checks"]["memory"]["available"]
            denied = None
            if grant is not None:
                room = min(room, grant["memoryBytes"])
                # A fresh native quote is mandatory even when the desktop
                # already has a matching estimate from the previous preview.
                for reason, resource, need, available in (
                    ("memory", "ceiling", p["peakBytes"], grant["memoryBytes"]),
                    ("disk", "disk", disk, grant["diskBytes"]),
                    ("thread-limit", "cpu", max(p["activeThreads"], p.get("encoderWorkers", 1)), grant["cpuThreads"]),
                ):
                    if need > available:
                        reasons.append(reason)
                        if denied is None:
                            denied = f"RESOURCE_LIMIT {resource} {need} {available}"
            send("plan", plan=dict(
                nodes=p["nodes"], ram=p["peakBytes"], room=room,
                estimate=p["archiveEstimate"], disk=disk,
                blocked=list(dict.fromkeys(reasons)), activeThreads=p["activeThreads"],
                startStreet=p["startStreet"],
                **{key:p[key] for key in ("encoderWorkers", "serialSaveBytes", "parallelGroupBytes",
                  "spoolBytes","sourceSpoolEncoding","nativeSpoolDecodeBytes","qualityCadence","targetIntent","targetExpectation") if key in p},
            ))
            if q["action"] == "run" and (denied is not None or not p["canComplete"]):
                retire_refused_plan(args.freeze_dir, out, p.get("topologySha256"))
            if denied is not None and q["action"] != "plan":
                raise ValueError(denied)
        elif stage in ("frozen","frozen-recovered"):
            send(stage,result=event["result"])
        elif stage == "native":
            native_plan = timing_data(event["census"])
        elif stage == "allocate":
            send("running", data=native_plan)
        elif stage == "solver":
            phase, data = native_progress(event["data"])
            if phase:
                send(phase, data=data)
        elif stage in ("quality", "iteration"):
            send(stage, data=event["data"])
        elif stage == "evaluate":
            post_train_started = perf_counter()
            send("encoding")
        elif stage == "resources" and event.get("phase") == "save":
            # The actual admitted encoder width may be smaller than preflight.
            # Old workers without this optional field remain indeterminate.
            if type(event.get("encoderWorkers")) is int:
                resources = {"encoderWorkers": event["encoderWorkers"]}
                if event.get("encoderFallback") == "memory-headroom":
                    resources["encoderFallback"] = "memory-headroom"
                send("save-resources", saveResources=resources)
        elif stage == "save-progress":
            # Only the typed fields of this optional native progress event cross the bridge.
            data = event.get("data")
            if isinstance(data, dict):
                fields = ("phase", "group", "completedGroups", "totalGroups",
                          "encoderWorkers", "elapsedSeconds", "estimatedRemainingSeconds")
                try:
                    progress = {key: data[key] for key in fields}
                    # Avoid failing a valid save on a non-finite optional metric.
                    if all(not isinstance(v, float) or math.isfinite(v) for v in progress.values()):
                        send("save-progress", saveProgress=progress)
                except (KeyError, TypeError, ValueError):
                    pass
        elif stage == "write":
            send("saving", done=event["completed"], total=event["total"])
        elif stage == "publish":
            send("publishing")
        elif stage == "replay":
            send("replaying")
        elif stage == "verify":
            send("verifying")
        elif stage == "saved":
            result = event["result"]
            if result["audited"] is not args.audit:
                raise ValueError("verification")
            # Only the file just atomically published by this job may skip a second
            # full block scan. Imports always authenticate every block.
            post = perf_counter()
            # The writer has already completed. Publish known spans before
            # potentially expensive independent readback so a later readback
            # failure/cancel cannot erase actual writer evidence.
            data = partial_timings
            if post_train_started is not None:
                data["post_train_s"] = f"{post-post_train_started:.6f}"
            data.update(timing_data(result.get("nativeTimings"), NATIVE_TIMINGS))
            data.update(timing_data(result.get("saveTimings"), SAVE_TIMINGS))
            seconds = result.get("seconds")
            if isinstance(seconds, (int, float)) and math.isfinite(seconds) and seconds >= 0:
                data["writer_s"] = f"{seconds:.6f}"
            if cancel.exists():
                raise InterruptedError()
            send("readback", data=data)
            policy_only = target_intent is not None and target_intent.get("profile") == "policy-lossless-1"
            receipt = validate(out, result["manifestSha256"], fresh=True, measures=data, policy_only=policy_only)
            for key in ("manifestSha256", "gameId", "nodes", "mode", "archiveBytes"):
                if receipt[key] != result[key]:
                    raise ValueError("verification")
            data["fresh_readback_s"] = f"{perf_counter()-post:.6f}"
            if post_train_started is not None:
                data["post_train_elapsed_s"] = f"{perf_counter()-post_train_started:.6f}"
            if cancel.exists():
                raise InterruptedError()
            receipt.update(targetCbb=args.target, audited=result.get('audited',False))
            if not policy_only:
                receipt['maxRootErrorCbb']=result['maxRootErrorCbb']
            if target_intent is not None:
                if policy_only:
                    from study.policy_archive import open_policy
                    reader=open_policy
                else:
                    reader=open_study
                with reader(out,result["manifestSha256"]) as db:
                    p=db.meta["provenance"]
                    for key in ("frozenSource","frozenSourceSha256","physicalPolicySha256"):
                        if p.get(key)!=result.get(key):raise ValueError("storage source binding")
                for key in ("targetIntent","targetWitness","frozenSource","frozenSourceSha256","physicalPolicySha256","logicalPolicyBytesConsumed","sourceQuality","recoverySha256"):
                    receipt[key]=result[key]
            if args.native_export:
                if receipt.get("policySourceEncoding") != "physical-average-native/1":
                    raise ValueError("CPU_OPTIONAL_RECEIPT_MISMATCH")
                receipt["nativeFreezeRead"] = result["nativeFreezeRead"]
            if args.quality_cadence == "adaptive-v1" and receipt.get("qualityCadence",{}).get("profile") != "adaptive-v1":
                raise ValueError("CPU_OPTIONAL_RECEIPT_MISMATCH")
            send("saved", receipt=receipt, data=data)

    # One authenticated product bundle. Let the pinned adapter own frame normalization,
    # capacity, topology, independent replay and the atomic S3 publication boundary.
    try:
        candidate.run(args, q["frame"].encode("ascii"), emit)
    except Exception as exc:
        # On cancellation/failure Core may have no completed writer receipt.
        # Report measured wall time since post-training began without inventing
        # individual writer spans; the parent retains the last actual phase.
        data = dict(partial_timings)
        data.update(timing_data(getattr(args, "native_timings", None), NATIVE_TIMINGS))
        data.update(timing_data(getattr(args, "save_timings", None), SAVE_TIMINGS))
        if post_train_started is not None:
            data["post_train_elapsed_s"] = f"{perf_counter()-post_train_started:.6f}"
        message = "cancelled" if isinstance(exc, InterruptedError) else (str(exc)[:180] or type(exc).__name__)
        send("error", message=message, data=data)


if __name__=="__main__":
    try:
        main()
    except InterruptedError:
        send("error",message="cancelled")
    except Exception as exc:
        send("error",message=str(exc)[:180] or type(exc).__name__)
