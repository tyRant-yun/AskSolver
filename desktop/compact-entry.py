"""Product adapter for the pinned Compact CPU job and the shared Study S3 writer."""
import json
from pathlib import Path
import shutil
import sys
from types import SimpleNamespace

HOME = Path(__file__).resolve().parent / "compact"
sys.path.insert(0, str(HOME / "solver"))

from study import candidate, compact, archive
from study.capacity import Budget, MIB
from study.store import open_study


def send(stage, **fields):
    print(json.dumps(dict(stage=stage, **fields), allow_nan=False), flush=True)


def validate(path, digest):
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
        if not db.verify():
            raise ValueError("checksum")
        root = db.summary([])
        meta = db.meta
        p = meta["provenance"]
        mode = meta.get("storageMode", "standard") if version=="s3" else version
        if version == "s1" and meta.get("scope") != "complete-subtree":
            raise ValueError("expected S1 subtree")
        backend = "CPU" if p.get("backend")=="compact-cpu" else "GPU" if p.get("algorithm")=="alternating-dcfr-1.5-0-2-f32/1" else "Study"
        return dict(board=root["board"], gameId=meta["gameId"], nodes=p["nodes"],
                    source=backend,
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
    job = Path(q["work"])
    cancel = job / "cancel"
    frame = q["frame"].encode("ascii")
    mode = q["mode"]
    # Per-mode size targets are advisory. The shared library and actual disk
    # remain hard bounds for both the planner and the atomic writer.
    quota = Budget().library_bytes
    budget = Budget(library=out.parent, study_bytes=quota)
    args = SimpleNamespace(exe=HOME/"compact-cpu.exe", bits=q["bits"],
        threads=q["threads"], memory="auto", symmetry="iso", time_ms=q["ms"],
        target=q["target"], interval=min(10,q["rounds"]),archive_bytes=quota)
    def emit(stage, **kw):
        if cancel.exists():
            raise InterruptedError()
        if stage in ("quality","iteration"):
            send(stage, **kw)
        elif stage == "solver" and "train_s" in kw["data"]:
            send("check", **kw)
    preview = job/"plan"
    preview.mkdir()
    p = candidate.plan(args,frame,preview,emit)
    if "nodes" not in p:
        raise ValueError("unsupported-template")
    game, tree = compact.geometry(frame)
    estimate = archive.estimate(tree, mode)
    space = budget.plan(out, mode, estimate)
    del game, tree
    # The native process exits before encoding. Budget live planes plus the S3
    # encoder and decoder, not the discarded S2 whole-file directory.
    memory = max(p["trainBytes"]+max(p["replayBytes"],p["restoreBytes"])+p["controllerBytes"],
                 p["evaluationBytes"] + p["largestBankBytes"] + 192*MIB,
                 p["templateBytes"] + 256*MIB)
    disk = p["spoolBytes"] + 128*MIB
    local = out.drive.lower()==job.drive.lower()
    if local:
        disk += estimate
    room = min(candidate.available(),int(p["native"]["budget"]))
    reasons = list(dict.fromkeys("library byte limit" if why=="study byte limit" else why
                                 for why in space["reasons"]))
    if memory>room or p["native"]["admitted"] != "true": reasons.append("memory")
    if disk>shutil.disk_usage(job).free: reasons.append("disk")
    plan = dict(nodes=p["nodes"],ram=memory,room=room,estimate=estimate,
                disk=disk if local else disk+estimate,blocked=reasons)
    send("plan",plan=plan)
    if reasons or q["action"]=="plan":
        return
    emit("begin")
    send("running")
    _, stats = candidate.worker(args,frame,job,q["rounds"],emit)
    if candidate.digest(job/"topology.tsv")!=p["topologySha256"] or (job/"policy.f32").stat().st_size!=p["spoolBytes"]:
        raise ValueError("identity")
    if candidate.available()<p["evaluationBytes"]+p["largestBankBytes"]+192*MIB:
        raise ValueError("memory")
    prov = dict(sourceCommit=q["source"],candidateSha256=q["pin"],
                exeSha256=candidate.digest(args.exe),bits=args.bits,threads=args.threads,
                rounds=int(stats["rounds"]),stop=stats["stop"],targetCbb=args.target,
                evCbb=json.loads(stats["physical_ev"]),brCbb=json.loads(stats["physical_br"]),
                halfCbb=float(stats["half_cbb"]),symmetry=args.symmetry,
                targetMet=float(stats["half_cbb"])<=args.target)
    send("saving",rounds=prov["rounds"],halfCbb=prov["halfCbb"])
    receipt=compact.save_shared(frame,job,out,prov,mode=mode,budget=budget,
        cancel=cancel.exists,progress=lambda i,n:send("saving",done=i,total=n))
    send("verifying")
    receipt.update(validate(out,receipt["manifestSha256"]),stop=prov["stop"],
                   targetMet=prov["targetMet"],targetCbb=args.target)
    send("saved",receipt=receipt)


if __name__=="__main__":
    try:
        main()
    except InterruptedError:
        send("error",message="cancelled")
    except Exception as exc:
        send("error",message=str(exc)[:180] or type(exc).__name__)
