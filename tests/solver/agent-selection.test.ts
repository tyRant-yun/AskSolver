import assert from "node:assert/strict";
import test from "node:test";
import {
  selectionError,
  sameBoard,
} from "../../runtime/research/agent-visuals.ts";

test("a preview cannot invent streets or suits, but a later node may share the flop", () => {
  const board = ["7d", "Jh", "2c"];
  const turn = [...board, "9s"];
  const selection = { seat: 0 as const, board, combo: "AcAd" };
  const hero = { seat: 0, combo: "AdAc" };
  assert.ok(sameBoard(turn, board));
  for (const name of ["solve.preview", "range.preview"] as const) {
    assert.equal(
      selectionError(selection, name, { board: board.slice().reverse(), hero }),
      undefined,
    );
    assert.ok(selectionError(selection, name, { board: turn, hero }));
    assert.ok(
      selectionError(selection, name, {
        board,
        hero: { seat: 0, combo: "AcAh" },
      }),
    );
    assert.ok(
      selectionError(selection, name, { board: ["7c", "Jh", "2c"], hero }),
    );
  }
});
