"""Opt-in 15-node CPU study. Same archive semantics, no GPU or large tree.

Run the bundled interpreter with -I -B, an exact compact-cpu.exe, and a
dedicated writable output folder. A new temporary dir is used for each probe.
The Packed8 result is diagnostic, not a gate requiring known regression.
"""
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

frame = (b"riverline-flop-capacity/1\n2c,7d,Jh,9s,4c\n500\n1000\n100\n"
         b"AdAc:1,QdQc:0.5\nAhAc:1,KdKc:1\n-\n-\n1/7500/7500/jam/jam\n")
exe, output = map(Path, sys.argv[1:])
assert exe.is_absolute() and exe.name == "compact-cpu.exe"
output.mkdir(parents=True, exist_ok=True)


def run(bits, target, rounds, interval):
    with TemporaryDirectory(dir=output) as work:
        p = subprocess.run([str(exe), "study-v2", str(bits), "1", str(rounds), "256", "iso",
                            "5000", str(target), str(interval), "0"], input=frame, cwd=work,
                           capture_output=True, timeout=12)
        log = p.stdout.decode()
        assert p.returncode == 0, (p.returncode, p.stderr.decode(), log)
        nodes = int(re.search(r"nodes=(\d+)", log)[1])
        assert 0 < nodes < 100, "Not the bounded diagnostic fixture"
        scores = [(int(i), float(v)) for i, v in re.findall(r"checked=(\d+) half_cbb=([\d.]+)", log)]
        stop = re.search(r"stop=(\w+) target_met=(\w+)", log).groups()
        actual_rounds = int(re.search(r"rounds=(\d+) train_s=", log)[1])
        return dict(bits=bits, target=target, nodes=nodes, scores=scores, stop=stop,
                    rounds=actual_rounds, best=min(v for _, v in scores), final=scores[-1][1], raw=log)


precision = [run(bits, 0.5, 1000, 10) for bits in (8, 16, 32)]
assert all(r["stop"] == ("target", "true") for r in precision[1:]), precision
base = run(32, 1e-9, 1, 1)
score = base["scores"][0][1]
assert score > 0.0001
above, below = run(32, score + 0.0001, 1, 1), run(32, score - 0.0001, 1, 1)
assert above["stop"] == ("target", "true") and below["stop"] == ("rounds", "false")
(output / "precision-and-stop.json").write_text(json.dumps(dict(precision=precision, above=above, below=below), indent=2))
