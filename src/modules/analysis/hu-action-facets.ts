import type { ResultRow } from "./ResultViews";
import type { RangeDistributionRow } from "./range-distribution";

export function comboCards(value: string): [string, string] | null {
  const p = value.match(/^[2-9TJQKA][shdc][2-9TJQKA][shdc]$/i);
  if (!p) return null;
  const a = value[0].toUpperCase() + value[1].toLowerCase();
  const b = value[2].toUpperCase() + value[3].toLowerCase();
  return a === b ? null : [a, b];
}
export const validVector = (
  v: number[] | null | undefined,
  n: number,
): v is number[] =>
  !!v &&
  v.length === n &&
  n > 0 &&
  v.every((x) => Number.isFinite(x) && x >= 0 && x <= 1.000001) &&
  Math.abs(v.reduce((a, b) => a + b, 0) - 1) <= 1e-5;

export function actorBlockerEffect(
  rows: readonly RangeDistributionRow[],
  selectedCombo: string,
  board: readonly string[],
  n: number,
) {
  const hand = comboCards(selectedCombo);
  if (!hand || hand.some((c) => board.includes(c)) || n < 1) return null;
  const global = Array<number>(n).fill(0);
  const after = Array<number>(n).fill(0);
  let baseMass = 0,
    kept = 0,
    removed = 0;
  for (const row of rows) {
    const cards = comboCards(row.combo);
    const reach = row.ownReachWeight;
    const probability = row.conditionalProbability;
    if (
      !cards ||
      probability == null ||
      !Number.isFinite(probability) ||
      probability < 0 ||
      reach == null ||
      !Number.isFinite(reach) ||
      reach < 0
    )
      return null;
    if (cards.some((c) => board.includes(c))) {
      if (reach !== 0 || probability !== 0) return null;
      continue;
    }
    const excluded = cards.some((c) => hand.includes(c));
    const need = probability > 0 || (!excluded && reach > 0);
    if (need && !validVector(row.allocation, n)) return null;
    baseMass += probability;
    if (excluded) {
      removed += reach;
    } else kept += reach;
    row.allocation?.forEach((p, i) => {
      if (probability > 0) global[i] += probability * p;
      if (!excluded && reach > 0) after[i] += reach * p;
    });
  }
  if (Math.abs(baseMass - 1) > 1e-5 || kept <= 0) return null;
  return {
    rawExcludedFraction: removed / (removed + kept),
    actions: global.map((g, i) => ({
      baseline: g / baseMass,
      conditioned: after[i] / kept,
      delta: after[i] / kept - g / baseMass,
    })),
  };
}

type Item = { combo: string; weight: number; vector: number[] };
const distance = (a: number[], b: number[]) =>
  a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0);
/** Deterministic weighted k-means on the currently visible real action vectors. No model inference. */
export function strategyGroups(rows: readonly ResultRow[], n: number) {
  const eligible: Item[] = rows
    .flatMap((r) => {
      const w = r.conditionalProbability;
      return w != null &&
        Number.isFinite(w) &&
        w > 0 &&
        validVector(r.allocation, n)
        ? [{ combo: r.combo, weight: w, vector: r.allocation }]
        : [];
    })
    .sort((a, b) => b.weight - a.weight || a.combo.localeCompare(b.combo));
  const coveredMass = eligible.reduce((n, x) => n + x.weight, 0);
  const knownTotal = rows.reduce(
    (n, x) =>
      n + ((x.conditionalProbability ?? 0) > 0 ? x.conditionalProbability! : 0),
    0,
  );
  if (!eligible.length) return { groups: [], coveredMass, knownTotal };
  let centers = [eligible[0].vector];
  while (centers.length < 4) {
    let far = 1e-10,
      next: number[] | null = null;
    for (const x of eligible) {
      const score = Math.min(...centers.map((c) => distance(c, x.vector)));
      if (score > far) {
        far = score;
        next = x.vector;
      }
    }
    if (!next) break;
    centers.push(next);
  }
  const assign = () =>
    eligible.map((r) => {
      let best = 0;
      for (let i = 1; i < centers.length; i++)
        if (distance(r.vector, centers[i]) < distance(r.vector, centers[best]))
          best = i;
      return best;
    });
  for (let i = 0; i < 12; i++) {
    const owners = assign();
    const next = centers.map((c, k) => {
      const found = eligible.filter((_, j) => owners[j] === k);
      const mass = found.reduce((s, r) => s + r.weight, 0);
      return mass
        ? c.map(
            (_, j) =>
              found.reduce((s, r) => s + r.vector[j] * r.weight, 0) / mass,
          )
        : c;
    });
    if (next.every((v, k) => distance(v, centers[k]) < 1e-12)) {
      centers = next;
      break;
    }
    centers = next;
  }
  const final = assign();
  const groups = centers
    .map((_, i) => {
      const found = eligible.filter((_, k) => final[k] === i);
      const mass = found.reduce((s, r) => s + r.weight, 0);
      const frequencies = Array.from({ length: n }, (_, k) =>
        mass ? found.reduce((s, r) => s + r.weight * r.vector[k], 0) / mass : 0,
      );
      return { id: i, mass, frequencies, combos: found.map((r) => r.combo) };
    })
    .filter((g) => g.mass > 0);
  return { groups, coveredMass, knownTotal };
}
