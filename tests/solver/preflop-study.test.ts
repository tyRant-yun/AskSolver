import { studyPreflopPackage } from "../../runtime/strategy-library/installed-catalog.ts";
import { effectiveRange } from "../../src/modules/analysis/range-text.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import type {
  PreflopStudyNode,
  PreflopStudyHandoff,
} from "../../src/modules/analysis/preflop-study.ts";

test("selected HU tree: complete browsing and two exact factor/ledger handoffs through business tools", async () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-preflop-"));
  const service = new AnalysisService(new DiskStore(directory, "local"));
  async function call<T>(tool: string, input: Record<string, unknown>) {
    const reply = await service.executeAsync(tool, {
      workspaceId: "local",
      requestId: crypto.randomUUID(),
      expectedRevision: service.state.revision,
      ...input,
    });
    assert(reply.ok, JSON.stringify(reply));
    return reply.data as T;
  }
  try {
    const root = await call<PreflopStudyNode>("real_preflop_query", {});
    assert.equal(root.total, 1326);
    assert.equal(root.items.length, 200);
    assert.equal(root.actor, 1);
    assert.equal(root.classes.length, 169);
    assert(root.items.every((r) => r.equity === null && r.evBb === null));
    assert(
      Math.abs(
        root.frequencies.reduce((n, v) => n + (v.frequency ?? 0), 0) - 1,
      ) < 1e-6,
    );
    // One read of the selected small source; no original CFR scan or SHA sweep.
    const source = JSON.parse(
      readFileSync(
        join(studyPreflopPackage().directory, "blueprint.json"),
        "utf8",
      ),
    );
    const paths = [
      [1, 1],
      [1, 0, 2],
    ];
    for (const [i, path] of paths.entries()) {
      const node = await call<PreflopStudyNode>("real_preflop_query", { path });
      assert.equal(node.status, "flop");
      assert.equal(node.potBb, [5, 20][i]);
      assert.equal(node.stackBb, [97.5, 90][i]);
      const value = await call<PreflopStudyHandoff>("real_preflop_handoff", {
        path,
        board: ["9h", "8h", "2c"],
      });
      assert.equal(value.pot, node.potBb * 100);
      assert.equal(value.stack, node.stackBb * 100);
      for (const player of [0, 1] as const) {
        const combo: string = source.comboOrder.find(
            (c: string) => c.slice(0, 1) === "A" && c.slice(2, 3) === "A",
          ),
          comboIndex = source.comboOrder.indexOf(combo),
          classIndex = source.classOrder.indexOf("AA");
        let expected = source.rootRanges[player][comboIndex],
          current = source.nodes[0],
          prefix: unknown[] = [];
        for (const index of path) {
          if ((current.actor === "BB" ? 0 : 1) === player)
            expected *= current.policy.rows[classIndex][index];
          prefix = [
            ...prefix,
            { actor: current.actor, ...current.actions[index] },
          ];
          current = source.nodes.find(
            (n: { path: unknown[] }) =>
              JSON.stringify(n.path) === JSON.stringify(prefix),
          );
        }
        assert(
          Math.abs((value.ranges[player][combo] ?? 0) - expected * 10000) <
            1e-8,
        );
        const effective = effectiveRange(value.ranges[player], [
          "9h",
          "8h",
          "2c",
        ]);
        assert.equal(effective.inputCount, 1326);
        assert.equal(effective.excluded.length, 150);
        assert.equal(effective.effectiveCount, 1176);
      }
    }
    // Every source branch resolves to a decision or an explicitly typed terminal.
    const visit = async (path: number[]): Promise<number[]> => {
      const n = await call<PreflopStudyNode>("real_preflop_query", {
        path,
        limit: 1,
      });
      const counts = [
        +(n.status === "decision"),
        +(n.status === "fold"),
        +(n.status === "flop"),
        +(n.status === "all-in"),
      ];
      for (let i = 0; i < n.actions.length; i++)
        (await visit([...path, i])).forEach((v, k) => (counts[k] += v));
      return counts;
    };
    assert.deepEqual(await visit([]), [23, 22, 14, 8]);
  } finally {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
