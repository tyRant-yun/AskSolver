/** Values for one common public action line, already conditioned on reaching it. */
type EquityRow = {
  coverage: number;
  ev: number | null;
  eq: number | null;
  potBb: number;
};
export function flopMetric<T extends { coverage: number }>(
  rows: readonly T[],
  read: (row: T) => number | null,
) {
  let total = 0,
    known = 0,
    mass = 0,
    knownMass = 0,
    sum = 0;
  for (const row of rows) {
    if (!Number.isFinite(row.coverage) || row.coverage <= 0) continue;
    total++;
    mass += row.coverage;
    const value = read(row);
    if (value === null || !Number.isFinite(value)) continue;
    known++;
    knownMass += row.coverage;
    sum += row.coverage * value;
  }
  return {
    total,
    known,
    mass,
    knownMass,
    average: mass > 0 && known === total ? sum / mass : null,
  };
}
export function flopEqr(ev: number | null, equityValueBb: number | null) {
  return ev !== null &&
    Number.isFinite(ev) &&
    equityValueBb !== null &&
    Number.isFinite(equityValueBb) &&
    equityValueBb > 0
    ? ev / equityValueBb
    : null;
}
export function flopEquityValue(row: EquityRow) {
  return row.eq !== null &&
    Number.isFinite(row.eq) &&
    row.eq >= 0 &&
    row.eq <= 1 &&
    Number.isFinite(row.potBb) &&
    row.potBb > 0
    ? row.eq * row.potBb
    : null;
}
export function flopEqrOverall(rows: readonly EquityRow[]) {
  return flopEqr(
    flopMetric(rows, (row) => row.ev).average,
    flopMetric(rows, flopEquityValue).average,
  );
}
