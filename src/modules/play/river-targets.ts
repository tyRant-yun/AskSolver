// Deterministic public budget for heads-up river practice. A price is a
// raise-to in this street. No extra off-tree action is inserted at the cap.
export const raiseBudget = Object.freeze({
  maxPrices: 5,
  // The old 1.6M cap left only 176 rounds for two complete ranges.
  // Spend less on tiny trees and retain at least 448 rounds at maximum width.
  maxRounds: 768,
  rowVisits: 6000000,
});

export function raiseRounds(width: number, prices: number) {
  const passes = Math.floor(
    raiseBudget.rowVisits / ((width + 32) * (prices + 1)),
  );
  return Math.min(raiseBudget.maxRounds, Math.floor(passes / 16) * 16);
}

// All amounts are cbb. The target includes the pending call. For the last
// short raise the actor puts in the remaining effective stack. This recipe
// is valid only for equal stacks and one offered fraction on both seats.
export function riverTargets(
  pot: number,
  stack: number,
  minimum: number,
  fraction: number,
) {
  const prices: number[] = [];
  let high = 0,
    increment = minimum;
  while (high < stack) {
    if (prices.length >= raiseBudget.maxPrices) return undefined;
    const offered = Math.round(high + fraction * (pot + 2 * high));
    const target = Math.min(stack, Math.max(high + increment, offered));
    if (!Number.isSafeInteger(target) || target <= high) return undefined;
    prices.push(target);
    increment = target - high;
    high = target;
  }
  return prices;
}
