/** Cross-flop math. Use full pre-board range weights, never already filtered board weights. */
type Range = Readonly<Record<string, number>>;
export type FlopReportInput = {
  ranges: readonly [Range, Range];
  actor: 0 | 1;
  actions: readonly string[];
  contextKey: string;
};
export type FlopReportSample = {
  board: readonly string[];
  contextKey: string;
  solutionId: string;
  quality: "target-met" | "budget-exhausted";
  actor: 0 | 1;
  actions: readonly string[];
  frequencies: readonly (number | null)[];
  evBb: number | null;
  equity: number | null;
};
const card = /^[2-9TJQKA][cdhs]$/;
const valid = (n: number | null): n is number =>
  n !== null && Number.isFinite(n);
export const FLOP_COUNT = (52 * 51 * 50) / 6;
const RUNOUTS_PER_HU_PAIR = (48 * 47 * 46) / 6;

export function flopBoardKey(board: readonly string[]) {
  if (
    board.length !== 3 ||
    new Set(board).size !== 3 ||
    board.some((c) => !card.test(c))
  ) {
    throw new RangeError("require three distinct legal flop cards");
  }
  return [...board].sort().join("");
}

function liveCombos(range: Range, blocked: ReadonlySet<string>) {
  const seen = new Set<string>();
  return Object.entries(range).flatMap(([combo, weight]) => {
    const a = combo.slice(0, 2),
      b = combo.slice(2);
    const key = a < b ? a + b : b + a;
    if (
      combo.length !== 4 ||
      !card.test(a) ||
      !card.test(b) ||
      a === b ||
      !valid(weight) ||
      weight < 0 ||
      seen.has(key)
    )
      throw new RangeError("invalid range combo or weight");
    seen.add(key);
    return !weight || blocked.has(a) || blocked.has(b)
      ? []
      : [{ a, b, key, weight }];
  });
}

/** Σ w(OOP) × w(IP) over compatible pairs surviving a board. Linear in range sizes. */
function jointMass(ranges: readonly [Range, Range], board: readonly string[]) {
  const blocked = new Set(board);
  const ip = liveCombos(ranges[1], blocked);
  const byCard = new Map<string, number>();
  const byCombo = new Map<string, number>();
  let total = 0;
  for (const { a, b, key, weight } of ip) {
    byCard.set(a, (byCard.get(a) ?? 0) + weight);
    byCard.set(b, (byCard.get(b) ?? 0) + weight);
    byCombo.set(key, weight);
    total += weight;
  }
  return liveCombos(ranges[0], blocked).reduce(
    (mass, { a, b, key, weight }) =>
      mass +
      weight *
        Math.max(
          0,
          total -
            (byCard.get(a) ?? 0) -
            (byCard.get(b) ?? 0) +
            (byCombo.get(key) ?? 0),
        ),
    0,
  );
}

/** Relative board probability from the same full, pre-board range pair. */
export function exactFlopWeights(ranges: readonly [Range, Range]) {
  const allMass = jointMass(ranges, []) * RUNOUTS_PER_HU_PAIR;
  if (!(allMass > 0) || !Number.isFinite(allMass))
    throw new RangeError("zero or non-finite compatible reach");
  return (board: readonly string[]) => {
    const key = flopBoardKey(board);
    const mass = jointMass(ranges, board);
    return { key, mass, coverage: mass / allMass };
  };
}

/**
 * Each exact flop is represented once, with no assumed suit symmetry. The complete
 * mass is all compatible hole-card assignments × C(48,3). The displayed weighted
 * average is conditional on solved samples; partial metric coverage stays explicit.
 */
export function aggregateFlopSamples(
  input: FlopReportInput,
  samples: readonly FlopReportSample[],
) {
  const exactWeight = exactFlopWeights(input.ranges);
  const keys = new Set<string>();
  const boards = samples.map((row) => {
    const { key, mass, coverage } = exactWeight(row.board);
    if (keys.has(key)) throw new RangeError("duplicate exact flop");
    keys.add(key);
    if (
      row.contextKey !== input.contextKey ||
      row.actor !== input.actor ||
      row.actions.length !== input.actions.length ||
      row.actions.some((action, index) => action !== input.actions[index]) ||
      row.frequencies.length !== input.actions.length
    )
      throw new RangeError("incomparable fixed solve");
    for (const value of [...row.frequencies, row.equity]) {
      if (value !== null && (!valid(value) || value < 0 || value > 1))
        throw new RangeError("invalid probability");
    }
    if (
      row.frequencies.every(valid) &&
      Math.abs(row.frequencies.reduce((n, value) => n + value!, 0) - 1) > 0.002
    )
      throw new RangeError("action frequencies do not sum to 1");
    if (row.evBb !== null && !valid(row.evBb))
      throw new RangeError("invalid EV");
    if (!(mass > 0)) throw new RangeError("sample has no compatible reach");
    return { ...row, key, mass, coverage };
  });
  const totalMass = boards.reduce((n, item) => n + item.mass, 0);
  const weighted = (metric: (row: FlopReportSample) => number | null) => {
    const known = boards.filter((row) => valid(metric(row)));
    const mass = known.reduce((n, row) => n + row.mass, 0);
    return {
      average:
        mass > 0 && Math.abs(mass - totalMass) <= totalMass * 1e-12
          ? known.reduce((n, row) => n + row.mass * metric(row)!, 0) / mass
          : null,
      knownCoverage: known.reduce((n, row) => n + row.coverage, 0),
    };
  };
  return {
    boards,
    rawBoardCount: FLOP_COUNT,
    coverage: boards.reduce((n, row) => n + row.coverage, 0),
    solvedCount: boards.length,
    budgetEndedCount: boards.filter((row) => row.quality === "budget-exhausted")
      .length,
    overall: {
      evBb: weighted((row) => row.evBb),
      equity: weighted((row) => row.equity),
      frequencies: input.actions.map((_, index) =>
        weighted((row) => row.frequencies[index]),
      ),
    },
  };
}
