import assert from "node:assert/strict";
import { test } from "node:test";
import { remainingStacksFromCommitments } from "../../contracts/solver/remaining-stacks";

test("derive uncommitted centibb independently from the authoritative per-seat investments", () => {
  assert.deepEqual(remainingStacksFromCommitments(9000, [3980, 3980]), [50.2, 50.2]);
  assert.deepEqual(remainingStacksFromCommitments(9000, [3980, 2000]), [50.2, 70]);
  assert.deepEqual(remainingStacksFromCommitments(9000, [9000, 3980]), [0, 50.2]);
  for (const paid of [[], [0], [0, NaN], [0.1, 1], [-1, 0], [9001, 0]])
    assert.equal(remainingStacksFromCommitments(9000, paid), null);
  assert.equal(remainingStacksFromCommitments(NaN, [0, 0]), null);
});
