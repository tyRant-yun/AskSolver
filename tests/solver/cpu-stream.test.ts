import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  rm,
  readdir,
  readFile,
  appendFile,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { writeCpuStream } from "../../runtime/engines/cpu-stream.ts";
import { residentStudyFiles } from "../../runtime/engines/study-stream.ts";
import type { CompleteTurnNode } from "../../runtime/engines/query-session.ts";
import type { TurnPath } from "../../contracts/solver/turn.ts";

test("GPU Study receipt must bind to the original policy and byte count", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "rls-bind-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const policy = {
    manifestSha256: "c".repeat(64),
    inputSha256: "d".repeat(64),
    algorithm: "dcfr",
    publicNodes: 100,
    gpu: { rounds: 64 },
  };
  const receipt = {
    manifestSha256: "b".repeat(64),
    gameId: "a".repeat(64),
    sourceManifestSha256: policy.manifestSha256,
    nodes: 100,
    archiveBytes: 8,
  };
  await writeFile(join(dir, "values.rls"), "RLSTREAM");
  await writeFile(join(dir, "receipt.json"), JSON.stringify(policy));
  for (const change of [
    { archiveBytes: 9 },
    { nodes: 99 },
    { sourceManifestSha256: "e".repeat(64) },
    {},
  ]) {
    await writeFile(
      join(dir, "values.json"),
      JSON.stringify({ ...receipt, ...change }),
    );
    if (Object.keys(change).length)
      assert.throws(() => residentStudyFiles(dir));
    else assert.deepEqual(residentStudyFiles(dir).receipt, receipt);
  }
});

const evaluationRoot = process.env.RIVERLINE_TEST_EVALUATION_ROOT;
const deck = [..."23456789TJQKA"].flatMap((r) => [..."cdhs"].map((s) => r + s));
// All-check synthetic tree. Inverted combo order and different payoffs catch
// seat, permutation, board and cbb/bb conversion errors without running CFR.
function node(path: TurnPath): CompleteTurnNode {
  const board = [
    "2c",
    "3d",
    "7h",
    ...path.flatMap((p) => (p.kind === "deal" ? [p.card] : [])),
  ];
  const count = path.length % 3;
  const player = count === 2 ? null : (count as 0 | 1);
  const kind =
    player !== null ? "decision" : board.length === 5 ? "terminal" : "chance";
  const ev: [[number, number], [number, number]] = [
    [125, 100],
    [75, 100],
  ];
  if (board[3] === "2d" && board[4] === "2h") ev[0][0] = 150;
  return {
    path,
    board,
    kind,
    player,
    terminal: kind === "terminal",
    privateCards: [
      ["AsAh", "KdKc"],
      ["QsQh", "JdJc"],
    ],
    weights: [
      [1, 1],
      [1, 1],
    ],
    compatibleWeights: [
      [2, 2],
      [2, 2],
    ],
    invested: [0, 0],
    equity: [
      [0.625, 0.5],
      [0.375, 0.5],
    ],
    ev,
    actions: player === null ? [] : ["Check"],
    strategy: player === null ? [] : [1, 1],
    actionEv: player === null ? [] : ev[player],
    chanceCards:
      kind !== "chance"
        ? []
        : deck
            .filter((c) => !board.includes(c))
            .map((card) => ({ card, probability: null })),
  };
}
test(
  "Solver S2 writer, template rejection, cancellation, restart and physical traversal",
  { skip: !evaluationRoot },
  async (t) => {
    const host = {
      python: process.env.RIVERLINE_TEST_PYTHON ?? "python",
      evaluationRoot: evaluationRoot!,
    };
    const dir = await mkdtemp(join(tmpdir(), "rls-stream-")),
      lib = new OfflineStudies(() => true);
    t.after(async () => {
      await lib.close();
      await rm(dir, { force: true, recursive: true, maxRetries: 3 });
    });
    const origin = {
      inputSha256: "1".repeat(64),
      solution: "2".repeat(64),
      algorithm: "upstream-dcfr-gamma3-v1",
      quality: "target-met",
      rounds: 32,
      binaryHash: "3".repeat(64),
      prefix: [],
      pot: 200,
      stack: 900,
    };
    const seat = { bet: "", raise: "" },
      pair = [seat, seat],
      menus = { flop: pair, turn: pair, river: pair };
    const controller = new AbortController();
    const write = (read: (path: TurnPath) => Promise<CompleteTurnNode>) =>
      writeCpuStream(host, dir, origin, menus, read, controller.signal);
    assert.equal(
      await write(async (p) => ({ ...node(p), actions: ["Bet(100)"] })),
      undefined,
    );
    assert.deepEqual(await readdir(dir), []);
    const out = await write(async (p) => node(p));
    assert.ok(out);
    assert.equal(
      (await readFile(out.archive)).subarray(0, 8).toString(),
      "RLSTREAM",
    );
    lib.registerStreams(host, join(dir, "absent"));
    lib.registerCpu(dir);
    const saved = await lib.savedCpu(origin.solution, []);
    assert.equal(saved?.format, "S2");
    assert.ok(saved);
    assert.equal(saved.nodes, 7206);
    const oop = await lib.view(saved.key, null, 0, "AsAh");
    assert.equal(oop.rows[0].evBb, 1.25);
    assert.deepEqual(oop.rows[0].actionEvBb, [1.25]);
    const ip = await lib.view(saved.key, "0", 1, "QsQh");
    assert.equal(ip.rows[0].evBb, 0.75);
    const river = await lib.view(saved.key, "0.0.0.0.0.0", 0, "AsAh");
    assert.deepEqual(river.publicBoard, ["2c", "3d", "7h", "2d", "2h"]);
    assert.equal(river.rows[0].evBb, 1.5);
    assert.deepEqual(river.steps.map(s=>s.decision?.actor),[0,1,undefined,0,1,undefined]);
    assert.deepEqual(river.steps[3].decision?.actions,["Check"]);
    assert.deepEqual(river.steps[3].decision?.investedBb,[0,0]);
    await appendFile(out.archive, "!");
    await assert.rejects(lib.view(saved.key, null, 0));
    await assert.rejects(
      write(async (p) => {
        if (p.length) controller.abort();
        return node(p);
      }),
    );
    assert.equal((await readdir(dir)).length, 1);
  },
);
