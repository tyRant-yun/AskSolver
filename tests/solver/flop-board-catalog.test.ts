import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findExactFlops,
  groupFlopsBySuit,
  type FlopBoardFilter,
} from "../../src/modules/analysis/flop-board-catalog.ts";
const base: FlopBoardFilter = {
  pattern: "",
  rankShape: "all",
  suitShape: "all",
};
test("catalog enumerates 22100 distinct physical flops, not suit representatives", () => {
  const { boards } = findExactFlops(base);
  assert.equal(boards.length, 22100);
  assert.equal(
    new Set(boards.map((b) => [...b.cards].sort().join(""))).size,
    22100,
  );
  assert.equal(
    findExactFlops({ ...base, rankShape: "trips" }).boards.length,
    52,
  );
  assert.equal(
    findExactFlops({ ...base, rankShape: "paired", suitShape: "mono" }).boards
      .length,
    0,
  );
});
test("rank wildcard multiplicity, suit normalization and exact blocking", () => {
  assert.equal(findExactFlops({ ...base, pattern: "QQJ" }).boards.length, 24);
  assert.equal(
    findExactFlops({ ...base, pattern: "Qh Q J" }).boards.length,
    12,
  );
  const exact = findExactFlops({ ...base, pattern: "7♥ 3d 2c" });
  assert.deepEqual(
    exact.boards.map((b) => b.cards),
    [["7h", "3d", "2c"]],
  );
  assert.equal(findExactFlops({ ...base, pattern: "As As" }).invalid, true);
  assert.equal(findExactFlops({ ...base, pattern: "Qh x" }).invalid, true);
});

test("suit orbits partition all physical boards with the correct multiplicities", () => {
  const groups = groupFlopsBySuit(findExactFlops(base).boards);
  assert.equal(groups.length, 1755);
  assert.equal(
    groups.reduce((n, group) => n + group.size, 0),
    22100,
  );
  assert.ok(groups.every(({ members, size }) => members.length === size));
  assert.equal(new Set(groups.flatMap(({ members }) => members)).size, 22100);
  const filtered = (pattern: string) =>
    groupFlopsBySuit(findExactFlops({ ...base, pattern }).boards);
  const [monotone] = filtered("As Ks Qs");
  assert.equal(monotone.size, 4);
  assert.equal(monotone.members.length, 1);
  const [rainbow] = filtered("As Kd Qh");
  assert.equal(rainbow.size, 24);
  assert.equal(rainbow.members.length, 1);
  assert.equal(filtered("QQJ").length, 2);
  assert.deepEqual(
    filtered("QQJ").map((group) => group.size),
    [12, 12],
  );
  assert.equal(filtered("Qs Qh Js")[0].key, filtered("Qh Qd Jh")[0].key);
  assert.notEqual(filtered("Qs Qh Js")[0].key, filtered("Qs Qh Jd")[0].key);
});
