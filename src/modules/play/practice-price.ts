/** Pot shown by PokerKit includes overbets. Remove only what the actor cannot
 * match, using the effective price, before computing odds or reporting EV. */
export function contestablePot(
  pot: number,
  ownBet: number,
  facingBet: number,
  effectiveCall: number,
) {
  return pot - Math.max(0, facingBet - ownBet - effectiveCall);
}
