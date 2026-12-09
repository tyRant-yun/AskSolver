import { test } from "node:test";
import assert from "node:assert/strict";
import { QuerySessionTransport } from "../../runtime/engines/query-session.ts";
import { completeNodePage } from "../../runtime/analysis/complete-node-page.ts";
import type { CompleteTurnNode } from "../../runtime/engines/query-session.ts";

test("query transport deadlines and cancellation invalidate the cursor and reap the child", async () => {
  for (const mode of ["timeout", "abort"] as const) {
    const transport = new QuerySessionTransport(1, process.execPath, [
      "-e",
      "process.stdin.resume();setInterval(()=>{},1000)",
    ]);
    const controller = new AbortController();
    const pending = transport.call(
      { operation: "node", path: [] },
      mode === "timeout" ? 30 : 5000,
      controller.signal,
    );
    if (mode === "abort") controller.abort();
    await assert.rejects(pending, /BUDGET_EXHAUSTED/);
    await transport.closed;
    await assert.rejects(
      transport.call({ operation: "node", path: [] }, 100),
      /BUDGET_EXHAUSTED/,
    );
  }
});

test("complete-node pages preserve fractional compatible weights and actor action-major columns", () => {
  const node: CompleteTurnNode = {
    path: [],
    privateCards: [["AcAd", "QcQd"], ["KcKd"]],
    kind: "decision",
    board: ["2c", "3d", "7h", "9s", "Jc"],
    terminal: false,
    player: 0,
    actions: ["Check", "Bet(100)"],
    invested: [0, 0],
    chanceCards: [],
    weights: [[0.5, 0.25], [1]],
    compatibleWeights: [[0.75, 0.25], [1]],
    equity: [[1, 0], [0.75]],
    ev: [[200, -100], [25]],
    strategy: [0.25, 0.6, 0.75, 0.4],
    actionEv: [100, -100, 200, -150],
  };
  const page = completeNodePage(node, 8, { player: 0, indices: [1] });
  assert.deepEqual(page.rows[0].strategy, [0.6, 0.4]);
  assert.deepEqual(page.rows[0].actionEv, [-100, -150]);
  assert.equal(page.aggregate.denominator, 1);
  assert.equal(page.aggregate.frequencies[0].frequency, 0.3375);
  assert.deepEqual(page.aggregate.classes, [
    { hand: "AA", probability: 0.75 },
    { hand: "QQ", probability: 0.25 },
  ]);
  const opponent = completeNodePage(node, 8, { player: 1, indices: [0] });
  assert.equal(opponent.rows[0].strategy, null);
  assert(opponent.aggregate.frequencies.every((f) => f.frequency === null));
  assert.throws(
    () => completeNodePage(node, 8, { player: 1, indices: [1] }),
    /VALIDATION_ERROR/,
  );
});

test("query transport serializes one cursor, rejects concurrent access and bounds frames", async () => {
  const transport = new QuerySessionTransport(1, process.execPath, [
    "-e",
    'process.stdin.on("data",()=>setTimeout(()=>process.stdout.write(JSON.stringify({ok:true,result:{value:0.25}})+"\\n"),20))',
  ]);
  try {
    const pending = transport.call({ operation: "capabilities" }, 5000);
    await assert.rejects(
      transport.call({ operation: "node", path: [] }, 5000),
      /concurrent query cursor/,
    );
    assert.deepEqual(await pending, { value: 0.25 });
    await assert.rejects(
      transport.call({ payload: "x".repeat(65536) }, 5000),
      /exceeds 64KiB/,
    );
  } finally {
    await transport.close();
  }
});
