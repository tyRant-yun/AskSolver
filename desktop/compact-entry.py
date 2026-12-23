"""Product adapter for the pinned Compact CPU job and the shared Study S3 writer."""
import json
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


def validate(path, digest, *, fresh=False):
    with path.open("rb") as fp:
        magic = fp.read(8)
        fp.seek(-8, 2)
        footer = fp.read()
    version = {b"RLSTUDY3": "s3", b"RLSTREAM": "s2"}.get(magic)
    if not version and footer == b"RLSTUDY1":
        version = "s1"
    if not version:
        raise ValueError("unknown format")
    with open_study(path, digest) as db:
        if not fresh and not db.verify():
            raise ValueError("checksum")
        root = db.summary([])
        meta = db.meta
        p = meta["provenance"]
        mode = meta.get("storageMode", "standard") if version=="s3" else version
        if version == "s1" and meta.get("scope") != "complete-subtree":
            raise ValueError("expected S1 subtree")
        backend = "CPU" if p.get("backend")=="compact-cpu" else "GPU" if p.get("trainingLayout") or p.get("algorithm")=="alternating-dcfr-1.5-0-2-f32/1" else "Study"
        if p.get("producer") == "gpu-direct-full/1" and p.get("quality", {}).get("method") == "physical-fp64/1":
            pct = p["quality"]["halfPct"]
            target = p.get("targetHalfPct")
            p = dict(p, halfCbb=pct*meta["spec"]["pot"]/100, scoreSource="physical",
                     targetMet=None if target is None else pct <= target)
        return dict(board=root["board"], gameId=meta["gameId"], nodes=p["nodes"],
                    source=backend, scoreSource=p.get('scoreSource'),
                    strategyEncoding=meta.get("strategyEncoding"),
                    targetCbb=p.get("targetCbb"),
                    solverTargetMet=p.get('solverTargetMet'),
                    rounds=p.get("rounds"), bits=p.get("bits"), halfCbb=p.get("halfCbb"),
                    targetMet=p.get("targetMet"), stop=p.get("stop"),
                    pot=meta["spec"]["pot"] if "spec" in meta else None,
                    mode=mode, archiveBytes=path.stat().st_size,
                    manifestSha256=digest)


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
    if q["action"] == "verify":
        send("saved", receipt=validate(out, q["digest"]))
        return
    cancel = Path(q["work"]) / "cancel"
    quota = Budget().library_bytes
    args = SimpleNamespace(
        action=q["action"], exe=HOME/"compact-cpu.exe", source=q["source"], pin=q["pin"],
        output=out, library=out.parent, library_bytes=quota, archive_bytes=None,
        cancel_file=cancel, mode=q["mode"], bits=q["bits"], threads=q["threads"],
        rounds=q["rounds"], memory="auto", symmetry="iso", time_ms=q["ms"],
        audit=q.get('audit', False), target=q["target"], interval=min(10, q["rounds"]),
    )

    def emit(stage, **event):
        if cancel.exists():
            raise InterruptedError()
        if stage == "preflight":
            p = event["result"]
            if "nodes" not in p:
                raise ValueError("unsupported-template")
            reasons = [key for key in p["blocked"] if key != "library"]
            reasons.extend(p["library"]["reasons"])
            send("plan", plan=dict(
                nodes=p["nodes"], ram=p["peakBytes"], room=p["checks"]["memory"]["available"],
                estimate=p["archiveEstimate"], disk=p["temporaryPeakBytes"],
                blocked=list(dict.fromkeys(reasons)), activeThreads=p["activeThreads"],
                startStreet=p["startStreet"],
            ))
        elif stage == "allocate":
            send("running")
        elif stage in ("quality", "iteration"):
            send(stage, data=event["data"])
        elif stage == "evaluate":
            send("check")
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
            receipt = validate(out, result["manifestSha256"], fresh=True)
            receipt.update(targetCbb=args.target, audited=result['audited'],
                           maxRootErrorCbb=result['maxRootErrorCbb'])
            send("saved", receipt=receipt)

    # One authenticated product bundle. Let the pinned adapter own frame normalization,
    # capacity, topology, independent replay and the atomic S3 publication boundary.
    candidate.run(args, q["frame"].encode("ascii"), emit)


if __name__=="__main__":
    try:
        main()
    except InterruptedError:
        send("error",message="cancelled")
    except Exception as exc:
        send("error",message=str(exc)[:180] or type(exc).__name__)
