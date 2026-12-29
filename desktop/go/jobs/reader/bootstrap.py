"""Embedded in the host. Only the PID-checked broker supplies CLI arguments."""
import json
import sys

sys.path.insert(0, sys.argv.pop(1))
from study.policy_view import open_policy, serve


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


class HybridInput:
    """End one Core scheduler. Never pass a selection to a live evaluator."""
    released = False

    def readline(self, limit):
        line = sys.stdin.buffer.readline(limit)
        if line == b"\0\n":
            self.released = True
            return b""
        return line


def hybrid(args):
    sink = sys.stdout.buffer
    while True:
        path, digest, mode = args
        if mode != "hybrid":
            return 1
        source = HybridInput()
        try:
            with open_policy(path, digest) as archive:
                serve(archive, mode, source, sink)
        except Exception as exc:
            # Preserve policy_view.main's bounded admission error envelope.
            from study.policy_views import metric_failure
            from study.view import _encode, _error, _send
            _send(sink, _encode(metric_failure(exc) or _error(exc)))
            return 1
        del archive
        if not source.released:
            return 0
        # serve_hybrid has joined its native worker and cleared subscriptions,
        # results and frontiers. The archive context has closed its handles.
        sink.write(b"\0released\n")
        sink.flush()
        line = sys.stdin.buffer.readline(32768)
        if not line:
            return 0
        args = json.loads(line)


def run():
    line = sys.stdin.buffer.readline(32768)
    if not line:
        return 0
    args = json.loads(line)
    if args[2] == "hybrid":
        return hybrid(args)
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
