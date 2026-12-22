import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { studyAction, writeCpuStudy } from "../../runtime/engines/cpu-study.ts";
import type { CompleteTurnNode } from "../../runtime/engines/query-session.ts";

test("Study S1 roundtrip preserves both ranges, cbb, mixed policy, cancellation and block integrity", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "riverline-cpu-study-"));
  const lib = new OfflineStudies(() => true);
  t.after(async () => {
    await lib.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const origin = {
    inputSha256: "2".repeat(64),
    binaryHash: "3".repeat(64),
    solution: "4".repeat(64),
    quality: "target-met",
    algorithm: "upstream-dcfr-gamma3-v1",
    rounds: 30,
    pot: 200,
    stack: 900,
    prefix: [],
  };
  const root: CompleteTurnNode = {
    path: [],
    board: ["2c", "3d", "7h", "9s", "Jc"],
    terminal: false,
    kind: "decision",
    player: 0,
    privateCards: [["AsAh", "KsKh"], ["QcQd"]],
    weights: [[0.5, 0], [0.5]],
    compatibleWeights: [[0.25, 0], [0.25]],
    invested: [0, 0],
    equity: [[0.5, 0], [0.5]],
    ev: [[125, 0], [75]],
    actions: ["Fold", "Call"],
    strategy: [0.5, 1, 0.5, 0],
    actionEv: [0, 0, 250, 0],
    chanceCards: [],
  };
  const controller = new AbortController();
  const result = await writeCpuStudy(
    dir,
    origin,
    async (path) =>
      path.length
        ? {
            ...root,
            path,
            terminal: true,
            kind: "terminal",
            player: null,
            actions: [],
            strategy: [],
            actionEv: [],
            weights: [[0.25, 0], [0.5]],
            compatibleWeights: [[0.125, 0], [0.125]],
          }
        : root,
    controller.signal,
  );
  assert.equal(result.nodes, 3);
  assert.equal(studyAction("AllIn(300)", true), "raise-to:300");
  assert.equal(studyAction("AllIn(300)", false), "bet-to:300");
  const file = readFileSync(result.archive);
  assert.equal(file.subarray(-8).toString(), "RLSTUDY1");
  lib.registerCpu(dir);
  const { entries } = await lib.catalog();
  assert.equal(entries.length, 1);
  const key = entries[0].key;
  assert.equal((await lib.savedCpu(origin.solution, []))?.key, key);
  const oop = await lib.view(key, null, 0);
  assert.equal(oop.rows[0].evBb, 1.25);
  assert.deepEqual(oop.rows[0].actionEvBb, [0, 2.5]);
  assert.deepEqual(oop.rows[0].allocation, [0.5, 0.5]);
  assert.equal(oop.rows[1].evBb, null);
  assert.equal((await lib.view(key, null, 1)).rows[0].allocation, null);
  const child = await lib.view(key, "0", 1);
  assert.equal(child.study.absoluteReach, 0.5);
  assert.deepEqual(child.steps[0].decision,{
    actor:0,actions:["Fold","Call"],potBb:2,investedBb:[0,0]
  });
  controller.abort();
  await assert.rejects(
    writeCpuStudy(dir, origin, async () => root, controller.signal),
  );
  assert.equal(readdirSync(dir).length, 1);
  file[0] ^= 1;
  writeFileSync(result.archive, file);
  await assert.rejects(lib.view(key, null, 0));
});
