import { createServer } from "node:http";
import { once } from "node:events";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { HybridReader } from "../../runtime/engines/policy-hybrid-reader.ts";
import { researchService } from "../../runtime/research/service.ts";
import {
  numericProof,
  numericGapText,
  type NumericPlan,
} from "../../runtime/research/numeric-coach.ts";
import { failureForTool } from "../../runtime/research/turn-recovery.ts";

const studyId = "d".repeat(64);
async function failure(status: string, error: string) {
  const reader = new HybridReader(
    {
      available: () => true,
      request: async (schema, req: any) =>
        schema.parse(
          req.op === "subscribe"
            ? { subscription: "b".repeat(32) }
            : req.op === "release"
              ? { ok: true }
              : {
                  jobId: "1".repeat(32),
                  status,
                  error,
                  archiveSha256: studyId,
                  physicalPath: [],
                  seat: 0,
                  requested: "values",
                  evaluatorSha256: "f".repeat(64),
                  readiness: {
                    ev: "deferred",
                    equity: "deferred",
                    "action-ev": "deferred",
                  },
                  bankProgress: { completed: 0, total: 49 },
                  attempts: 1,
                  preemptions: 0,
                  shared: false,
                },
        ),
    },
    studyId,
    500,
  );
  const service = researchService(
    {
      hasArchive: async () => true,
      research: () => reader.read(z.never(), [], 0, "values"),
    } as unknown as OfflineStudies,
    () => true,
  );
  try {
    const result = await service.call(
      "node.inspect",
      { studyId, path: [], includeValues: true },
      false,
    );
    assert(!result.ok);
    return result;
  } finally {
    await service.close();
  }
}
test("native limits retain the exact reason through assistant proof and user text", async () => {
  for (const [reason, copy] of [
    ["VALUE_LIMIT_GROUP_CELLS", "单组"],
    ["VALUE_LIMIT_TOTAL_CELLS", "总计算量"],
    ["VALUE_LIMIT_RESULT", "输出"],
    ["VALUE_LIMIT_WORKSPACE", "工作空间"],
  ]) {
    const result = await failure("resource-limit", reason);
    assert.equal(result.code, "POLICY_VALUE_RESOURCE_LIMIT");
    assert.equal(result.reason, reason);
    const code = numericProof({} as NumericPlan, result).code;
    assert.match(numericGapText(code, "zh"), new RegExp(copy));
    assert.doesNotMatch(numericGapText(code, "zh"), /内存/);
  }
});
test("cancel, eviction, unknown and private worker output stay distinct", async () => {
  const bad = await failure("resource-limit", "D:/private/hand.rls key=secret");
  assert.equal(bad.reason, "VALUE_RESOURCE_LIMIT");
  assert.doesNotMatch(JSON.stringify(bad), /private|secret/);
  assert.equal(
    (await failure("failed", "VALUE_HOST_SAMPLE_FAILED")).reason,
    "VALUE_HOST_SAMPLE_FAILED",
  );
  assert.equal((await failure("evicted", "")).code, "POLICY_VALUE_EVICTED");
  assert.equal((await failure("cancelled", "")).code, "POLICY_VALUE_CANCELLED");
  assert.equal(failureForTool("POLICY_VALUE_CANCELLED"), "cancelled");
  assert.equal(failureForTool("POLICY_VALUE_IDENTITY"), "stale-context");
});

test("local EV on a hand class keeps the reader issue and releases the cancelled subscriber", async (t) => {
  const c = new AbortController();
  let begin!: (s: AbortSignal | undefined) => void, release!: () => void;
  const started = new Promise<AbortSignal | undefined>((resolve) => {
    begin = resolve;
  });
  const stopped = new Promise<void>((resolve) => {
    release = resolve;
  });
  let wait = false;
  const coach = embeddedAgent(
    async (op, input, compute, local) => {
      assert.equal(op, "range.analyze");
      assert.equal(compute, false);
      assert.equal((input as any).includeValues, true);
      if (wait) {
        begin(local?.signal);
        const signal = local?.signal;
        if (signal) {
          signal.addEventListener("abort", () => release(), {
            once: true,
          });
          await stopped;
          assert.throws(() => local?.guardRead?.());
        }
      }
      return {
        ok: false,
        code: "POLICY_VALUE_RESOURCE_LIMIT",
        reason: "VALUE_LIMIT_HOST",
        message: "do not forward secret details",
      };
    },
    () => true,
  );
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    await coach.serve(JSON.parse(raw), res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    c.abort();
    release();
    server.closeAllConnections();
    server.close();
    coach.close();
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  const send = () =>
    fetch("http://127.0.0.1:" + address.port, {
      method: "POST",
      signal: c.signal,
      body: JSON.stringify({
        action: "inspect-class",
        studyId,
        path: [],
        seat: 0,
        board: ["Jh", "9d", "2d", "3c"],
        hand: "77",
        values: true,
      }),
    });
  const result = (await (await send()).json()) as any;
  assert.equal(result.ok, false);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  assert.equal(result.issue, "VALUE_LIMIT_HOST");
  assert.match(result.message, /提交余量/);
  wait = true;
  const request = send()
    .then((r) => r.text())
    .catch(() => undefined);
  const signal = await started;
  assert(signal && !signal.aborted);
  c.abort();
  await request;
  await Promise.race([
    stopped,
    once(AbortSignal.timeout(1500), "abort").then(() =>
      assert.fail("read subscription retained"),
    ),
  ]);
  assert(signal.aborted);
});
