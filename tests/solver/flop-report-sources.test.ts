import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore, hash } from "../../runtime/store.ts";
import type {
  RealCase,
  RealJob,
  RealSolution,
  RealSpec,
} from "../../src/modules/analysis/real-domain.ts";

type Catalog = {
  sources: { solution: { id: string }; quality: RealSolution["quality"] }[];
  checkedBoards?: { board: string[]; coverage: number; hasSaved: boolean }[];
  candidate?: { hasSaved: boolean };
};

test(
  "exact cross-flop check reaches beyond recent discovery and ranks compatible fixed results",
  {
    timeout: 30000,
  },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "riverline-flop-lookup-"));
    const workspaceId = "flop-lookup";
    const service = new AnalysisService(new DiskStore(dir, workspaceId));
    const call = async <T>(tool: string, input: Record<string, unknown>) => {
      const result = await service.executeAsync(tool, {
        workspaceId,
        requestId: crypto.randomUUID(),
        expectedRevision: service.state.revision,
        ...input,
      });
      assert.ok(result.ok, JSON.stringify(result));
      return result.data as T;
    };
    const check = { bet: "", raise: "" };
    const solve = async (board: string[], pot = 200) => {
      const c = await call<RealCase>("real_case_create", {
        name: "exact lookup " + board.join(" "),
        board,
        pot,
        stack: 1000,
        betPercent: "50",
        ranges: [{ AcAd: 10000 }, { KcKd: 10000 }],
        turn: {
          kind: "hu-general-postflop/8",
          streetMenus: {
            flop: [check, check],
            turn: [check, check],
            river: [check, check],
          },
        },
      });
      const spec = await call<RealSpec>("real_spec_create", {
        caseId: c.ref.id,
        maxIterations: 12,
        maxSeconds: 15,
        allowFlopBoardBlocking: true,
      });
      const start = await call<RealJob>("real_analysis_start", {
        specId: spec.ref.id,
      });
      for (let i = 0; i < 100; i++) {
        const job = await call<RealJob>("real_analysis_get", {
          jobId: start.ref.id,
        });
        if (job.status === "completed") {
          assert.ok(job.result);
          return service.state.real!.solutions[job.result.id];
        }
        assert.ok(
          !["failed", "cancelled", "interrupted"].includes(job.status),
          job.error || job.status,
        );
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw Error("native tiny flop did not finish");
    };
    try {
      const anchor = await solve(["2c", "3d", "7h"]);
      const old = await solve(["As", "4d", "8h"]);
      const otherPot = await solve(["6s", "8d", "Th"], 300);
      const initial = await call<Catalog>("real_flop_report_sources", {
        solutionId: anchor.ref.id,
      });
      assert.ok(
        initial.sources.some((row) => row.solution.id === old.ref.id),
        JSON.stringify({
          initially: initial,
          anchors: [anchor, old].map(
            ({
              queryModel,
              engineCommit,
              binaryHash,
              metricDefinition,
              quality,
            }) => ({
              queryModel,
              engineCommit,
              binaryHash,
              metricDefinition,
              quality,
            }),
          ),
        }),
      );
      const solutions = service.state.real!.solutions;
      const seeded = (
        original: RealSolution,
        id: string,
        quality: RealSolution["quality"],
        exploitabilityBb: number,
      ) => ({
        ...original,
        ref: { ...original.ref, id, contentHash: hash(id) },
        quality,
        exploitabilityBb,
      });
      // Only metadata in this isolated test workspace is seeded to control recency
      // and quality ordering. The tested board, range and spec blobs are real.
      solutions[old.ref.id] = {
        ...old,
        quality: "target-met",
        exploitabilityBb: 0.0005,
      };
      const olderButWorse = seeded(old, "old-worse", "target-met", 0.001);
      const budget = seeded(old, "old-budget", "budget-exhausted", 0.0001);
      solutions[olderButWorse.ref.id] = olderButWorse;
      solutions[budget.ref.id] = budget;
      const wrongIdentity = seeded(
        old,
        "wrong-implementation",
        "target-met",
        0,
      );
      solutions[wrongIdentity.ref.id] = {
        ...wrongIdentity,
        binaryHash: "f".repeat(64),
      };
      for (let i = 0; i < 61; i++) {
        const repeated = seeded(
          otherPot,
          "outside-recent-" + i,
          "target-met",
          0,
        );
        solutions[repeated.ref.id] = repeated;
      }

      const recent = await call<Catalog>("real_flop_report_sources", {
        solutionId: anchor.ref.id,
      });
      assert.deepEqual(
        recent.sources.map((item) => item.solution.id),
        [anchor.ref.id],
      );
      const target = await call<Catalog>("real_flop_report_sources", {
        solutionId: anchor.ref.id,
        candidateBoard: ["8h", "As", "4d"],
      });
      assert.equal(target.candidate?.hasSaved, true, JSON.stringify(target));
      assert.deepEqual(
        target.sources.map((item) => item.solution.id),
        [anchor.ref.id, old.ref.id],
      );
      const checked = await call<Catalog>("real_flop_report_sources", {
        solutionId: anchor.ref.id,
        candidateBoards: [
          ["4d", "8h", "As"],
          ["6s", "8d", "Th"],
          ["Ac", "Ad", "2h"],
        ],
      });
      assert.deepEqual(
        checked.checkedBoards?.map((board) => board.hasSaved),
        [true, false, false],
      );
      assert.ok(
        (checked.checkedBoards?.[1].coverage ?? 0) > 0,
        "other economics is not zero coverage",
      );
      assert.equal(checked.checkedBoards?.[2].coverage, 0);
      assert.deepEqual(
        target.sources.map((item) => item.solution.id),
        [anchor.ref.id, old.ref.id],
      );
      assert.equal(target.sources[1].quality, "target-met");
    } finally {
      service.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
