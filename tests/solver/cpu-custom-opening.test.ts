import assert from "node:assert/strict";
import test from "node:test";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
import { newStudyDraft } from "../../src/modules/analysis/study-draft.ts";

function draft(bet: string, count = 3) {
  const d = structuredClone(newStudyDraft);
  d.oop = "AcAd:100\n5c4c:100";
  d.ip = "KhKd:100\n8c8d:100";
  d.board = "2c 3d 7h 9s Js".split(" ").slice(0, count).join(" ");
  d.pot = "8";
  d.stack = "20";
  for (const st of ["flop", "turn", "river"] as const) {
    d.streetMenus[st] = [
      { bet, raise: "" },
      { bet, raise: "" },
    ];
  }
  return d;
}

test("all three CPU start streets and both seats pass a 120%-pot opening in bps", () => {
  for (const n of [3, 4, 5]) {
    const frames = ["120%", "120", "120％"].map((token) =>
      compactFrame(draft(token, n)),
    );
    for (const frame of frames) {
      assert.equal(frame, frames[0]);
      assert.deepEqual(
        frame.trimEnd().split("\n").slice(7),
        Array(6 - n).fill("0/12000/12000/-/-"),
      );
    }
  }
});

test("the same opening menu form feeds the resident GPU; existing valid request is identical", () => {
  const toInput = (bet: string) =>
    residentSettings(draft(bet), 1, 1024, true, "").input;
  assert.deepEqual(toInput("75, 120％"), toInput("75%,120%"));
  assert.deepEqual(toInput("75%,120%").streetMenus.river[0], {
    bet: "75%,120%",
    raise: "",
  });
});

test("multiple chip-distinct decimal bets remain distinct; no unit guessing", () => {
  assert.match(
    compactFrame(draft("119.99%,120%,120.01%")),
    /11999,12000,12001/,
  );
  for (const token of ["120bb", "1.2x", "120.001%", "0", "1000.01%", "1e2"]) {
    assert.throws(() => compactFrame(draft(token)));
  }
});

test("same-size aliases and a ninth opening report the exact field before native launch", () => {
  for (const bet of ["120%,120.0%", "20%,25%,33%,50%,66%,75%,100%,120%,150%"]) {
    const d = draft("33%", 4);
    d.streetMenus.river[1].bet = bet;
    assert.throws(() => compactFrame(d), /河牌 IP 下注/);
  }
});
