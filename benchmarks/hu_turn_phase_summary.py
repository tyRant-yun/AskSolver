"""Summarize sampled fused solver phases. Ratios are estimates, not CPU counters."""
import argparse
import json
from pathlib import Path


def summarize(path: Path) -> dict:
    phases = []
    train_ms = None
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        tag, *fields = line.split("\t")
        if tag == "phase":
            phases.append({k: int(v) for k, v in (f.split("=") for f in fields)})
        elif tag == "progress":
            train_ms = int(fields[2].split("=")[1])
    if not phases or not train_ms:
        raise ValueError(f"no fused timing samples in {path.name}")
    seconds = train_ms / 1_000
    result = {
        "rounds": phases[-1]["round"],
        "train_wall_s": seconds,
        "count": {},
        "estimated_phase_s": {},
        "estimated_fraction_of_training": {},
    }
    for key in ("show", "fold", "decision", "chance", "normalize", "reach", "combine", "update"):
        if f"{key}_n" in phases[0]:
            result["count"][key] = sum(v[f"{key}_n"] for v in phases)
        duration = sum(v[f"{key}_ns"] for v in phases) * 64 / 1e9
        result["estimated_phase_s"][key] = duration
        result["estimated_fraction_of_training"][key] = duration / seconds
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("log", type=Path)
    print(json.dumps(summarize(parser.parse_args().log), indent=2))
