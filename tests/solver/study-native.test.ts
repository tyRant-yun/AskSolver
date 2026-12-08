import { z } from "zod";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import { validateRealState } from "../../runtime/analysis/real-validation.ts";
import { initialStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import {
  chanceReportMean,
  reportRow,
  type ChanceReportRow,
} from "../../src/modules/analysis/chance-report.ts";
import {
  summarizeRange,
  type RangeDistributionRow,
} from "../../src/modules/analysis/range-distribution.ts";
import type {
  RealCase,
  RealSpec,
  RealJob,
  RealSolution,
  ResearchView,
} from "../../src/modules/analysis/real-domain.ts";
import type { StudyRecord } from "../../src/modules/analysis/study-library.ts";
import type { TurnPath } from "../../contracts/solver/turn.ts";

test(
  "independent study native: real source, full conditional river report, immutable copy, restart and backup",
  { timeout: 40000 },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "riverline-study-native-"));
    let service = new AnalysisService(new DiskStore(directory, "local"));
    const raw = (tool: string, input: Record<string, unknown> = {}) =>
      service.executeAsync(tool, {
        workspaceId: "local",
        expectedRevision: service.state.revision,
        requestId: crypto.randomUUID(),
        ...input,
      });
    const call = async <T>(
      tool: string,
      input: Record<string, unknown> = {},
    ): Promise<T> => {
      const reply = await raw(tool, input);
      assert(reply.ok, JSON.stringify(reply));
      return reply.data as T;
    };
    type Page = {
      solution: { contentHash: string };
      node: {
        kind: string;
        actor: 0 | 1 | null;
        board: string[];
        actions: string[];
        chanceCards: { card: string; probability: number | null }[];
      };
      items: RangeDistributionRow[];
      total: number;
      nextOffset: number | null;
    };
    const started = performance.now();
    try {
      const source = await call<{
        status: string;
        node: {
          policySemanticsCertified: boolean;
          children: { candidateProbability: number }[];
        };
        actionEvBb: null;
      }>("real_study_source_query", {
        sourceId: "cfr-old-100bb-limp",
        path: [0],
        combo: "AhAs",
      });
      const sourceMs = performance.now() - started;
      assert.equal(source.status, "hash-verified-and-queried");
      assert.equal(source.actionEvBb, null);
      assert.equal(source.node.policySemanticsCertified, false);
      assert(
        Math.abs(
          source.node.children.reduce((n, v) => n + v.candidateProbability, 0) -
            1,
        ) < 1e-12,
      );
      const c = await call<RealCase>("real_case_create", {
        name: "独立转河牌真实验收",
        board: ["2c", "3d", "7h", "9s"],
        pot: 200,
        stack: 500,
        betPercent: "50",
        turn: { kind: "hu-turn/4", turnBets: [0, 0], riverBets: [100, 100] },
        ranges: [
          { AcAd: 3712.5, QcQd: 10000 },
          { KhKd: 10000, JcJd: 5012.5 },
        ],
      });
      const spec = await call<RealSpec>("real_spec_create", {
        caseId: c.ref.id,
        maxIterations: 100,
        maxSeconds: 2,
      });
      const beforeSolve = performance.now();
      let job = await call<RealJob>("real_analysis_start", {
        specId: spec.ref.id,
      });
      while (
        !["completed", "failed", "cancelled", "interrupted"].includes(
          job.status,
        )
      ) {
        await new Promise((r) => setTimeout(r, 20));
        job = await call("real_analysis_get", { jobId: job.ref.id });
      }
      assert.equal(job.status, "completed", job.error);
      const solveMs = performance.now() - beforeSolve;
      const solution = await call<RealSolution>("real_solution_load", {
        solutionId: job.result!.id,
      });
      const path: TurnPath = [
        { kind: "action", index: 0 },
        { kind: "action", index: 0 },
      ];
      const chance = await call<Page>("real_turn_solution_query", {
        solutionId: solution.ref.id,
        path,
        limit: 100,
      });
      assert.equal(chance.node.kind, "chance");
      assert.equal(chance.node.chanceCards.length, 48);
      const rows: ChanceReportRow[] = [];
      const queryStarted = performance.now();
      for (const card of chance.node.chanceCards) {
        const next = [...path, { kind: "deal", card: card.card }];
        const a = await call<Page>("real_turn_solution_query", {
          solutionId: solution.ref.id,
          path: next,
          player: 0,
          limit: 100,
        });
        const b = await call<Page>("real_turn_solution_query", {
          solutionId: solution.ref.id,
          path: next,
          player: 1,
          limit: 100,
        });
        assert.equal(a.solution.contentHash, solution.ref.contentHash);
        assert.equal(a.nextOffset, null);
        assert.equal(b.nextOffset, null);
        rows.push(
          reportRow(
            card.card,
            card.probability,
            [
              { label: "OOP", rows: a.items },
              { label: "IP", rows: b.items },
            ],
            a.node.actions,
            a.node.actor,
          ),
        );
      }
      const reportMs = performance.now() - queryStarted;
      assert(Math.abs(rows.reduce((n, v) => n + v.probability!, 0) - 1) < 1e-6);
      assert.notEqual(chanceReportMean(rows, 48, "ev0"), null);
      assert(
        Math.abs(
          chanceReportMean(rows, 48, "eq0")! -
            summarizeRange(chance.items).meanEquity!,
        ) < 1e-6,
      );
      const view: ResearchView = {
        solution: solution.ref,
        path: [],
        turnPath: path,
        labels: ["过牌", "过牌"],
        player: 0,
        hero: "AcAd",
        hand: "AA",
        metric: "strategy",
        showAll: false,
        offset: 0,
        report: {
          path,
          labels: ["过牌", "过牌"],
          sort: "ev0",
          descending: true,
        },
      };
      const draft = {
        ...initialStudyDraft,
        name: c.name,
        model: "turn",
        board: c.board.join(" "),
        pot: "2",
        stack: "5",
        turnOop: "0",
        turnIp: "0",
        riverOop: "1",
        riverIp: "1",
        oop: "AcAd:37.125 QcQd:100",
        ip: "KhKd:100 JcJd:50.125",
        streetMenus: JSON.stringify(initialStudyDraft.streetMenus),
      };
      const study = await call<StudyRecord>("real_study_save", {
        name: "真实独立研究",
        input: { draft, caseRef: c.ref, view },
      });
      const copy = await call<StudyRecord>("real_study_save", {
        name: "另一个输入",
        copiedFrom: solution.ref,
        input: { draft: { ...draft, oop: "AcAd:20", turnOop: "1" } },
      });
      assert.notEqual(study.id, copy.id);
      assert.equal(copy.input.view, undefined);
      validateRealState(service.state);
      await call("real_range_preset_save", {
        name: "真实小数预设",
        weights: { AcAd: 3712.5 },
      });
      const exported = await call<{ ref: { id: string } }>("workspace_export");
      const backup: unknown = JSON.parse(
        service.store
          .getBytes(service.state.artifacts[exported.ref.id].hash)
          .toString(),
      );
      await call("workspace_import", { backup });
      service.close();
      service = new AnalysisService(new DiskStore(directory, "local"));
      assert.deepEqual(
        await call("real_study_get", { studyId: study.id }),
        JSON.parse(JSON.stringify(study)),
      );
      const presets = await call<{
        name: string;
        weights: Record<string, number>;
      }>("real_range_preset_get", { name: "真实小数预设" });
      assert.equal(presets.weights.AcAd, 3712.5);
      const loaded = await call<RealSolution>("real_solution_load", {
        solutionId: solution.ref.id,
      });
      assert.equal(loaded.ref.contentHash, solution.ref.contentHash);
      // One immutable real flop solution supplies both the full turn domain and a river domain.
      const flopCase = await call<RealCase>("real_case_create", {
        name: "同解全转河牌域",
        board: ["9h", "8h", "2c"],
        pot: 200,
        stack: 500,
        betPercent: "50",
        turn: {
          kind: "hu-flop/5",
          flopBets: [0, 0],
          turnBets: [0, 0],
          riverBets: [0, 0],
        },
        ranges: [{ JhTh: 10000 }, { AcAd: 10000 }],
      });
      const flopSpec = await call<RealSpec>("real_spec_create", {
        caseId: flopCase.ref.id,
        maxIterations: 1,
        maxSeconds: 2,
      });
      let flopJob = await call<RealJob>("real_analysis_start", {
        specId: flopSpec.ref.id,
      });
      while (
        !["completed", "failed", "cancelled", "interrupted"].includes(
          flopJob.status,
        )
      ) {
        await new Promise((r) => setTimeout(r, 20));
        flopJob = await call("real_analysis_get", { jobId: flopJob.ref.id });
      }
      assert.equal(flopJob.status, "completed", flopJob.error);
      const fullFlopSolution = flopJob.result!;
      async function fullDomain(path: TurnPath) {
        const parent = await call<Page>("real_turn_solution_query", {
          solutionId: fullFlopSolution.id,
          path,
          player: 0,
          limit: 100,
        });
        assert.equal(parent.node.kind, "chance");
        const result: ChanceReportRow[] = [];
        for (const card of parent.node.chanceCards) {
          const next = [...path, { kind: "deal", card: card.card }];
          const a = await call<Page>("real_turn_solution_query", {
            solutionId: fullFlopSolution.id,
            path: next,
            player: 0,
            limit: 100,
          });
          const b = await call<Page>("real_turn_solution_query", {
            solutionId: fullFlopSolution.id,
            path: next,
            player: 1,
            limit: 100,
          });
          assert.equal(a.solution.contentHash, fullFlopSolution.contentHash);
          assert.equal(b.solution.contentHash, fullFlopSolution.contentHash);
          result.push(
            reportRow(
              card.card,
              card.probability,
              [
                { label: "OOP", rows: a.items },
                { label: "IP", rows: b.items },
              ],
              a.node.actions,
              a.node.actor,
            ),
          );
        }
        assert(
          Math.abs(
            chanceReportMean(result, result.length, "eq0")! -
              summarizeRange(parent.items).meanEquity!,
          ) < 1e-6,
        );
        assert(
          Math.abs(result.reduce((n, v) => n + v.probability!, 0) - 1) < 1e-6,
        );
        return result;
      }
      const flopPath: TurnPath = [
        { kind: "action", index: 0 },
        { kind: "action", index: 0 },
      ];
      const turnDomain = await fullDomain(flopPath);
      const riverDomain = await fullDomain([
        ...flopPath,
        { kind: "deal", card: "2d" },
        { kind: "action", index: 0 },
        { kind: "action", index: 0 },
      ]);
      assert.equal(turnDomain.length, 45);
      assert.equal(riverDomain.length, 44);
      for (const blocked of ["Jh", "Th", "Ac", "Ad"])
        assert(!turnDomain.some((row) => row.card === blocked));
      const summary = z
        .object({
          memoryBytes: z.number().nonnegative(),
          elapsedMs: z.number().nonnegative(),
        })
        .passthrough()
        .parse(
          JSON.parse(
            service.store
              .getBytes(service.state.artifacts[solution.summary.id].hash)
              .toString(),
          ),
        );
      const blob = join(
        directory,
        "blobs",
        service.state.artifacts[solution.native.id].hash,
      );
      const originalBytes = readFileSync(blob);
      rmSync(blob);
      const catalog = await call<{ items: { id: string; status: string }[] }>(
        "real_study_list",
      );
      assert.equal(
        catalog.items.find((v) => v.id === study.id)?.status,
        "missing-artifact",
      );
      assert.equal(
        (await raw("real_solution_load", { solutionId: solution.ref.id })).ok,
        false,
      );
      writeFileSync(blob, Buffer.alloc(originalBytes.length));
      assert.equal(
        (await raw("real_solution_load", { solutionId: solution.ref.id })).ok,
        false,
      );
      writeFileSync(blob, originalBytes);
      assert.equal(
        (
          await call<RealSolution>("real_solution_load", {
            solutionId: solution.ref.id,
          })
        ).ref.contentHash,
        solution.ref.contentHash,
      );
      const missing = structuredClone(service.state);
      delete missing.real!.solutions[solution.ref.id];
      assert.throws(() => validateRealState(missing), /引用/);
      mkdirSync(".artifacts/solver-study-v1", { recursive: true });
      writeFileSync(
        ".artifacts/solver-study-v1/native-input.json",
        service.store.getBytes(service.state.artifacts[spec.input.id].hash),
      );
      writeFileSync(
        ".artifacts/solver-study-v1/native-evidence.json",
        JSON.stringify(
          {
            directory,
            source:
              "2ee5511cefb6fd95023a569aaec25b8abc54095c3ecbf96238665dd6619f1e57",
            case: c.ref,
            spec: spec.ref,
            solution: solution.ref,
            engine: solution.engineCommit,
            inputHash: spec.inputHash,
            quality: solution.quality,
            iterations: solution.iterations,
            sourceMs,
            binaryHash: solution.binaryHash,
            solveMs,
            reportMs,
            totalMs: performance.now() - started,
            report: rows,
            fullFlopSolution,
            turnDomain,
            riverDomain,
            solverAllocatedBytes: summary.memoryBytes,
            solverElapsedMs: summary.elapsedMs,
            parentRssBytes: process.memoryUsage().rss,
            nativeBytes: service.state.artifacts[solution.native.id].bytes,
          },
          null,
          2,
        ),
      );
    } finally {
      service.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
