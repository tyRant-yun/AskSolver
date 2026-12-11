import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { startRuntime } from "../../runtime/server.ts";
import { solverModel } from "../../contracts/solver/model-capabilities.ts";
import { allCombos, legalCombo } from "../../src/modules/analysis/content.ts";
import type { Reply } from "../../src/modules/analysis/domain.ts";
import type {
  RealCase,
  RealJob,
  RealSpec,
} from "../../src/modules/analysis/real-domain.ts";

test(
  "capped multi-size HU solves cancel, drain, restart and retry over the product HTTP API",
  { timeout: 60_000 },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "riverline-capped-cancel-"));
    const workspaceId = "capped-cancel-http";
    let runtime: ReturnType<typeof startRuntime> | undefined;
    let base: string;
    const launch = async () => {
      runtime = startRuntime({ directory, workspaceId, port: 0, serve: true });
      await once(runtime.server, "listening");
      const address = runtime.server.address();
      assert(address && typeof address !== "string");
      base = "http://127.0.0.1:" + address.port;
    };
    const call = async <T>(
      tool: string,
      input: Record<string, unknown> = {},
    ): Promise<T> => {
      for (let tries = 0; tries < 8; tries++) {
        const session = await fetch(base + "/api/analysis/session");
        assert.equal(session.status, 200);
        const { token, revision } = await session.json();
        const result = await fetch(base + "/api/analysis/call", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Riverline-Session": token,
          },
          body: JSON.stringify({
            tool,
            input: {
              workspaceId,
              requestId: crypto.randomUUID(),
              expectedRevision: revision,
              ...input,
            },
          }),
        });
        const reply: Reply = await result.json();
        if (!reply.ok && reply.code === "REVISION_CONFLICT") continue;
        assert(reply.ok, JSON.stringify(reply));
        return reply.data as T;
      }
      throw Error("could not get stable HTTP workbench revision");
    };
    const get = (job: RealJob) =>
      call<RealJob>("real_analysis_get", { jobId: job.ref.id });
    const terminal = ["cancelled", "completed", "failed", "interrupted"];
    const observe = async (
      job: RealJob,
      predicate: (job: RealJob) => boolean,
    ) => {
      for (let sample = 0; sample < 300; sample++) {
        job = await get(job);
        if (predicate(job) || terminal.includes(job.status)) break;
        await wait(25);
      }
      return job;
    };
    const progress = async (job: RealJob) => {
      const observed = await observe(
        job,
        (j) => j.status === "running" && j.iterations >= 1,
      );
      assert.equal(observed.status, "running", JSON.stringify(observed));
      assert(observed.iterations >= 1, JSON.stringify(observed));
    };
    const cancel = async (job: RealJob) => {
      await call<RealJob>("real_analysis_cancel", { jobId: job.ref.id });
      const stopped = await observe(job, (j) => terminal.includes(j.status));
      assert.equal(stopped.status, "cancelled", JSON.stringify(stopped));
      assert.equal(stopped.result, undefined);
      return stopped;
    };
    try {
      await launch();
      const board = ["2c", "7d", "Jh", "4s"];
      const legal = allCombos.filter((combo) => legalCombo(combo, board));
      const ranges = [0, 1].map((side) =>
        Object.fromEntries(
          legal.filter((_, i) => i % 8 === side).map((combo) => [combo, 10000]),
        ),
      );
      const c = await call<RealCase>("real_case_create", {
        name: "capped multi-size cancellation regression",
        board,
        pot: 800,
        stack: 3200,
        betPercent: "50",
        ranges,
        turn: {
          kind: solverModel(9).targetModel,
          streetMenus: {
            flop: [
              { bet: "", raise: "@0:" },
              { bet: "", raise: "@0:" },
            ],
            turn: [
              { bet: "25%,50%,75%", raise: "@1:2.5x" },
              { bet: "33%,66%", raise: "@1:2.5x" },
            ],
            river: [
              { bet: "50%", raise: "@0:" },
              { bet: "50%", raise: "@0:" },
            ],
          },
        },
      });
      const spec = (targetNashConvPotFraction: number, maxIterations: number) =>
        call<RealSpec>("real_spec_create", {
          caseId: c.ref.id,
          maxSeconds: 30,
          maxIterations,
          targetNashConvPotFraction,
        });
      const start = (s: RealSpec) =>
        call<RealJob>("real_analysis_start", { specId: s.ref.id });
      const retry = (j: RealJob) =>
        call<RealJob>("real_analysis_retry", { jobId: j.ref.id });
      const fixed = await spec(1e-9, 100000);
      const preview = await spec(2e-9, 1);
      const check = await call<{ supported: boolean; reason?: string }>(
        "real_preflight",
        { specId: fixed.ref.id },
      );
      assert(check.supported, check.reason);

      const first = await start(fixed);
      await progress(first);
      const pending = await start(preview);
      assert.equal((await get(pending)).status, "queued");
      const dropped = await cancel(pending);
      assert.deepEqual(
        dropped.events.map(({ status }) => status),
        ["queued", "cancelled"],
      );
      const cancelled = await cancel(first);
      assert(Number.isFinite(cancelled.cancelLatencyMs));

      const second = await retry(first);
      assert.deepEqual(second.spec, fixed.ref);
      await progress(second);
      await runtime!.close();
      runtime = undefined;
      await launch();
      assert.equal((await get(second)).status, "interrupted");
      const third = await retry(second);
      assert.deepEqual(third.spec, fixed.ref);
      assert.equal(third.attempt, second.attempt + 1);
      await progress(third);
      await cancel(third);

      // Semantics: the same capped tree still exposes all sizes and only one raise.
      const completed = await observe(await retry(pending), (j) =>
        terminal.includes(j.status),
      );
      assert.equal(completed.status, "completed", JSON.stringify(completed));
      assert(completed.result);
      const query = (steps: Array<number | string>) =>
        call<{ node: { actions: string[]; board: string[] } }>(
          "real_turn_solution_query",
          {
            solutionId: completed.result!.id,
            player: 0,
            path: steps.map((step) =>
              typeof step === "number"
                ? { kind: "action", index: step }
                : { kind: "deal", card: step },
            ),
          },
        );
      const root = await query([]);
      assert.deepEqual(root.node.actions, [
        "Check",
        "Bet(200)",
        "Bet(400)",
        "Bet(600)",
      ]);
      const facing = await query([2]);
      const raise = facing.node.actions.indexOf("Raise(1000)");
      assert(raise >= 0, JSON.stringify(facing.node.actions));
      const capped = await query([2, raise]);
      assert.deepEqual(capped.node.actions, ["Fold", "Call"]);
      const river = await query([0, 0, "3c"]);
      assert.deepEqual(river.node.board, [...board, "3c"]);
      assert.deepEqual(river.node.actions, ["Check", "Bet(400)"]);
      const cappedRiver = await query([0, 0, "3c", 1]);
      assert.deepEqual(cappedRiver.node.actions, ["Fold", "Call"]);
    } finally {
      await runtime?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
