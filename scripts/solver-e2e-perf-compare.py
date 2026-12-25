"""Offline compare of two successful, same frozen-policy performance receipts."""
import argparse
import importlib.util
import json
from pathlib import Path

spec=importlib.util.spec_from_file_location("perf_gate",Path(__file__).with_name("solver-e2e-perf-gate.py"))
gate=importlib.util.module_from_spec(spec);spec.loader.exec_module(gate)

def compare(old,new):
    gate.validate(old);gate.validate(new)
    shared=("sourceManifestSha256","sourceBytes","sourceFormat","sourceRole","gameSpecSha256",
            "rangeSha256","legalTreeSha256","physicalNodes","physicalActionCells","widths")
    for key in shared:
        gate.check(old["identity"][key]==new["identity"][key],"different frozen input: "+key)
    for key in ("unit","status","value","target","actualRounds"):
        gate.check(old["quality"][key]==new["quality"][key],"different source quality: "+key)
    for key in ("platform","cpu","logicalCpu"):
        gate.check(old["host"].get(key)==new["host"].get(key),"different host: "+key)
    same_scope=old["scope"]==new["scope"]
    same_mode=old["identity"]["archiveMode"]==new["identity"]["archiveMode"]
    result=dict(schema="asksolver-e2e-perf-comparison/1",sourceManifestSha256=old["identity"]["sourceManifestSha256"],
        sameFrozenInput=True, sameScope=same_scope, sameArchiveMode=same_mode,
        interpretation="Equivalent endpoints only when scope and physical archive semantics match. "
        "Different modes provide different data; absolute timing/size observations are not proof of equivalent functionality.",
        baseline=dict(runId=old["runId"],core=old["identity"]["coreCommit"],scope=old["scope"],mode=old["identity"]["archiveMode"]),
        candidate=dict(runId=new["runId"],core=new["identity"]["coreCommit"],scope=new["scope"],mode=new["identity"]["archiveMode"]),
        diskBytes=dict(source=old["disk"]["sourceBytes"],baseline=old["disk"]["finalBytes"],candidate=new["disk"]["finalBytes"]),
        stages=[],resourceObservations=dict(
            baseline={k:old["resources"].get(k) for k in ("peakRssBytes","peakPrivateBytes","cpuSeconds","wallSeconds")},
            candidate={k:new["resources"].get(k) for k in ("peakRssBytes","peakPrivateBytes","cpuSeconds","wallSeconds")}))
    for a,b in zip(old["stages"],new["stages"],strict=True):
        result["stages"].append(dict(stage=a["stage"],
            baselineSeconds=a["seconds"],candidateSeconds=b["seconds"],
            baselineMethod=a["method"],candidateMethod=b["method"],
            comparable=same_scope and same_mode and a["status"]==b["status"]=="measured" and a["method"]==b["method"]))
    return result

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("baseline",type=Path);p.add_argument("candidate",type=Path);p.add_argument("--out",type=Path)
    a=p.parse_args()
    result=compare(json.loads(a.baseline.read_text(encoding="utf-8")),json.loads(a.candidate.read_text(encoding="utf-8")))
    text=json.dumps(result,indent=2,allow_nan=False)
    if a.out:a.out.write_text(text,encoding="utf-8")
    else:print(text)
