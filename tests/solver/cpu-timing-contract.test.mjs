import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Synthetic events from the pinned worker; no executable, archive or solver calls.
test("CPU bridge distinguishes native freeze from save and preserves measured timing fields", () => {
  const script = String.raw`
import importlib.util, io, json, sys, types
from pathlib import Path

study = types.ModuleType("study")
candidate = types.ModuleType("study.candidate")
capacity = types.ModuleType("study.capacity")
capacity.Budget = lambda: types.SimpleNamespace(library_bytes=0)
store = types.ModuleType("study.store")
store.open_study = lambda *_: (_ for _ in ()).throw(AssertionError("Unexpected archive open"))
study.candidate = candidate
sys.modules.update(study=study, **{"study.candidate": candidate, "study.capacity": capacity, "study.store": store})
spec = importlib.util.spec_from_file_location("bridge", Path("desktop/compact-entry.py"))
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)
assert bridge.timing_data({"train_s": "10", "checks_s":"NaN", "freeze_s":"-1",
                           "audit_s":"infinity", "password": "hidden"}) == {"train_s":"10.000000"}

# Compatibility: old or malformed optional metadata must not fail a successful job.
for missing in (None, [], False, "unknown", {}):
    assert bridge.timing_data(missing, bridge.FULL_SAVE_TIMINGS) == {}
assert bridge.timing_data({"worker_path":"/private", "flush_wall_s": True,
                           "fsync_wall_s": float("inf"), "spool_read_wall_s": -0.1},
                          bridge.FULL_SAVE_TIMINGS) == {}
def synthetic(args, frame, emit):
    emit("native", census={"plan_s":"0.5"})
    emit("allocate")
    emit("solver", data={"prepare_s":"1.4"})
    emit("iteration", data={"iteration":"1"})
    emit("quality", data={"checked":"1","half_cbb":"0.1"})
    emit("solver", data={"rounds":"1","train_s":"5"})
    emit("solver", data={"stop":"rounds","checks_s":"1"})
    emit("solver", data={"audit_s":"0.2"})
    emit("solver", data={"replay_and_final_s":"0.3"})
    emit("solver", data={"freeze_s":"6"})
    emit("evaluate")
    emit("write", completed=49, total=2402)
    emit("publish")
    emit("saved", result={"audited":False,"manifestSha256":"synthetic",
                          "maxRootErrorCbb":None,"seconds":3.25,
                          "saveTimings":{"group_native_eval_task_s":4.5,
                              "fsync_wall_s":0,"password":"hidden"}})

candidate.run=synthetic
def validate(path, digest, *, fresh=False):
    assert fresh is True and digest=="synthetic"
    return {}
bridge.validate=validate
sys.stdin=io.StringIO(json.dumps(dict(action="run", output="unopened", work="uncreated",
    source="pinned", pin="test", mode="full", bits=16, threads=2,
    rounds=1, ms=1000, target=0, frame="not a real solve")))
bridge.main()
`;
  const python = process.platform === "win32" ? "python" : "python3";
  const events = execFileSync(python, ["-B", "-c", script], { encoding: "utf8" })
    .trim().split(/\r?\n/).map(JSON.parse);
  assert.deepEqual(events.map((x) => x.stage), [
    "running", "running", "iteration", "quality", "check", "check", "check",
    "freezing", "freezing", "encoding", "saving", "publishing", "readback", "saved",
  ]);
  assert.equal(events[0].data.plan_s, "0.500000");
  assert.equal(events.find((x) => x.data?.train_s).data.train_s, "5.000000");
  assert.equal(events.find((x) => x.data?.checks_s).data.checks_s, "1.000000");
  assert.equal(events.find((x) => x.data?.freeze_s).data.freeze_s, "6.000000");
  assert.equal(events.find((x) => x.stage === "saving").done, 49);
  assert.deepEqual(Object.keys(events.at(-1).data).sort(), [
    "fresh_readback_s", "fsync_wall_s", "group_native_eval_task_s", "post_train_s", "writer_s",
  ]);
  assert.equal(events.at(-1).data.group_native_eval_task_s, "4.500000");
  assert.equal(events.at(-1).data.fsync_wall_s, "0.000000");
  assert.equal(events.at(-1).data.writer_s, "3.250000");
  assert.ok(Number(events.at(-1).data.post_train_s) >= 0);
});
