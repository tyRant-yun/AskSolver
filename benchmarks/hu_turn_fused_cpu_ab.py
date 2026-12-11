"""Short, paired real-turn kernel diagnostic; never emits a solution."""
import argparse
import ctypes
import json
import re
import subprocess
import time
from ctypes import wintypes
from pathlib import Path


def cpu_ms(process):
    get_times = ctypes.WinDLL("kernel32", use_last_error=True).GetProcessTimes
    get_times.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
    get_times.restype = wintypes.BOOL
    values = [wintypes.FILETIME() for _ in range(4)]
    if not get_times(int(process._handle), *(ctypes.byref(x) for x in values)):
        raise ctypes.WinError(ctypes.get_last_error())
    total = sum((x.dwHighDateTime << 32) | x.dwLowDateTime for x in values[2:])
    return total / 10_000


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("fixture", type=Path)
    args = parser.parse_args()
    case = json.loads(args.fixture.read_bytes())
    expected = [{"bet": "33%,75%", "raise": "@1:2.5x"}] * 2
    assert len(case["board"]) == 4
    assert all(case["streetMenus"][street] == expected for street in ("turn", "river"))
    range_rows = [",".join(f"{hand}:{weight}" for hand, weight in r.items())
                  for r in case["ranges"]]
    menu = "1/3300,7500/3300,7500/@1:25000x/@1:25000x"
    payload = "\n".join(map(str, (",".join(case["board"]), case["pot"], case["stack"],
                                   100, *range_rows, menu, menu, 20, 0))) + "\n"
    quality = None
    for rule in ("focus", "fused", "fused", "focus"):
        frame = (f"riverline-turn-trial-dcfr-{rule}/1\n" + payload).encode("ascii")
        start = time.perf_counter()
        with subprocess.Popen(
            [str(args.binary.resolve()), "--memory-limit", str(1 << 30),
             "turn-factored-trial-stdin"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW,
        ) as process:
            try:
                artifact, trace = process.communicate(frame, timeout=95)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate()
                raise SystemExit(f"{rule} 20-round diagnostic timed out")
            wall = (time.perf_counter() - start) * 1_000
            cpu = cpu_ms(process)
        match = re.search(rb"progress\t20\t([^\t]+)\ttrain_ms=(\d+)\taudit_ms=(\d+)", trace)
        if not (process.returncode == 2 and not artifact and match and
                b"target not reached" in trace):
            raise SystemExit(f"{rule} did not reach the diagnostic boundary cleanly")
        if quality is None:
            quality = match[1]
        assert quality == match[1], "fixed-round quality differs"
        print(json.dumps({"rule": rule, "rounds": 20, "quality_cbb": float(match[1]),
                          "train_ms": int(match[2]), "audit_ms": int(match[3]),
                          "wall_ms": round(wall, 3), "process_cpu_ms": cpu}), flush=True)


if __name__ == "__main__":
    main()
