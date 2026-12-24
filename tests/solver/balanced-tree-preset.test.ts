import test from "node:test";
import assert from "node:assert/strict";
import { generalPostflopInputSchema } from "../../contracts/solver/general-postflop.ts";
import { freezeMenus } from "../../contracts/solver/resident-menus.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import {
  newStudyDraft,
  solverStreetMenus,
} from "../../src/modules/analysis/study-draft.ts";
import {
  applyStreetMenuPreset,
  balancedTwoRaiseMenu,
} from "../../src/modules/analysis/study-tree-presets.ts";

test("balanced preset encodes identical ordinary raise caps and matched-pot sizes for CPU and GPU", () => {
  const draft = { ...structuredClone(newStudyDraft), oop: "AcAd:100\n5c4c:100", ip: "KhKd:100\n8c8d:100", board: "2c 3d 7h", pot: "10", stack: "92" };
  draft.streetMenus = applyStreetMenuPreset(
    draft.streetMenus,
    0,
    balancedTwoRaiseMenu,
  );
  assert.deepEqual(compactFrame(draft).split("\n").slice(7, 10), [
    "2/3300,7500/3300,7500/6000/6000",
    "2/5000,10000/5000,10000/6000/6000",
    "2/3300,10000/3300,10000/6000/6000",
  ]);
  const resident = freezeMenus(generalPostflopInputSchema.shape.streetMenus.parse(solverStreetMenus(draft)));
  assert.equal(resident.format, "riverline-resident-flop/2");
  assert.deepEqual(resident.raiseCaps, { flop: 2, turn: 2, river: 2 });
  for (const seats of Object.values(resident.streetMenus)) {
    assert.deepEqual(
      seats.map((seat) => seat.raise),
      ["60%", "60%"],
    );
  }
});

test("preset at a later street preserves prior menus and never shares mutable seat entries", () => {
  const before = structuredClone(newStudyDraft.streetMenus);
  before.flop[0] = { bet: "17.5%,42%", raise: "@1:70%" };
  before.turn[1] = { bet: "80%", raise: "@1:3x" };
  const turn = applyStreetMenuPreset(before, 1, balancedTwoRaiseMenu);
  assert.deepEqual(turn.flop, before.flop);
  assert.deepEqual(before.turn[1], { bet: "80%", raise: "@1:3x" });
  assert.equal(turn.turn[0].bet, "50%,100%");
  assert.notEqual(turn.turn[0], turn.turn[1]);
  assert.equal(turn.river[0].bet, "33%,100%");
  const river = applyStreetMenuPreset(before, 2, balancedTwoRaiseMenu);
  assert.deepEqual(river.flop, before.flop);
  assert.deepEqual(river.turn, before.turn);
  assert.deepEqual(
    river.river,
    Array.from({ length: 2 }, () => ({
      bet: "33%,100%",
      raise: "@2:60%",
    })),
  );
});
