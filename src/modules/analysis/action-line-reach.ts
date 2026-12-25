import type { PreflopStudyNode } from "./preflop-study";

type StudyMass = Pick<PreflopStudyNode, "classes">;
export type ActionLineReach = Record<string, number | null>;

/** Conditional line probability is undefined without a positive compatible root mass. */
export type ComboLineReach = {
  probability: number | null;
  status: "available" | "unknown" | "no-denominator";
  numerator?: number;
  denominator?: number;
};
export type ActionLineReachDetail = {
  classes: ActionLineReach;
  /** Canonical unordered physical combo keys, never a hand-class approximation. */
  combos: Record<string, ComboLineReach>;
};

export function actionLineReach(
  root: StudyMass,
  current: StudyMass,
  branchFrequencies: (number | null)[],
): ActionLineReach {
  const path = branchFrequencies.reduce<number | null>(
    (p, edge) =>
      p !== null &&
      edge !== null &&
      Number.isFinite(edge) &&
      edge >= 0 &&
      edge <= 1 + 1e-6
        ? p * Math.min(1, edge)
        : null,
    1,
  );
  const posterior = new Map(
    current.classes.map((value) => [value.hand, value.probability]),
  );
  return Object.fromEntries(
    root.classes.map(({ hand, probability: prior }) => {
      if (
        path === null ||
        prior === null ||
        !Number.isFinite(prior) ||
        prior <= 0
      )
        return [hand, null];
      if (!branchFrequencies.length) return [hand, 1];
      if (path === 0) return [hand, 0];
      const p = posterior.get(hand);
      if (p == null || !Number.isFinite(p) || p < 0) return [hand, null];
      // Bayes: P(line | class) = P(class | line) P(line) / P(class).
      const reach = (p * path) / prior;
      return [hand, reach <= 1 + 1e-5 ? Math.min(1, reach) : null];
    }),
  );
}
