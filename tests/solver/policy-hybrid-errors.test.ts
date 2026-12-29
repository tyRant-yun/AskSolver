import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { HybridReader, policyFailureDetail, standaloneMetricError } from "../../runtime/engines/policy-hybrid-reader.ts";
import type { StudyReader } from "../../runtime/engines/offline-study-reader.ts";

const digest = "d".repeat(64);

test("standalone reader validates byte bounds and keeps host sampling distinct",()=>{
  const error="private source details";
  const detail={unit:"bytes",stage:"river",required:130,limit:129};
  const low=standaloneMetricError({error,reason:"VALUE_LIMIT_HOST",limitDetail:detail},true);
  assert.equal(low.code,"POLICY_VALUE_RESOURCE_LIMIT");
  assert.deepEqual(policyFailureDetail(low),{reason:"VALUE_LIMIT_HOST",limitDetail:detail});
  const sample=standaloneMetricError({error,reason:"VALUE_HOST_SAMPLE_FAILED"},true);
  assert.equal(sample.code,"POLICY_VALUE_UNAVAILABLE");
  assert.deepEqual(policyFailureDetail(sample),{reason:"VALUE_HOST_SAMPLE_FAILED"});
  for(const item of [low,sample])assert(!item.message.includes(error));
  for(const limitDetail of [{...detail,required:129},{...detail,stage:"equity"},{...detail,group:1},detail]){
    const bad=standaloneMetricError({error,reason:limitDetail===detail?"VALUE_HOST_SAMPLE_FAILED":"VALUE_LIMIT_HOST",limitDetail},true);
    assert.equal(bad.code,"POLICY_VALUE_IDENTITY");
  }
});

// One root subscription on a scheduler that retains its pause flag after
// cancellation, as fixed-policy-hybrid/1 does. No simulated values.
class ControlStream {
  paused = false;
  cancelled = false;
  subscriptions = 0;
  lateCancel = false;
  evict: "state" | "result" | undefined;
  failure?: {status: "failed" | "resource-limit"; error: string; limitDetail?: unknown};
  available() { return true; }
  async request<T>(schema: z.ZodType<T>, command: Parameters<StudyReader["request"]>[1]) {
    switch (command.op) {
      case "subscribe":
        this.subscriptions++;
        this.cancelled = false;
        return schema.parse({subscription: String(this.subscriptions).padStart(32, "0")});
      case "state": {
        const status = this.cancelled ? "cancelled" : this.paused ? "paused" :
          this.evict === "state" ? "evicted" : this.evict === "result" ? "ready" : "running";
        return schema.parse({
          jobId: this.cancelled && this.lateCancel ? "b".repeat(32) : command.subscription,
          status, error: null, ...this.failure, archiveSha256: digest,
          physicalPath: [], seat: 0, requested: "values", evaluatorSha256: "a".repeat(64),
          bankProgress: {completed: 0, total: 49}, attempts: 1, preemptions: 0, shared: false,
          readiness: {equity: "deferred", ev: "deferred", "action-ev": "deferred"},
        });
      }
      case "pause-background": this.paused = true; break;
      case "resume-background": this.paused = false; break;
      case "cancel": this.cancelled = true; break;
      case "release": break;
      case "result": return schema.parse({result: null});
      default: throw Error("Unexpected request");
    }
    return schema.parse({ok: true});
  }
}

test("a late cancel receipt cannot acknowledge a different job", async () => {
  const control = new ControlStream();
  const reader = new HybridReader(control, digest, 1000);
  const first = await reader.rootCommand("start-root");
  control.lateCancel = true;
  await assert.rejects(reader.rootCommand("cancel"), { code: "POLICY_VALUE_IDENTITY" });
  const snapshot = reader.closeSnapshot(true);
  assert.equal(snapshot.jobId, first.jobId);
  assert.equal(snapshot.status, "error");
  assert.equal(control.subscriptions, 1);
});

test("an explicit new root after cancellation must not inherit the previous root's pause", async () => {
  const control = new ControlStream();
  const reader = new HybridReader(control, digest, 1000);
  const first = await reader.rootCommand("start-root");
  assert.equal((await reader.rootCommand("pause")).status, "paused");
  assert.equal((await reader.rootCommand("start-root")).status, "paused");
  assert.equal(control.subscriptions, 1);
  assert.equal((await reader.rootCommand("cancel")).status, "cancelled");
  const next = await reader.rootCommand("start-root");
  assert.equal(next.status, "running");
  assert.notEqual(next.jobId, first.jobId);
});

for (const step of ["state", "result"] as const) {
  test("eviction during " + step + " is distinct from denied evaluation work", async () => {
    const control = new ControlStream();
    control.evict = step;
    const reader = new HybridReader(control, digest, 1000);
    await assert.rejects(reader.read(z.never(), [], 0, "values"), {code: "POLICY_VALUE_EVICTED"});
    assert.equal(control.subscriptions, 1);
  });
}

test("a native work limit carries verified numbers independently for foreground and background", async () => {
  const limitDetail = {stage:"flop-trunk",unit:"cells",required:139,limit:138,
    nodes:12,widths:[3,5],actionSlots:43,visits:1};
  const control = new ControlStream();
  control.failure = {status:"resource-limit",error:"VALUE_LIMIT_GROUP_CELLS",limitDetail};
  const reader = new HybridReader(control,digest,1000);
  const state = await reader.rootCommand("start-root");
  assert.deepEqual(state.limitDetail,limitDetail);
  await assert.rejects(reader.read(z.never(),[],0,"values"), error => {
    assert.deepEqual(policyFailureDetail(error),{reason:control.failure!.error,limitDetail});
    return true;
  });
  for (const invalid of [{required:138},{visits:2},{widths:[-1,5]},{note:"private"}]) {
    control.failure.limitDetail = {...limitDetail,...invalid};
    await assert.rejects(reader.read(z.never(),[],0,"values"),error => {
      assert.deepEqual(policyFailureDetail(error),{});
      return true;
    });
  }
});

test("legacy and specific evaluator denials keep their categories without leaking arbitrary text", async () => {
  const known = [
    "VALUE_RESOURCE_LIMIT", "VALUE_LIMIT_WORKSPACE", "VALUE_LIMIT_GROUP_CELLS",
    "VALUE_LIMIT_TOTAL_CELLS", "VALUE_LIMIT_FRONTIER", "VALUE_LIMIT_HOST",
    "VALUE_LIMIT_RESULT", "VALUE_ALLOCATION_FAILED", "VALUE_HOST_SAMPLE_FAILED", "VALUE_READ_FAILED",
  ];
  for (const error of [...known, "private worker diagnostics"]) {
    const failed = error === "VALUE_HOST_SAMPLE_FAILED" || error === "VALUE_READ_FAILED";
    const control = new ControlStream();
    control.failure = {status: failed ? "failed" : "resource-limit", error};
    const reader = new HybridReader(control, digest, 1000);
    const root = await reader.rootCommand("start-root");
    const reason = known.includes(error) ? error : "VALUE_RESOURCE_LIMIT";
    assert.equal(root.status, failed ? "error" : "resource-limit");
    assert.equal(root.error, reason);
    await assert.rejects(reader.read(z.never(), [], 0, "values"), (e: unknown) => {
      assert.deepEqual(policyFailureDetail(e), {reason});
      return e instanceof Error && "code" in e &&
        e.code === (failed ? "POLICY_VALUE_UNAVAILABLE" : "POLICY_VALUE_RESOURCE_LIMIT");
    });
  }
  assert.deepEqual(policyFailureDetail(Object.assign(Error("private"), {reason: "VALUE_LIMIT_HOST"})), {});
});
