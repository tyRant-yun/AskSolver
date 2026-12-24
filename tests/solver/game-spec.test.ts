import test from "node:test";
import assert from "node:assert/strict";
import { gameRules } from "../../contracts/solver/game-spec.ts";
import compactWorker from "../../contracts/solver/compact-worker.json";
import residentWorker from "../../contracts/solver/resident-worker.json";
import { restoreMenus } from "../../contracts/solver/resident-menus.ts";
import { compileSolve } from "../../runtime/research/model.ts";
import { compileGameSpec } from "../../src/modules/analysis/game-spec.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
import { freezeResidentFlop } from "../../runtime/engines/resident-flop.ts";
import { newStudyDraft } from "../../src/modules/analysis/study-draft.ts";

function fixture(
  pot: string,
  bet: string,
  stack = "100",
  raise = "@2:1.5x,2x",
) {
  const d = structuredClone(newStudyDraft);
  d.oop = "AcAd:100\n5c4c:100";
  d.ip = "KhKd:100\n8c8d:100";
  d.board = "2c 3d 7h";
  d.pot = pot;
  d.stack = stack;
  d.streetMenus = Object.fromEntries(
    (["flop", "turn", "river"] as const).map((street) => [
      street,
      [
        { bet, raise },
        { bet, raise },
      ],
    ]),
  ) as typeof d.streetMenus;
  return d;
}

for (const [pot, bet] of [
  ["3", "20%"],
  ["4", "25%"],
] as const) {
  test(`the new NLHE draft ${pot}bb/${bet} compiles one explicit minimum bet (cbb)`, () => {
    const draft = fixture(pot, bet);
    const frame = compactFrame(draft).split("\n");
    const request = residentSettings(draft, 2, 1024, true, "");
    const game = JSON.parse(freezeResidentFlop(request).wire);
    assert.equal(Number(frame[4]), game.minBet, "CPU/GPU wire minima differ");
    assert.equal(game.minBet, 100);
  });
}

test("canonical physical game data survives UI, CLI and GPU wire lowering", () => {
  const d = fixture("3", "20%");
  d.oop = "2cAs:100 AcAd:25 5c4c:56.5"; // blocked combo excluded, mixed weights preserved
  const game = compileGameSpec(d);
  const frame = compactFrame(d).split("\n");
  const wire = JSON.parse(
    freezeResidentFlop(residentSettings(d, 2, 1024, true, "")).wire,
  );
  const weights = (line: string) =>
    Object.fromEntries(
      line.split(",").map((pair) => {
        const [hand, value] = pair.split(":");
        return [hand, Number(value)];
      }),
    );
  assert.deepEqual(wire.board, game.board);
  assert.equal(wire.pot, game.potCbb);
  assert.equal(wire.stack, game.stackCbb);
  assert.deepEqual(wire.ranges, game.ranges);
  assert.deepEqual([weights(frame[5]), weights(frame[6])], wire.ranges);
  assert.equal(Object.keys(wire.ranges[0]).length, 2);
  assert.deepEqual(Object.values(wire.ranges[0]).sort(), [0.25, 0.565]);
  const street = {
    oopBetsPct: [20],
    ipBetsPct: [20],
    raiseCap: 2,
    raises: ["1.5x", "2x"],
  };
  const cli = compileSolve({
    kind: "solve",
    name: "GameSpec fixture",
    board: game.board,
    ranges: { kind: "explicit", oop: d.oop, ip: d.ip },
    potBb: 3,
    stackBb: 100,
    streets: [street, street, street],
    mode: "standard",
    bits: 32,
    threads: 1,
    rounds: 1,
    maxSeconds: 30,
    targetPctPot: 0.5,
    audit: false,
  });
  assert.equal(cli.frame, compactFrame(d));
  assert.equal(frame[7], "2/2000/2000/15000x,20000x/15000x,20000x");
  assert.equal(wire.streetMenus.flop[0].bet, "20%");
});

test("different jam rules remain explicit and unsupported menus fail rather than lose actions", () => {
  assert.deepEqual(gameRules.compact, {
    id: "nlhe-explicit-menu/1",
    verifiedWorkerSource: compactWorker.sourceCommit,
    minBetCbb: 100,
    allIn: "explicit-menu-only",
  });
  assert.deepEqual(gameRules.resident, {
    id: "nlhe-resident-spr-jam/1",
    verifiedWorkerSource: residentWorker.mainlineWorkerSource,
    minBetCbb: 100,
    allIn: "implicit-after-call-spr-1.5",
    explicitJam: "seat-street-menu-regardless-of-ordinary-cap",
  });
  const d = fixture("4", "25%", "8", "@1:jam");
  assert.equal(compactFrame(d).split("\n")[7], "1/2500/2500/jam/jam");
  assert.throws(
    () => freezeResidentFlop(residentSettings(d, 2, 1024, true, "")),
    /CUDA_UNSUPPORTED_RAISE/,
  );
  const noRaise = fixture("4", "25%", "8", "@0:2x");
  assert.equal(compactFrame(noRaise).split("\n")[7], "0/2500/2500/-/-");
  const wire = JSON.parse(
    freezeResidentFlop(residentSettings(noRaise, 2, 1024, true, "")).wire,
  );
  assert.equal(wire.streetMenus.flop[0].raise, "");
});

test("legacy frozen GPU input retains its own minimum and identity on replay", () => {
  const d = fixture("3", "20%");
  const request = { ...residentSettings(d, 2, 1024, true, ""), minBetCbb: 1 };
  const legacy = freezeResidentFlop(request);
  const game = JSON.parse(legacy.wire);
  assert.equal(game.minBet, 1);
  request.input.streetMenus = restoreMenus(game);
  assert.equal(freezeResidentFlop(request).inputSha256, legacy.inputSha256);
  assert.notEqual(
    freezeResidentFlop(residentSettings(d, 2, 1024, true, "")).inputSha256,
    legacy.inputSha256,
  );
});
