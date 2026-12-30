// The HU reader enumerates all physical deals. Given a compatible pair of
// holdings, four hole cards are unavailable in addition to the known board.
// P(deal c) = P(c not held | line) / (52 - board.length - 4).
// Use this inversion only for a complete ordinary HU deck.
export function heldPct(boardLength: number, legalDeals: number, probabilityPct: number) {
  if (![3, 4].includes(boardLength) || legalDeals !== 52 - boardLength || !Number.isFinite(probabilityPct))
    return;
  const result = 100 - probabilityPct * (legalDeals - 4);
  if (result < -1e-6 || result > 100 + 1e-6) return;
  return Math.abs(result) < 1e-7 ? 0 : Math.min(100, Math.max(0, result));
}
