"""Embedded in the host. Only the PID-checked broker supplies CLI arguments."""
import json
import sys

sys.path.insert(0, sys.argv.pop(1))
from study.policy_view import main, open_policy, serve


class StrategyInput:
    """A private NUL prefix ends the current serve loop before the next open."""
    next_args = None

    def readline(self, limit):
        line = sys.stdin.buffer.readline(limit)
        if line.startswith(b"\0"):
            if not line.endswith(b"\n"):
                raise ValueError("truncated selection")
            self.next_args = json.loads(line[1:])
            return b""
        return line


def run():
    line = sys.stdin.buffer.readline(32768)
    if not line:
        return 0
    args = json.loads(line)
    if args[2] == "hybrid":
        return main(args)
    while args:
        path, digest, mode = args
        if mode != "strategy":
            return 1
        source = StrategyInput()
        with open_policy(path, digest) as archive:
            serve(archive, mode, source, sys.stdout.buffer)
        # Drop the closed study and its per-archive caches before rebinding.
        del archive
        args = source.next_args
    return 0


raise SystemExit(run())
