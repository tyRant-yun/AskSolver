import { strict as assert } from "node:assert";
import { test } from "node:test";
import { practiceMenus } from "../../src/modules/play/practice-study-menu.ts";
import {
  seatNames,
  type HistorySeed,
} from "../../src/modules/play/history-record.ts";

const river = (
  potCbb: number,
  stack: number,
  ...to: number[]
): Pick<HistorySeed, "board" | "stacksCbb" | "potCbb" | "line"> => ({
  board: ["2c", "3d", "4d", "7h", "Js"],
  potCbb,
  stacksCbb: [stack, stack + 1270],
  line: to.map((toCbb, i) => ({
    actor: i % 2 === 0 ? 0 : 1,
    kind: "raise",
    toCbb,
  })),
});

test("A menu proposal for an unopened hand must be explicit", () => {
  const raw = river(650, 3700);
  const blank = { bet: "", raise: "" };
  assert.deepEqual(practiceMenus(raw)?.river, [blank, blank]);
  assert.deepEqual(practiceMenus(raw, { suggestOpening: true })?.river, [
    { bet: "50%", raise: "" },
    { bet: "50%", raise: "" },
  ]);
  assert.equal(
    practiceMenus(river(120, 75), { suggestOpening: true })?.river[0].bet,
    "62.5%",
  );
});
test("The new tree reproduces effective chips even after several raises", () => {
  const p = practiceMenus(river(1000, 5600, 500, 1500, 3500, 6760));
  assert.deepEqual(p?.river, [
    { bet: "50%", raise: "@3:50%" },
    { bet: "", raise: "@3:50%,jam" },
  ]);
  assert.equal(p?.flop[0].bet, "");
  assert.equal(
    practiceMenus(river(500, 850, 500, 860))?.river[1].raise,
    "@1:jam",
  );
  assert.equal(practiceMenus(river(500, 850, 500, 820)), undefined);
  assert.equal(
    practiceMenus(river(500, 10000, 100, 200, 300, 400, 500, 600)),
    undefined,
  );
});
test("Nonrepresentable prices are never rounded to a nearby menu action", () => {
  assert.equal(practiceMenus(river(20000, 5000, 501)), undefined);
  assert.equal(
    practiceMenus(river(20000, 5000, 500, 1003))?.river[1].raise,
    "@1:2.006x",
  );
  assert.equal(practiceMenus(river(500, 10000, 5010)), undefined);
  assert.equal(practiceMenus(river(20000, 501, 501))?.river[0].bet, "2.51%");
});
test("History seats match the established table labels in postflop order", () => {
  assert.deepEqual(seatNames(6), ["SB", "BB", "UTG", "HJ", "CO", "BTN"]);
  assert.deepEqual(seatNames(9), [
    "SB",
    "BB",
    "UTG",
    "UTG+1",
    "UTG+2",
    "LJ",
    "HJ",
    "CO",
    "BTN",
  ]);
});
