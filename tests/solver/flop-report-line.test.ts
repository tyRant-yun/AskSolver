import assert from "node:assert/strict";
import { test } from "node:test";
import {
  flopLineCoverage,
  readFlopActionTrace,
  resolveFlopTrace,
} from "../../src/modules/analysis/flop-report-line.ts";
import type { RealSolution } from "../../src/modules/analysis/real-domain.ts";
import type { TurnPath } from "../../contracts/solver/turn.ts";

const board = ["2c", "7h", "As"];
const solve = (id: string) =>
  ({ ref: { id, contentHash: id } }) as RealSolution;
type Input = { solutionId: string; path: TurnPath };
function callAt(mass: number) {
  return async <T>(
    _tool: unknown,
    input: Record<string, unknown> = {},
  ): Promise<T> => {
    const { solutionId, path } = input as Input;
    const isRoot = !path.length;
    const actions =
      solutionId === "a" ? ["Check", "Bet(100)"] : ["Bet(100)", "Check"];
    return {
      solution: { contentHash: solutionId },
      node: {
        path,
        board,
        kind: "decision",
        actor: isRoot ? 0 : 1,
        actions: isRoot ? actions : ["Check"],
        potBb: 2,
        investedBb: [0, 0],
      },
      aggregate: { denominator: isRoot ? 10 : mass },
    } as T;
  };
}
test("cross-flop line matches semantic actions even when local indexes differ and uses joint reach", async () => {
  const cancelled = () => false;
  const trace = await readFlopActionTrace(
    callAt(6),
    solve("a"),
    board,
    [{ kind: "action", index: 0 }],
    cancelled,
  );
  assert.equal(trace[0].action, "Check");
  const result = await resolveFlopTrace(
    callAt(2),
    solve("b"),
    board,
    0.05,
    trace,
    cancelled,
  );
  assert.deepEqual(result.path, [{ kind: "action", index: 1 }]);
  assert.equal(result.reach, 0.2);
  assert.ok(Math.abs(result.coverage - 0.01) < 1e-12);
  assert.equal(
    (
      await resolveFlopTrace(
        callAt(0),
        solve("b"),
        board,
        0.05,
        trace,
        cancelled,
      )
    ).coverage,
    0,
  );
});
test("conditional line uses board prior × actual reach; impossible mass is never guessed", () => {
  const a = flopLineCoverage(0.03, 20, 15).coverage;
  const b = flopLineCoverage(0.06, 40, 10).coverage;
  assert.ok(Math.abs((a * 8 + b * 2) / (a + b) - 5.6) < 1e-12);
  assert.throws(() => flopLineCoverage(0.03, 10, 11), /概率/);
  assert.throws(() => flopLineCoverage(0.03, 0, 1), /概率/);
});
