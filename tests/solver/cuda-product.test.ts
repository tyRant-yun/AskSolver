import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import { solverModel } from "../../contracts/solver/model-capabilities.ts";
import type {
  RealCase,
  RealJob,
  RealSpec,
} from "../../src/modules/analysis/real-domain.ts";

const enabled = process.env.RIVERLINE_REQUIRE_CUDA_TEST === "1";

test(
  "explicit hardware test: CUDA fixed result can be reopened, unsupported tree stays CPU",
  {
    skip: !enabled,
    timeout: 80_000,
  },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "riverline-real-cuda-"));
    let app = new AnalysisService(new DiskStore(directory, "local"));
    const call = async <T>(
      tool: string,
      input: Record<string, unknown> = {},
    ) => {
      const result = await app.executeAsync(tool, {
        workspaceId: "local",
        requestId: crypto.randomUUID(),
        expectedRevision: app.state.revision,
        ...input,
      });
      assert.ok(result.ok, JSON.stringify(result));
      return result.data as T;
    };
    const solve = async (street: "turn" | "river", unsupportedLead = false) => {
      const empty = () => [
        { bet: "", raise: "" },
        { bet: "", raise: "" },
      ];
      const turn = empty(),
        river = empty();
      if (street === "turn") turn[0].bet = "50%";
      river[0].bet = "100c";
      if (unsupportedLead) river[1].bet = "50%";
      const c = await call<RealCase>("real_case_create", {
        name: `isolated ${street} ${unsupportedLead ? "cpu" : "cuda"}`,
        board:
          street === "turn"
            ? ["2c", "5d", "7h", "9s"]
            : ["2c", "5d", "7h", "9s", "Jd"],
        pot: 200,
        stack: 1000,
        betPercent: "100",
        ranges: [{ AcAd: 10000, QcQd: 5000 }, { KcKd: 10000 }],
        turn: {
          kind: solverModel(8).targetModel,
          streetMenus: { flop: empty(), turn, river },
        },
      });
      const spec = await call<RealSpec>("real_spec_create", {
        caseId: c.ref.id,
        maxSeconds: 24,
        maxIterations: 5000,
        targetNashConvPotFraction: 0.005,
      });
      const preflight = await call<{
        supported: boolean;
        cpuMemory: { availableBytes: number };
      }>("real_preflight", { specId: spec.ref.id });
      assert.ok(preflight.supported && preflight.cpuMemory.availableBytes > 0);
      let j = await call<RealJob>("real_analysis_start", {
        specId: spec.ref.id, preferCuda: true,
      });
      for (
        let i = 0;
        i < 360 &&
        !["completed", "failed", "cancelled", "interrupted"].includes(j.status);
        i++
      ) {
        await wait(80);
        j = await call<RealJob>("real_analysis_get", { jobId: j.ref.id });
      }
      assert.equal(j.status, "completed", JSON.stringify(j));
      assert.ok(j.result);
      assert.equal(
        j.backend,
        unsupportedLead ? "cpu" : "cuda",
        JSON.stringify(j),
      );
      if (unsupportedLead) assert.match(j.fallbackReason ?? "", /CPU/);
      return j.result.id;
    };
    const query = (solutionId: string, path: unknown[] = []) =>
      call<{ items: { evBb: number; conditionalProbability: number }[] }>(
        "real_turn_solution_query",
        {
          solutionId,
          path,
          player: 0,
          inRangeOnly: true,
        },
      );
    try {
      const river = await solve("river");
      const r = await query(river);
      const riverEv = r.items.reduce(
        (sum, x) => sum + x.evBb * x.conditionalProbability,
        0,
      );
      assert.ok(Math.abs(riverEv - 16 / 9) < 0.02, String(riverEv));
      const turn = await solve("turn");
      await solve("river", true);
      await app.close();
      app = new AnalysisService(new DiskStore(directory, "local"));
      assert.deepEqual((await query(river)).items, r.items);
      assert.ok((await query(turn)).items.length > 0);
      const gpu = Object.values(app.state.real!.solutions).filter(
        (x) => x.gpuExecution,
      );
      assert.equal(gpu.length, 2);
      assert.ok(
        gpu.every((x) => x.quality === "target-met" && !x.cpuExecution),
      );
    } finally {
      await app.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
