import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { restoreMenus } from "../../contracts/solver/resident-menus.ts";
import {
  freezeResidentFlop,
  installSchema,
  residentApi,
} from "../../runtime/engines/resident-flop.ts";
import { comparison } from "../../runtime/engines/resident-workspace.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
import {
  initialStudyDraft,
  newStudyDraft,
  restoreStudyDraft,
} from "../../src/modules/analysis/study-draft.ts";

test("fresh studies default to two 2.5x raises, older menus keep their original settings", () => {
  const configured = { ...newStudyDraft, oop: "AcAd:100\n5c4c:100", ip: "KhKd:100\n8c8d:100", board: "2c 3d 7h", pot: "10", stack: "10" };
  const request = residentSettings(configured, 4, 2048, true, "");
  const game = JSON.parse(freezeResidentFlop(request).wire);
  assert.deepEqual(game.raiseCaps, { flop: 2, turn: 2, river: 2 });
  for (const street of ["flop", "turn", "river"] as const) {
    assert.deepEqual(
      game.streetMenus[street].map((s: { raise: string }) => s.raise),
      ["2.5x", "2.5x"],
    );
  }
  assert.deepEqual(compactFrame(configured).split("\n").slice(7, 10), [
    "2/3300,7500/3300,7500/25000x/25000x",
    "2/5000,10000/5000,10000/25000x/25000x",
    "2/5000,10000/5000,10000/25000x/25000x",
  ]);
  const legacy = structuredClone(initialStudyDraft.streetMenus);
  legacy.turn[0].raise = "@1:60%";
  legacy.turn[1].raise = "@1:3x";
  legacy.river[0].raise = "@0:75%";
  legacy.river[1].raise = "@0:";
  assert.deepEqual(
    restoreStudyDraft({ streetMenus: JSON.stringify(legacy) }).streetMenus,
    legacy,
  );
  assert.deepEqual(
    restoreStudyDraft({}).streetMenus,
    initialStudyDraft.streetMenus,
  );
});

function draft() {
  const study = structuredClone(newStudyDraft);
  study.oop = "AcAd:100\n5c4c:100";
  study.ip = "KhKd:100\n8c8d:100";
  study.board = "2c 3d 7h";
  study.pot = "4";
  study.stack = "200";
  study.streetMenus = {
    flop: [
      { bet: "25%", raise: "@4:2x" },
      { bet: "", raise: "@4:2x" },
    ],
    turn: [
      { bet: "50%", raise: "@2:2x" },
      { bet: "", raise: "@2:2x" },
    ],
    river: [
      { bet: "", raise: "@0:2x" },
      { bet: "", raise: "@0:2x" },
    ],
  };
  return study;
}

test("shared per-street caps reach Compact and GPU and survive replay and comparison", () => {
  const study = draft();
  assert.deepEqual(compactFrame(study).split("\n").slice(7, 10), [
    "4/2500/-/20000x/20000x",
    "2/5000/-/20000x/20000x",
    "0/-/-/-/-",
  ]);
  const request = residentSettings(study, 4, 2048, true, "");
  const frozen = freezeResidentFlop(request);
  const game = JSON.parse(frozen.wire);
  assert.equal(game.format, "riverline-resident-flop/2");
  assert.deepEqual(game.raiseCaps, { flop: 4, turn: 2, river: 0 });
  assert.equal(game.streetMenus.flop[1].raise, "2x");
  request.input.streetMenus = restoreMenus(game);
  assert.equal(freezeResidentFlop(request).wire, frozen.wire);
  for (const seat of request.input.streetMenus.flop) seat.raise = "@3:2x";
  const changed = freezeResidentFlop(request);
  assert.notEqual(changed.inputSha256, frozen.inputSha256);
  const sameTree = comparison(game);
  assert.equal(sameTree(JSON.parse(changed.wire)), undefined);
  assert.notEqual(sameTree(game), undefined);
  study.board += " 9s";
  for (const seat of study.streetMenus.turn) seat.raise = "@4:2x";
  assert.equal(compactFrame(study).split("\n")[7], "4/5000/-/20000x/20000x");
});

test("implicit one, legacy repeated prefixes, empty seats and invalid caps", () => {
  const request = residentSettings(draft(), 4, 2048, true, "");
  const { flop, turn } = request.input.streetMenus;
  flop[0].raise = "2x，60%";
  flop[1].raise = "@1:2x,@1:60%";
  turn[0].raise = turn[1].raise = "";
  const old = freezeResidentFlop(request);
  assert.equal(JSON.parse(old.wire).format, "riverline-resident-flop/1");
  assert.ok(!old.wire.includes("raiseCaps"));
  flop[0].raise = flop[1].raise = "@1:2x,60%";
  assert.equal(freezeResidentFlop(request).wire, old.wire);
  flop[0].raise = "@2:2x";
  assert.throws(() => freezeResidentFlop(request), /CUDA_UNSUPPORTED_RAISE/);
  flop[1].raise = "";
  const single = JSON.parse(freezeResidentFlop(request).wire);
  assert.equal(single.streetMenus.flop[1].raise, "");
  assert.equal(restoreMenus(single).flop[1].raise, "@2:");
  for (const invalid of ["@5:2x", "@0:jam", "@2:jam", "@1:2x,@2:3x"]) {
    flop[0].raise = invalid;
    assert.throws(() => freezeResidentFlop(request), /CUDA_UNSUPPORTED_RAISE/);
  }
});

test(
  "pinned CUDA solves, reopens and reuses a four-raise tree",
  {
    skip: !process.env.RIVERLINE_TEST_CUDA_SOURCE,
    timeout: 120000,
  },
  async (t) => {
    const install = installSchema.parse({
      python: process.env.RIVERLINE_TEST_PYTHON,
      worker: process.env.RIVERLINE_TEST_CUDA,
      buildSha256: process.env.RIVERLINE_TEST_BUILD,
      sourceCommit: process.env.RIVERLINE_TEST_CUDA_SOURCE,
    });
    const dir = await mkdtemp(join(tmpdir(), "resident-raises-"));
    const api = residentApi(install, dir);
    t.after(async () => {
      api.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    });
    const request = residentSettings(draft(), 4, 2048, true, "");
    const { id, manifest, nodes } = z
      .object({
        id: z.string(),
        manifest: z.string(),
        nodes: z.number(),
      })
      .parse(await api({ op: "solve", request }));
    const replay = {
      id,
      manifest,
      rounds: 4,
      profile: request.profile,
      maxSeconds: 60,
      vramCapBytes: request.vramCapBytes,
    };
    const plan = z
      .object({ nodes: z.number() })
      .parse(await api({ op: "plan", request: replay }));
    assert.equal(plan.nodes, nodes);
    const path: { kind: "action"; index: number }[] = [];
    const read = async () =>
      z
        .object({
          page: z.object({
            actions: z.array(
              z.object({ kind: z.string(), toCbb: z.number().optional() }),
            ),
          }),
        })
        .parse(await api({ op: "query", id, manifest, path, start: 0 })).page
        .actions;
    for (const to of [100, 200, 400, 800, 1600]) {
      const actions = await read();
      const index = actions.findIndex((a) => a.toCbb === to);
      assert.ok(index >= 0);
      assert.equal(actions[index].kind, path.length ? "raise-to" : "bet-to");
      path.push({ kind: "action", index });
    }
    assert.deepEqual(
      (await read()).map((a) => a.kind),
      ["fold", "call"],
    );
    t.diagnostic(
      `${nodes} public nodes, flop 100 → 200 → 400 → 800 → 1600 cbb`,
    );
  },
);
