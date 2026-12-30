"""Reproduce /gpu-memory/ with Python 3.14 on Windows. Requires an AskSolver-Core
checkout containing the two commits below. Run from the product repository:

    python scripts/site/reproduce-memory.py ../AskSolver-Core

Extracts the pinned, tracked sources to a temporary directory. Calls each
worker's plan command, never solve. No private ranges or device data are used.
"""
import argparse
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import random
import subprocess
import sys
import tempfile
import zipfile

CURRENT = "0b40e76c96f025662b3861d43e2572e0080f4d56"
LEGACY = "5ea7da55b22f8fcb798d9fd50eca5e739417bb5f"
INPUT_HASH = "cf352e2e4d11b386712b86edb2eeed204969a01683276dc7507baf206db54dc0"


def reference_input():
    board = ["8h", "7d", "2c"]
    deck = [v + s for v in "23456789TJQKA" for s in "cdhs" if v + s not in board]
    hands = ["".join(h) for h in combinations(deck, 2)]
    rng = random.Random(1229)
    ranges = [
        {h: round(rng.uniform(.01, 1), 4) for h in rng.sample(hands, width)}
        for width in (671, 451)
    ]
    sizes = {"flop": ["33%,75%"] * 2, "turn": ["50%,75%"] * 2,
             "river": ["33%,75%", "75%,100%"]}
    menus = {street: [{"bet": s, "raise": "60%"} for s in pair]
             for street, pair in sizes.items()}
    return dict(format="riverline-resident-flop/1", board=board, pot=2000,
                stack=9000, minBet=100, ranges=ranges, streetMenus=menus)


def check(core):
    with tempfile.TemporaryDirectory() as tmp:
        dst = Path(tmp)
        # Preserve the original Windows serialization for byte-level input identity.
        raw = json.dumps(reference_input(), indent=2).replace("\n", "\r\n").encode("utf8")
        if sha256(raw).hexdigest() != INPUT_HASH:
            raise ValueError("Synthetic input changed. Check the Python version.")
        study = dst / "synthetic.json"
        study.write_bytes(raw)
        for commit in (CURRENT, LEGACY):
            archive = dst / (commit + ".zip")
            subprocess.run(["git", "-C", str(core), "archive", "--format=zip",
                            "-o", str(archive), commit], check=True)
            with zipfile.ZipFile(archive) as z:
                z.extractall(dst / commit)
        for version, flags, expected in (
            (CURRENT, [], 9_081_755_236),
            (LEGACY, ["--river-average", "binary16"], 6_930_578_208),
            (CURRENT, ["--dcfr", "--auto-layout-v2"], 4_645_962_116),
        ):
            worker = dst / version / "cuda/worker/worker.py"
            command = [sys.executable, "-E", "-s", "-B", str(worker), "plan", str(study), *flags]
            result = json.loads(subprocess.check_output(command, cwd=worker.parent, timeout=120))
            observed = (result["ok"], result["inputSha256"], result["publicNodes"],
                        result["fp32TableBytes"], result["estimatedGpuBufferBytes"],
                        result["runtimeMarginBytes"], result["reserveBytes"])
            if observed != (True, INPUT_HASH, 2_348_076, 8_665_655_152, expected, 384 << 20, 512 << 20):
                raise ValueError(f"Mismatch for {version} {flags}: {observed}")
            print(version[:8], " ".join(flags) or "FP32", expected, f"{expected/2**30:.3f} GiB")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("core", type=Path)
    check(parser.parse_args().core.resolve())
