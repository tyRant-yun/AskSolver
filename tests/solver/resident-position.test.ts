import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResidentPage } from "../../runtime/engines/resident-flop.ts";
import { residentPosition } from "../../runtime/engines/resident-position.ts";
import { calculateShowdownEquity } from "../../runtime/analysis/offline-showdown-equity.cjs";

const input: Parameters<typeof residentPosition>[0] = {
  board: ["2c", "3d", "4h"],
  pot: 2000,
  stack: 9000,
  ranges: [{ AsAh: 0.8 }, { KsKh: 1, QsQh: 0.5 }],
};
const base = { board: input.board, counts: [1, 2], path: [], absoluteReach: 1 };
const root: ResidentPage = {
  ...base,
  kind: "decision",
  actor: 0,
  actions: [{ kind: "check" }, { kind: "bet-to", toCbb: 660 }],
  rows: [
    { combo: "AhAs", reach: 0.8, compatibleMass: 1.5, strategy: [0.75, 0.25] },
  ],
};
const bet = [{ kind: "action" as const, index: 1 }];
const ip: ResidentPage = {
  ...base,
  path: bet,
  kind: "decision",
  actor: 1,
  absoluteReach: 0.25,
  actions: [{ kind: "fold" }, { kind: "call" }],
  rows: [
    { combo: "QhQs", reach: 0.5, compatibleMass: 0.2, strategy: [0, 1] },
    { combo: "KhKs", reach: 1, compatibleMass: 0.2, strategy: [0.5, 0.5] },
  ],
};
const call = [...bet, ...bet];
const chance: ResidentPage = {
  ...base,
  path: call,
  kind: "chance",
  absoluteReach: 1 / 6,
  deals: [..."23456789TJQKA"]
    .flatMap((rank) => [..."cdhs"].map((s) => rank + s))
    .filter((c) => !input.board.includes(c)),
};

test("GPU study preserves unequal ranges, blockers, action reach and exact equity", async () => {
  const p = await residentPosition(input, bet, async (path) =>
    path.length ? ip : root,
  );
  assert.equal(p.rows[1].length, 2);
  assert.deepEqual(p.rows[1][1].allocation, [0.5, 0.5]);
  assert.equal(p.rows[0][0].ownReachWeight, 0.2);
  assert.ok(Math.abs(p.rows[0][0].compatibleMass - 0.3) < 1e-12);
  assert.ok(Math.abs(p.root[0][0].compatibleMass - 1.2) < 1e-12);
  assert.equal(p.previous?.actor, 0);
  assert.equal(p.previous?.comboContributions[0].reach, 0.8);
  assert.equal(p.previous?.comboContributions[0].frequency, 0.25);
  assert.equal(p.rows[0][0].allocation, null);
  assert.equal(p.context.potBb, 26.6);
  assert.deepEqual(p.stacks, [83.4, 90]);
  const equity = p.rows
    .flat()
    .reduce((sum, r) => sum + r.conditionalProbability * r.equity!, 0);
  assert.ok(Math.abs(equity - 1) < 1e-10);
  const q = await residentPosition(
    input,
    call,
    async (path) => [root, ip, chance][path.length],
  );
  assert.equal(q.context.potBb, 33.2);
  assert.equal(q.deals?.find((d) => d.card === "As")?.allowed, false);
  assert.equal(q.deals?.find((d) => d.card === "Qs")?.probability, 0.5 / 45);
  assert.ok(
    Math.abs(q.deals!.reduce((v, d) => v + d.probability, 0) - 1) < 1e-10,
  );
});
test("GPU study refuses a mismatched reach lane, truncated page or invalid probability", async () => {
  for (const invalid of [
    { ...ip, rows: ip.rows.slice(1) },
    { ...ip, rows: ip.rows.map((r) => ({ ...r, compatibleMass: 1 })) },
    { ...ip, absoluteReach: 0.125 },
    { ...ip, rows: ip.rows.map((r) => ({ ...r, strategy: [0.6, 0.6] })) },
  ])
    await assert.rejects(
      residentPosition(input, bet, async (path) =>
        path.length ? invalid : root,
      ),
      /CUDA_QUERY_BINDING_FAILED/,
    );
});

test("completed boards use one showdown with exact weighted wins and ties", () => {
  const board = [0, 5, 10, 23, 24]; // 2c 3d 4h 7s 8c
  const acePair = [48, 49, 1];
  const result = calculateShowdownEquity({
    board,
    hero: [acePair],
    opponent: [
      [44, 45, 1], // kings lose
      [50, 51, 2], // aces tie
      [12, 17, 3], // 56 makes a straight
      [48, 51, 9], // blocked
    ],
  });
  assert.equal(result.runouts, 1);
  assert.deepEqual(result.values, [1 / 3]);
});
