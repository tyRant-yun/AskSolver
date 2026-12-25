import assert from "node:assert/strict";
import { test } from "node:test";
import { sameDisplayedNumericScope } from "../../runtime/research/numeric-coach.ts";
const studyId = "a".repeat(64),
  i = { studyId, path: [0, 0, "2c"], seat: 1 as const };
test("display scope distinguishes path, seat and an explicit physical hand while allowing a matrix for the same parent", () => {
  const target = { kind: "combo", combo: "AhKd" } as const;
  assert(sameDisplayedNumericScope(i, target, { ...i, combo: "KdAh" }));
  assert(sameDisplayedNumericScope(i, target, i));
  assert(
    !sameDisplayedNumericScope(i, target, { ...i, seat: 0, combo: "AhKd" }),
  );
  assert(!sameDisplayedNumericScope(i, target, { ...i, combo: "AsKd" }));
  assert(!sameDisplayedNumericScope(i, target, { ...i, path: [0] }));
  assert(
    !sameDisplayedNumericScope(i, target, { ...i, studyId: "b".repeat(64) }),
  );
  assert(!sameDisplayedNumericScope(i, target, { studyId, path: i.path }));
  assert(!sameDisplayedNumericScope(i, target, { ...i, combo: "Ah" }));
});
test("class evidence allows a concrete member, but not another class or seat", () => {
  assert(
    sameDisplayedNumericScope(
      i,
      { kind: "hand", hand: "AKo" },
      { ...i, combo: "KdAh" },
    ),
  );
  assert(
    !sameDisplayedNumericScope(
      i,
      { kind: "hand", hand: "AKo" },
      { ...i, combo: "AdKd" },
    ),
  );
  assert(
    sameDisplayedNumericScope(i, { kind: "range" }, { ...i, combo: "AdKd" }),
  );
  assert(!sameDisplayedNumericScope(i, { kind: "range" }, { ...i, seat: 0 }));
});
