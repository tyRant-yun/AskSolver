import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import type {
  PreflopStudyNode,
  PreflopStudyHandoff,
} from "../../src/modules/analysis/preflop-study.ts";

test("HU V1 reference: both branches, exact weights, all terminal types and explicit ledger", async () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-huv1-"));
  const service = new AnalysisService(new DiskStore(directory, "local"));
  const wire = (name: string, props: Record<string, unknown>) =>
    service.executeAsync(name, {
      workspaceId: "local",
      dataset: "hu-v1",
      ...props,
    });
  async function call<T>(name: string, props: Record<string, unknown>) {
    const reply = await wire(name, props);
    assert(reply.ok, JSON.stringify(reply));
    return reply.data as T;
  }
  const query = (path: number[], more: Record<string, unknown> = {}) =>
    call<PreflopStudyNode>("real_preflop_query", { path, ...more });
  const all = async (path: number[]) => {
    const pages: PreflopStudyNode[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const page = await query(path, { offset });
      pages.push(page);
      offset = page.nextOffset;
    }
    return pages.flatMap((p) => p.items);
  };
  try {
    const root = await query([]);
    assert.equal(root.source.id, "hu-v1");
    assert.equal(root.potBb, null);
    assert.equal(root.stackBb, null);
    assert.deepEqual(root.actions, ["Limp", "Raise(250)", "Fold"]);
    assert.equal(root.classes.length, 169);
    const a = await all([]);
    assert.equal(a.length, 1326);
    assert.equal(new Set(a.map((r) => r.combo)).size, 1326);
    assert(
      Math.abs(
        root.frequencies.reduce((s, r) => s + (r.frequency ?? 0), 0) - 1,
      ) < 1e-9,
    );
    assert(a.every((x) => x.equity === null && x.evBb === null));
    assert(
      Math.abs(a.reduce((s, r) => s + (r.conditionalProbability ?? 0), 0) - 1) <
        1e-9,
    );
    assert.equal(
      (await query([], { dataset: "existing" })).source.id,
      "new-no-rake",
    );
    const opened = await query([1]);
    assert.deepEqual(opened.actions, ["Call", "Raise(1000)", "Fold"]);
    const jamOpen = [1, 1, 1, 1],
      jam29 = [0, 1, 1, 1, 1],
      jam16 = [0, 1, 1, 2];
    for (const [path, actor] of [
      [jamOpen, 1],
      [jam29, 0],
      [jam16, 1],
    ] as const) {
      const n = await query([...path]);
      assert.equal(n.actor, actor);
      assert.deepEqual(n.actions, ["Call", "Fold"]);
      assert.equal((await query([...path, 0])).status, "all-in");
      assert.equal((await query([...path, 1])).status, "fold");
    }
    assert.equal(
      (await all(jamOpen)).find((x) => x.combo === "AcQc")?.allocation?.[0],
      1,
    );
    const visit = async (path: number[]): Promise<number[]> => {
      const node = await query(path, { limit: 1 });
      const counts = [
        +(node.status === "decision"),
        +(node.status === "flop"),
        +(node.status === "all-in"),
        +(node.status === "fold"),
      ];
      for (const idx of node.actions.keys())
        (await visit([...path, idx])).forEach((v, j) => (counts[j] += v));
      return counts;
    };
    assert.deepEqual(await visit([]), [11, 7, 3, 10]);
    const board = ["9h", "8h", "2c"],
      scenario = { potBb: 5, stackBb: 97.5 },
      path = [1, 0];
    const fail = (props: Record<string, unknown>) =>
      wire("real_preflop_handoff", props);
    assert.equal((await fail({ path, board })).ok, false);
    assert.equal(
      (await fail({ path, board, scenario: { potBb: 0.001, stackBb: 1 } })).ok,
      false,
    );
    assert.equal(
      (await fail({ path: [...jamOpen, 0], board, scenario })).ok,
      false,
    );
    assert.equal(
      (await fail({ path, board: ["9h", "9h", "2c"], scenario })).ok,
      false,
    );
    assert.equal((await wire("real_preflop_query", { path: [7] })).ok, false);
    const h = await call<PreflopStudyHandoff>("real_preflop_handoff", {
      path,
      board,
      scenario,
    });
    assert.equal(h.pot, 500);
    assert.equal(h.stack, 9750);
    assert.equal(h.ranges[1]["AcAd"], 7563);
    assert.equal(h.ranges[0]["2c2d"], undefined);
    assert.equal(h.ranges[0]["2d2h"], 10000);
  } finally {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
