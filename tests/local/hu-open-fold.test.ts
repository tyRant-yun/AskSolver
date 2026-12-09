import { test } from "node:test";
import assert from "node:assert/strict";
import {
  queryPreflopStudy,
  handoffPreflopStudy,
} from "../../runtime/analysis/preflop-study-source.ts";
const q = (
  path: number[],
  dataset: "hu-open-fold" | "hu-v1" = "hu-open-fold",
) => queryPreflopStudy({ path, dataset, limit: 1, offset: 0 });
test("Open/Fold retains its own tree and cache key in the HU reference workbench", () => {
  assert.deepEqual(q([], "hu-v1").actions, ["Limp", "Raise(250)", "Fold"]);
  const r = q([]);
  assert.equal(r.source.id, "hu-open-fold");
  assert.equal(
    r.source.sourceHash,
    "430daea9bfb83ed922b05eee4f26f1da91e0f2f467dd7684fc0e5f90bffe7982",
  );
  assert.deepEqual(r.actions, ["Raise(250)", "Fold"]);
  assert(
    Math.abs((r.frequencies[0].frequency ?? 0) - 1070.7396 / 1326) < 1e-10,
  );
  assert.deepEqual(q([], "hu-v1").actions, ["Limp", "Raise(250)", "Fold"]);
  const visit = (path: number[]): number[] => {
    const n = q(path);
    const counts = [
      +(n.status === "decision"),
      +(n.status === "flop"),
      +(n.status === "all-in"),
      +(n.status === "fold"),
    ];
    n.actions.forEach((_, i) =>
      visit([...path, i]).forEach((v, j) => (counts[j] += v)),
    );
    return counts;
  };
  assert.deepEqual(visit([]), [5, 3, 1, 5]);
  const handoff = handoffPreflopStudy({
    dataset: "hu-open-fold",
    path: [0, 0],
    board: ["2c", "7h", "Js"],
    offset: 0,
    limit: 1,
    scenario: { potBb: 5, stackBb: 97.5 },
  });
  assert.equal(handoff.source.id, "hu-open-fold");
  assert.equal(handoff.ranges[0]["2c2d"], undefined);
  assert.equal(handoff.ranges[0]["2d2h"], 10000);
  assert.equal(handoff.stack, 9750);
});
