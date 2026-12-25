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
    assert bridge.timing_data(missing, bridge.SAVE_TIMINGS) == {}
assert bridge.timing_data({"worker_path":"/private", "flush_wall_s": True,
                           "fsync_wall_s": float("inf"), "spool_read_wall_s": -0.1},
                          bridge.SAVE_TIMINGS) == {}
assert bridge.timing_data({"source_logical_bank_bytes":120000000001,
    "dense_evaluation_bytes":230000000000,"owned_policy_banks":49,
    "policy_copy_bytes":0,"policy_copy_wall_s":0.002,"archive_packet_bytes":400025},
    bridge.SAVE_TIMINGS) == {"source_logical_bank_bytes":"120000000001.000000",
    "dense_evaluation_bytes":"230000000000.000000","owned_policy_banks":"49.000000",
    "policy_copy_bytes":"0.000000","policy_copy_wall_s":"0.002000","archive_packet_bytes":"400025.000000"}
assert bridge.timing_data({"owned_policy_banks":0.5,"policy_copy_bytes":2**53,
    "dense_evaluation_bytes":True,"source_logical_bank_bytes":-1},bridge.SAVE_TIMINGS)=={}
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
    emit("resources", phase="save", encoderWorkers=1, encoderFallback="memory-headroom",
         memory=1234, disk=5678)
    emit("save-progress", data=dict(phase="prepare-frozen", group=None, completedGroups=0,
        totalGroups=None, encoderWorkers=2, elapsedSeconds=0, estimatedRemainingSeconds=None,
        localFile="hidden"))
    emit("save-progress", data=dict(phase="write-bank", group=3, completedGroups=3,
        totalGroups=50, encoderWorkers=2, elapsedSeconds=12, estimatedRemainingSeconds=188))
    emit("save-progress", data=dict(phase="write-bank", group=3, completedGroups=3,
        totalGroups=50, encoderWorkers=2, elapsedSeconds=float("nan"), estimatedRemainingSeconds=188))
    emit("write", completed=49, total=2402)
    emit("publish")
    emit("saved", result={"audited":False,"manifestSha256":"synthetic",
                          "maxRootErrorCbb":None,"seconds":3.25,"gameId":"game","nodes":3,"mode":"full","archiveBytes":123,
                          "nativeTimings":{"train_s":5,"freeze_s":6},
                          "saveTimings":{"group_native_eval_task_s":4.5,"raw_prepare_wall_s":0.1,"raw_eval_wall_s":1.0,
                              "fsync_wall_s":0,"source_logical_bank_bytes":120000000001,"dense_evaluation_bytes":230000000000,"owned_policy_banks":49,"policy_copy_bytes":0,"policy_copy_wall_s":0.002,"archive_packet_bytes":400025,"password":"hidden"}})

candidate.run=synthetic
def validate(path, digest, *, fresh=False, measures=None, policy_only=False):
    assert policy_only is False and fresh is True
    assert fresh is True and digest=="synthetic"
    measures.update(fresh_open_s="0.010000", fresh_root_summary_s="0.020000")
    return dict(manifestSha256=digest, gameId="game", nodes=3, mode="full", archiveBytes=123)
bridge.validate=validate
sys.stdin=io.StringIO(json.dumps(dict(action="run", output="unopened", work="uncreated",
    source="pinned", pin="test", mode="full", bits=16, threads=2,
    rounds=1, ms=1000, target=0, frame="not a real solve")))
bridge.main()
def failing(args, frame, emit):
    emit("evaluate")
    emit("write", completed=49, total=2402)
    args.native_timings={"train_s":5,"freeze_s":7}
    args.save_timings={"raw_eval_wall_s":0.2}
    raise InterruptedError()
candidate.run=failing
sys.stdin=io.StringIO(json.dumps(dict(action="run", output="unopened", work="uncreated",
    source="pinned", pin="test", mode="standard", bits=8, threads=2,
    rounds=1, ms=1000, target=0, frame="not a real solve")))
bridge.main()
def complete_but_bad_readback(args, frame, emit):
    emit("evaluate")
    emit("write", completed=1, total=1)
    emit("saved", result={"audited":False,"manifestSha256":"synthetic",
                          "maxRootErrorCbb":None,"seconds":2.5,
                          "gameId":"game","nodes":3,"mode":"full","archiveBytes":123})
def unreadable(path, digest, *, fresh=False, measures=None, policy_only=False):
    assert policy_only is False and fresh is True
    measures["fresh_open_s"]="0.100000"
    raise ValueError("verification")
bridge.validate=unreadable
candidate.run=complete_but_bad_readback
sys.stdin=io.StringIO(json.dumps(dict(action="run", output="unopened", work="uncreated",
    source="pinned", pin="test", mode="full", bits=8, threads=2,
    rounds=1, ms=1000, target=0, frame="not a real solve")))
bridge.main()
`;
  const python = process.platform === "win32" ? "python" : "python3";
  const events = execFileSync(python, ["-B", "-c", script], {
    encoding: "utf8",
  })
    .trim()
    .split(/\r?\n/)
    .map(JSON.parse);
  const failed = events.splice(-4);
  assert.deepEqual(
    failed.map((x) => x.stage),
    ["encoding", "saving", "readback", "error"],
  );
  assert.equal(failed[3].message, "verification");
  assert.equal(failed[2].data.writer_s, "2.500000");
  assert.equal(failed[3].data.writer_s, "2.500000");
  assert.equal(failed[3].data.fresh_open_s, "0.100000");
  assert.ok(!("fresh_root_summary_s" in failed[3].data));
  const cancelled = events.splice(-3);
  assert.deepEqual(
    cancelled.map((x) => x.stage),
    ["encoding", "saving", "error"],
  );
  assert.equal(cancelled[2].message, "cancelled");
  assert.deepEqual(Object.keys(cancelled[2].data).sort(), ["freeze_s","post_train_elapsed_s","raw_eval_wall_s","train_s"]);
  assert.equal(cancelled[2].data.raw_eval_wall_s,"0.200000");
  assert.equal(cancelled[2].data.freeze_s,"7.000000");
  assert.ok(Number(cancelled[2].data.post_train_elapsed_s) >= 0);
  assert.deepEqual(
    events.map((x) => x.stage),
    [
      "running",
      "running",
      "iteration",
      "quality",
      "check",
      "check",
      "check",
      "freezing",
      "freezing",
      "encoding",
      "save-resources",
      "save-progress",
      "save-progress",
      "saving",
      "publishing",
      "readback",
      "saved",
    ],
  );
  assert.equal(events[0].data.plan_s, "0.500000");
  assert.equal(events.find((x) => x.data?.train_s).data.train_s, "5.000000");
  assert.equal(events.find((x) => x.data?.checks_s).data.checks_s, "1.000000");
  assert.equal(events.find((x) => x.data?.freeze_s).data.freeze_s, "6.000000");
  assert.equal(events.find((x) => x.stage === "saving").done, 49);
  assert.deepEqual(events.find((x) => x.stage === "save-resources").saveResources,
    {encoderWorkers:1,encoderFallback:"memory-headroom"});
  const phases = events.filter((x) => x.stage === "save-progress");
  assert.equal(phases.length,2);
  assert.equal(phases[0].saveProgress.totalGroups,null);
  assert.equal(phases[0].saveProgress.estimatedRemainingSeconds,null);
  assert.equal(phases[1].saveProgress.completedGroups,3);
  assert(!("localFile" in phases[0].saveProgress));
  assert.deepEqual(Object.keys(events.at(-1).data).sort(), [
    "archive_packet_bytes",
    "dense_evaluation_bytes",
    "freeze_s",
    "fresh_open_s",
    "fresh_readback_s",
    "fresh_root_summary_s",
    "fsync_wall_s",
    "group_native_eval_task_s",
    "owned_policy_banks",
    "policy_copy_bytes",
    "policy_copy_wall_s",
    "post_train_elapsed_s",
    "post_train_s",
    "raw_eval_wall_s",
    "raw_prepare_wall_s",
    "source_logical_bank_bytes",
    "train_s",
    "writer_s",
  ]);
  assert.equal(events.at(-1).data.group_native_eval_task_s, "4.500000");
  assert.equal(events.at(-1).data.fsync_wall_s, "0.000000");
  assert.equal(events.at(-1).data.source_logical_bank_bytes,"120000000001.000000");
  assert.equal(events.at(-1).data.dense_evaluation_bytes,"230000000000.000000");
  assert.equal(events.at(-1).data.owned_policy_banks,"49.000000");
  assert.equal(events.at(-1).data.policy_copy_bytes,"0.000000");
  assert.equal(events.at(-1).data.policy_copy_wall_s,"0.002000");
  assert.equal(events.at(-1).data.archive_packet_bytes,"400025.000000");
  assert.equal(events.at(-1).data.writer_s, "3.250000");
  assert.ok(Number(events.at(-1).data.post_train_s) >= 0);
});
