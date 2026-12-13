/** Chips not yet invested at the current decision. No terminal settlement is implied. */
export function remainingStacksFromCommitments(
  startingStackCbb: number,
  cumulativePaidCbb: readonly number[],
): [number, number] | null {
  if (!Number.isSafeInteger(startingStackCbb) || startingStackCbb < 0 ||
      cumulativePaidCbb.length !== 2) return null;
  const [oop, ip] = cumulativePaidCbb;
  if (![oop, ip].every(p => Number.isSafeInteger(p) && p >= 0 && p <= startingStackCbb)) return null;
  return [(startingStackCbb - oop) / 100, (startingStackCbb - ip) / 100];
}
