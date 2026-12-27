// Board-specific evaluator for exact range runouts. This is intentionally
// separate from the saved-study reference evaluator, which enumerates every
// five-card subset. Scores use the same category + five rank nibbles.
const ranks = "23456789TJQKA",
  suits = "cdhs";
export function cardId(card: string) {
  const rank = ranks.indexOf(card[0]),
    suit = suits.indexOf(card[1]);
  if (card.length !== 2 || rank < 0 || suit < 0)
    throw Error("range-analysis-card");
  return rank * 4 + suit;
}

const high = (mask: number) => 33 - Math.clz32(mask);
const withoutHigh = (mask: number) => mask ^ (1 << (31 - Math.clz32(mask)));
const kickers = new Uint32Array(1 << 13);
const straight = new Uint8Array(1 << 13);
for (let mask = 1; mask < kickers.length; mask++) {
  kickers[mask] = (high(mask) << 16) | (kickers[withoutHigh(mask)] >>> 4);
  const runs = mask & (mask << 1) & (mask << 2) & (mask << 3) & (mask << 4);
  straight[mask] = runs ? high(runs) : (mask & 0x100f) === 0x100f ? 5 : 0;
}

/** Board and hand have already been checked for physical collisions. */
export function strengthOn(board: readonly number[]) {
  let rank = 0,
    pair = 0,
    trip = 0,
    quad = 0;
  const suitMask = [0, 0, 0, 0];
  for (const c of board) {
    const bit = 1 << (c >>> 2);
    suitMask[c & 3] |= bit;
    quad |= bit & trip;
    trip |= bit & pair;
    pair |= bit & rank;
    rank |= bit;
  }
  // At most one suit can have three or more cards on a 3–5 card board.
  const suited = suitMask.findIndex((mask) => (kickers[mask] & 0xf00) !== 0);
  const flushMask = suitMask[suited] ?? 0;
  return (a: number, b: number) => {
    const x = 1 << (a >>> 2),
      y = 1 << (b >>> 2);
    const singles = rank | x | y;
    const doubles = pair | (rank & x) | ((rank | x) & y);
    const triples = trip | (pair & x) | ((pair | (rank & x)) & y);
    const quads = quad | (trip & x) | ((trip | (pair & x)) & y);
    if (suited >= 0) {
      const same =
        flushMask | ((a & 3) === suited ? x : 0) | ((b & 3) === suited ? y : 0);
      if (straight[same]) return (8 << 20) | (straight[same] << 16);
      // Five suited cards leave at most two other cards, precluding
      // quads or a full house.
      if (kickers[same] & 15) return (5 << 20) | kickers[same];
    }
    if (quads)
      return (7 << 20) | (high(quads) << 16) | (high(singles ^ quads) << 12);
    if (triples) {
      const rank3 = high(triples),
        bit = 1 << (rank3 - 2);
      if (doubles ^ bit)
        return (6 << 20) | (rank3 << 16) | (high(doubles ^ bit) << 12);
      if (!straight[singles])
        return (
          (3 << 20) | (rank3 << 16) | ((kickers[singles ^ bit] >>> 4) & 0xff00)
        );
    }
    if (straight[singles]) return (4 << 20) | (straight[singles] << 16);
    if (doubles) {
      const two = high(doubles),
        rest = withoutHigh(doubles);
      if (rest) {
        const other = high(rest);
        const single = singles ^ (1 << (two - 2)) ^ (1 << (other - 2));
        return (2 << 20) | (two << 16) | (other << 12) | (high(single) << 8);
      }
      return (
        (1 << 20) | (two << 16) | ((kickers[singles ^ doubles] >>> 4) & 0xfff0)
      );
    }
    return kickers[singles];
  };
}
