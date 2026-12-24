import assert from "node:assert/strict";
import test from "node:test";
import { restoreMenus } from "../../contracts/solver/resident-menus.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
import { newStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import { freezeResidentFlop } from "../../runtime/engines/resident-flop.ts";

function fixture() {
  const d = structuredClone(newStudyDraft);
  d.oop = "AcAd:100\n5c4c:100";
  d.ip = "KhKd:100\n8c8d:100";
  Object.assign(d, { board: "2c 3d 7h", pot: "4", stack: "200" });
  for (const street of ["flop", "turn", "river"] as const)
    d.streetMenus[street] = [
      { bet: "", raise: "" },
      { bet: "", raise: "" },
    ];
  d.streetMenus.flop = [
    { bet: "10,25,jam-any", raise: "@1:2x" },
    { bet: "", raise: "@1:2x,jam-any" },
  ];
  return d;
}
const request = (draft = fixture()) =>
  residentSettings(draft, 2, 1024, true, "");

test("selected GPU menu is per-seat/street/direction, round-trips, never affects CPU", () => {
  const d = fixture();
  const req = request(d);
  const frozen = freezeResidentFlop(req);
  const game = JSON.parse(frozen.wire);
  assert.deepEqual(game.streetMenus.flop, [
    { bet: "10%,25%,jam", raise: "2x" },
    { bet: "", raise: "2x,jam" },
  ]);
  assert.deepEqual(game.streetMenus.turn[1], { bet: "", raise: "" });
  req.input.streetMenus = restoreMenus(game);
  assert.equal(freezeResidentFlop(req).inputSha256, frozen.inputSha256);
  assert.throws(() => compactFrame(d), /不能用于 CPU/);
  d.streetMenus.flop = [
    { bet: "25%", raise: "@0:" },
    { bet: "", raise: "@0:jam-any" },
  ];
  assert.throws(() => compactFrame(d), /不能用于 CPU/);
  const zero = request(d);
  const snapshot = freezeResidentFlop(zero);
  const capped = JSON.parse(snapshot.wire);
  assert.equal(capped.raiseCaps.flop, 0);
  assert.equal(capped.streetMenus.flop[1].raise, "jam");
  d.streetMenus.flop[0].raise = "@2:";
  assert.throws(() => freezeResidentFlop(request(d)), /CUDA_UNSUPPORTED_RAISE/);
  zero.input.streetMenus = restoreMenus(capped);
  assert.equal(freezeResidentFlop(zero).wire, snapshot.wire);
});

test("ambiguous depth, duplicate sizes and impossible sizes fail before worker launch", () => {
  for (const bad of ["@0:jam", "@0:2x,@2:jam-any"]) {
    const d = fixture();
    d.streetMenus.flop[1].raise = bad;
    assert.throws(() => request(d), /CUDA_UNSUPPORTED_RAISE/);
  }
  for (const bad of [
    "@2:jam",
    "@2:2x,@2:jam",
    "@1:2x,@1:jam-any",
    "@1:jam-any,jam-any",
    "@1:60%,60.00%",
    "@1:1x",
    "@1:10.0001x",
    "@1:1000.01%",
    "@1:0%",
  ]) {
    const req = request();
    req.input.streetMenus.flop[1].raise = bad;
    assert.throws(() => freezeResidentFlop(req), /CUDA_UNSUPPORTED_RAISE/);
  }
  for (const bad of [
    "2x",
    "jam,jam-any",
    "12bb",
    "@2:jam-any",
    "50%,",
    "1%,2%,3%,4%,5%,6%,7%,8%,jam-any",
  ]) {
    const req = request();
    req.input.streetMenus.flop[0].bet = bad;
    assert.throws(() => freezeResidentFlop(req), /CUDA_UNSUPPORTED_BET/);
  }
});
