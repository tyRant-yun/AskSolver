import { allCombos, type RangeWeights } from "../study/domain.ts";

export type RangeHistory = {
  past: RangeWeights[];
  current: RangeWeights;
  future: RangeWeights[];
};

// The editor owns history for one seat. A template, swap or raw text edit
// supplies a new baseline. Allow the percent round trip in the parent draft.
export function historyFor(
  weights: RangeWeights,
  previous?: RangeHistory,
): RangeHistory {
  if (previous?.current === weights) return previous;
  if (
    previous &&
    allCombos.every((c) => {
      const expected = previous.current[c] ?? 0;
      const actual = weights[c] ?? 0;
      return expected === actual || (expected / 100) * 100 === actual;
    })
  )
    return previous;
  return { past: [], current: weights, future: [] };
}

export function recordRange(
  history: RangeHistory,
  next: RangeWeights,
): RangeHistory {
  if (allCombos.every((c) => (next[c] ?? 0) === (history.current[c] ?? 0)))
    return history;
  return {
    past: [...history.past.slice(-49), history.current],
    current: next,
    future: [],
  };
}

export function travelRange(
  history: RangeHistory,
  redo: boolean,
): RangeHistory {
  const { past, current, future } = history;
  if (redo)
    return future.length
      ? {
          past: [...past, current],
          current: future[0],
          future: future.slice(1),
        }
      : history;
  const before = past.at(-1);
  return before
    ? { past: past.slice(0, -1), current: before, future: [current, ...future] }
    : history;
}
