"""Compare two turn-policy exports without retaining either table in RAM.

Same frozen request only. Byte comparisons cover topology, ranges, and actions;
policy differences alone are not a substitute for independent quality replay.
"""
import json
from itertools import zip_longest
import math
from pathlib import Path
import sys


def compare(reference, candidate):
    rows = values = 0
    maximum = absolute = 0.0
    large = root_values = 0
    root_max = root_absolute = 0.0
    rounds = []
    gaps = []
    with Path(reference).open("rb") as a, Path(candidate).open("rb") as b:
        for x, y in zip_longest(a, b):
            assert x is not None and y is not None
            if x.startswith(b"turn-policy\t"):
                u, v = x.split(), y.split()
                assert u[:2] == v[:2]
                rounds = [int(u[2]), int(v[2])]
            elif x.startswith(b"values\t"):
                u, v = x.split(), y.split()
                assert u[0] == v[0] and len(u) == len(v)
                gaps = [float(u[-1]), float(v[-1])]
            elif x.startswith(b"policy\t"):
                arow, brow = x.split(), y.split()
                assert arow[:3] == brow[:3] and len(arow) == len(brow)
                diffs = [abs(float(v) - float(w)) for v,w in zip(arow[3:],brow[3:])]
                assert all(math.isfinite(d) for d in diffs)
                rows += 1
                values += len(diffs)
                maximum = max(maximum, max(diffs))
                absolute += sum(diffs)
                large += sum(d >= 0.1 for d in diffs)
                if arow[1] == b"0":
                    root_values += len(diffs)
                    root_max = max(root_max, max(diffs))
                    root_absolute += sum(diffs)
            else:
                assert x == y, "tree or range changed"
    assert rounds and gaps and rows and root_values
    return {"rounds": rounds, "policy_rows": rows, "action_probabilities": values,
            "mean_abs_probability_delta": absolute / values, "max_abs_probability_delta": maximum,
            "deltas_ge_0p1": large, "root_action_probabilities": root_values,
            "root_mean_abs_delta": root_absolute / root_values, "root_max_abs_delta": root_max,
            "native_gap_cbb": gaps}


if __name__ == "__main__":
    print(json.dumps(compare(*sys.argv[1:]), sort_keys=True))
