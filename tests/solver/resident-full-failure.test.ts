import test from "node:test";
import assert from "node:assert/strict";
import { classifyFullFailure } from "../../runtime/engines/resident-recovery.ts";
test("released worker failure envelopes keep distinct diagnoses; no unverified recovery promise", () => {
  const cases = [
    ["training", "rejected", "GPU quality target missed", "CUDA_FULL_QUALITY"],
    ["save", "save-rejected", "insufficient host commit for direct Full", "CUDA_FULL_MEMORY"],
    ["save", "save-rejected", "physical block exceeds size contract", "CUDA_FULL_BLOCK_LIMIT"],
    ["save", "save-rejected", "library byte limit, insufficient free disk", "CUDA_FULL_DISK"],
    ["save", "save-rejected", "unexpected S3 digest", "CUDA_FULL_SAVE_FAILED"],
    ["save", "save-io", "unrelated read error on disk", "CUDA_FULL_SAVE_IO"],
    ["save", "save-timeout", "insufficient free disk", "CUDA_SAVE_TIMEOUT"],
    ["recovery", "recovery-timeout", "", "CUDA_RECOVERY_TIMEOUT"],
    ["training", "timeout", "", "CUDA_TIMEOUT"],
    ["save", "cancelled", "", "CUDA_CANCELLED"],
    ["training", "rejected", "unknown error", "CUDA_WORKER_FAILED"],
    ["save", "save-rejected", "some other byte limit", "CUDA_FULL_SAVE_FAILED"],
  ] as const;
  for (const [phase, code, message, expected] of cases) {
    assert.equal(classifyFullFailure({phase, code, message}), expected, message);
  }
});

import {pendingFullPublicationCode} from "../../runtime/engines/resident-full.ts";
import {OfflineReaderDeadline} from "../../runtime/engines/offline-study-reader.ts";
test("publication errors are separate from worker save failure, without trusting raw exception text",()=>{
  assert.equal(pendingFullPublicationCode(new OfflineReaderDeadline()),"CUDA_FULL_READER_TIMEOUT");
  assert.equal(pendingFullPublicationCode(new Error("CUDA_FULL_INVALID")),"CUDA_FULL_BINDING_REJECTED");
  assert.equal(pendingFullPublicationCode(new Error("unknown host path")),"CUDA_FULL_RECOVERY_READY");
});
