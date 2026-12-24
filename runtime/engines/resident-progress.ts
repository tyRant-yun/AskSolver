import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

export type ResidentProgress = {
  stage: "preflight" | "prepare" | "train" | "save" | "verify" | "audit" | "recover" | "open" | "evaluate";
  rounds: number;
  limit: number;
  nodes?: number;
  reachedTarget?: boolean;
  jobId?: string;
  canCancelTraining?: boolean;
};
export type ProgressSink = (progress: ResidentProgress) => void;

// The pinned worker exposes a blocking run_checkpoints. Observe its counter
// without splitting batches or adding evaluations. Solver._advance updates
// rounds only after cuStreamSynchronize. stdout remains the worker receipt.
// All arguments, including the verified absolute worker path, are passed
// separately. No game or user input is interpolated into this launcher.
export const observeTraining = `
import os, sys, threading
sys.argv.pop(0)
sys.path.insert(0, os.path.dirname(sys.argv[0]))
import worker

# The worker normally checks the same marker during save and recovery too.
# Fence the marker in this process, not just in the UI: stdout/stderr and
# the HTTP cancel request can arrive in either order at the last checkpoint.
trained = threading.Event()
phase_gate = threading.Lock()
execute = worker.execute
class TrainingMarker:
    def __init__(self, marker):
        self.marker = marker
    def exists(self):
        with phase_gate:
            return not trained.is_set() and self.marker.exists()
def controlled(args, cleanup):
    if args.cmd == "solve" and args.cancel is not None:
        args.cancel = TrainingMarker(args.cancel)
    return execute(args, cleanup)
worker.execute = controlled

run = worker.run_checkpoints

def observed(solver, schedule, target):
    done = threading.Event()
    def sample():
        last = -1
        while not done.is_set():
            n = solver.rounds
            if n != last:
                print("rl-progress train", n, file=sys.stderr, flush=True)
                last = n
            done.wait(0.2)
    thread = threading.Thread(target=sample, daemon=True)
    thread.start()
    try:
        curve, reason = run(solver, schedule, target)
        with phase_gate:
            trained.set()
    finally:
        done.set()
        thread.join()
    stage = "target" if reason == "gpu-checkpoint-target" else "save"
    print("rl-progress", stage, curve[-1]["rounds"], file=sys.stderr, flush=True)
    return curve, reason

worker.run_checkpoints = observed
sys.exit(worker.main())
`;

// Ignore unrelated stderr and never forward arbitrary process output to a UI.
export function watchTraining(
  stderr: Readable,
  limit: number,
  nodes: number,
  send: ProgressSink,
) {
  let previous = -1,
    ended = false, exportPhase = 0, reachedTarget = false;
  const lines = createInterface({ input: stderr, crlfDelay: Infinity });
  lines.on("line", (line) => {
    const match = /^rl-progress (train|save|target|audit|recover) ([0-9]{1,4})$/.exec(line);
    if (!match) return;
    const rounds = Number(match[2]);
    if (rounds > limit || rounds < previous) return;
    if (match[1] === "audit" || match[1] === "recover") {
      const rank = match[1] === "audit" ? 1 : 2;
      if (ended && rounds === previous && rank > exportPhase) {
        exportPhase = rank;
        send({ stage: match[1], rounds, limit, nodes, reachedTarget });
      }
      return;
    }
    if (ended) return;
    ended = match[1] !== "train";
    reachedTarget = match[1] === "target";
    if (!ended && rounds === previous) return;
    previous = rounds;
    send({
      stage: ended ? "save" : "train",
      rounds,
      limit,
      nodes,
      reachedTarget,
    });
  });
}
