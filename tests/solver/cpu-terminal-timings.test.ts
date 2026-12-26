import assert from "node:assert/strict";
import test from "node:test";
import { cpuTerminalTimings } from "../../runtime/engines/compact-trial.ts";

test("terminal diagnostics preserve measured integer byte/count extents and seconds without inventing unknown values", () => {
  const observed = {
    source_logical_bank_bytes: "120000000001.000000",
    dense_evaluation_bytes: "230000000000.000000",
    owned_policy_banks: "49.000000",
    policy_copy_bytes: "0.000000",
    policy_copy_wall_s: "0.002000",
    archive_packet_bytes: "400025.000000",
    file_write_wall_s: "0.751000",
    privatePath: "ignored"
  };
  assert.deepEqual(cpuTerminalTimings(observed),{
    source_logical_bank_bytes:120000000001,dense_evaluation_bytes:230000000000,
    owned_policy_banks:49,policy_copy_bytes:0,policy_copy_wall_s:0.002,
    archive_packet_bytes:400025,file_write_wall_s:0.751
  });
  assert.deepEqual(cpuTerminalTimings(undefined),{});
  assert.deepEqual(cpuTerminalTimings({owned_policy_banks:"0.5",archive_packet_bytes:"",policy_copy_bytes:Number.MAX_SAFE_INTEGER+1,
    dense_evaluation_bytes:true,source_logical_bank_bytes:"-1",policy_copy_wall_s:null}),{});
});
