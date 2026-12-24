import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRuntime } from "../../runtime/server.ts";
import { readRangeComparison } from "../../src/modules/analysis/range-comparison-client.ts";
import type {
  RealCase,
  RealSpec,
  RealJob,
} from "../../src/modules/analysis/real-domain.ts";

test("range comparison: actual concurrent write between session and immutable load retries with a fresh revision", async () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-range-client-"));
  const runtime = startRuntime({ directory, workspaceId: "local", port: 0 });
  await once(runtime.server, "listening");
  const address = runtime.server.address();
  assert(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const originalFetch = globalThis.fetch;
  const call = async <T>(
    tool: string,
    input: Record<string, unknown> = {},
  ): Promise<T> => {
    const reply = await runtime.service.executeAsync(tool, {
      workspaceId: "local",
      expectedRevision: runtime.service.state.revision,
      requestId: crypto.randomUUID(),
      ...input,
    });
    assert(reply.ok, JSON.stringify(reply));
    return reply.data as T;
  };
  try {
    const c = await call<RealCase>("real_case_create", {
      name: "并发读取",
      board: ["2c", "3d", "7h", "9s", "Jc"],
      pot: 200,
      stack: 500,
      betPercent: "50",
      ranges: [{ AcAd: 3712.5 }, { KhKd: 10000 }],
    });
    const spec = await call<RealSpec>("real_spec_create", {
      caseId: c.ref.id,
      maxIterations: 100,
      maxSeconds: 1,
    });
    let job = await call<RealJob>("real_analysis_start", {
      specId: spec.ref.id,
    });
    // The test exercises revision-conflict recovery, not solver throughput.
    const deadline = performance.now() + 30_000;
    while (
      !["completed", "failed", "cancelled", "interrupted"].includes(job.status)
    ) {
      assert.ok(
        performance.now() < deadline,
        `Timed out waiting for fixture job ${job.ref.id}; last status: ${job.status}`,
      );
      await new Promise((r) => setTimeout(r, 10));
      job = await call("real_analysis_get", { jobId: job.ref.id });
    }
    assert.equal(job.status, "completed", job.error);
    let conflicted = false,
      loads = 0;
    globalThis.fetch = async (input, init) => {
      if (
        typeof input === "string" &&
        input === "/api/analysis/call" &&
        typeof init?.body === "string" &&
        JSON.parse(init.body).tool === "real_solution_load"
      ) {
        loads++;
        if (!conflicted) {
          conflicted = true;
          await call("real_range_preset_save", {
            name: "并发后台写入",
            weights: { AcAd: 5000 },
          });
        }
      }
      return originalFetch(
        typeof input === "string" && input.startsWith("/")
          ? origin + input
          : input,
        init,
      );
    };
    const result = await readRangeComparison({
      solutionId: job.result!.id,
      path: [],
    });
    assert.equal(loads, 2);
    assert.equal(result.series.length, 2);
    assert.equal(result.series[0].rows.length, 1);
    assert.equal(result.series[0].rows[0].conditionalProbability, 1);
    assert.equal(result.series[0].rows[0].equity, 1);
    await assert.rejects(
      readRangeComparison({
        solutionId: job.result!.id,
        path: [],
        cancelled: () => true,
      }),
      /已取消/,
    );
    assert.equal(loads, 2, "cancelled reads never enqueue another native load");
  } finally {
    globalThis.fetch = originalFetch;
    await runtime.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
