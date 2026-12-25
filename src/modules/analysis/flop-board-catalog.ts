const ranks = "AKQJT98765432";
const suits = "shdc";
type RankShape = "all" | "paired" | "unpaired" | "trips";
type SuitShape = "all" | "mono" | "two" | "rainbow";
export type FlopBoardFilter = {
  pattern: string;
  rankShape: RankShape;
  suitShape: SuitShape;
};
type ExactFlop = {
  cards: string[];
  rankShape: Exclude<RankShape, "all">;
  suitShape: Exclude<SuitShape, "all">;
};
let deckFlops: ExactFlop[] | undefined;
function allExactFlops() {
  if (deckFlops) return deckFlops;
  const cards = [...ranks].flatMap((rank) =>
    [...suits].map((suit) => rank + suit),
  );
  const out: ExactFlop[] = [];
  for (let i = 0; i < cards.length; i++)
    for (let j = i + 1; j < cards.length; j++)
      for (let k = j + 1; k < cards.length; k++) {
        const board = [cards[i], cards[j], cards[k]];
        const r = new Set(board.map((v) => v[0])).size;
        const s = new Set(board.map((v) => v[1])).size;
        out.push({
          cards: board,
          rankShape: r === 1 ? "trips" : r === 2 ? "paired" : "unpaired",
          suitShape: s === 1 ? "mono" : s === 2 ? "two" : "rainbow",
        });
      }
  deckFlops = out;
  return out;
}
export function findExactFlops(filter: FlopBoardFilter) {
  const plain = filter.pattern
    .replace(/♠/g, "s")
    .replace(/♥/g, "h")
    .replace(/♦/g, "d")
    .replace(/♣/g, "c")
    .trim()
    .replace(/10/gi, "T")
    .toUpperCase();
  const tokens = plain
    ? (plain.replace(/[\s,，]+/g, "").match(/[AKQJT2-9][SHDC]?/g) ?? [])
    : [];
  if (tokens.length > 3 || tokens.join("") !== plain.replace(/[\s,，]+/g, ""))
    return { boards: [] as ExactFlop[], invalid: true };
  const exact = tokens
    .filter((t) => t.length === 2)
    .map((t) => t[0] + t[1].toLowerCase());
  if (new Set(exact).size !== exact.length)
    return { boards: [] as ExactFlop[], invalid: true };
  const wantedRanks = tokens.filter((t) => t.length === 1);
  return {
    invalid: false,
    boards: allExactFlops().filter((board) => {
      if (
        (filter.rankShape !== "all" && board.rankShape !== filter.rankShape) ||
        (filter.suitShape !== "all" && board.suitShape !== filter.suitShape) ||
        !exact.every((card) => board.cards.includes(card))
      )
        return false;
      const remaining = board.cards
        .filter((card) => !exact.includes(card))
        .map((card) => card[0]);
      return wantedRanks.every((rank) => {
        const ix = remaining.indexOf(rank);
        if (ix < 0) return false;
        remaining.splice(ix, 1);
        return true;
      });
    }),
  };
}

// Board geometry only. Every group is the orbit of its physical cards under
// all 24 global suit permutations. This makes no assertion about range weights.
export const suitPermutations = Object.freeze(
  [...suits].flatMap((a) =>
    [...suits]
      .filter((b) => b !== a)
      .flatMap((b) =>
        [...suits]
          .filter((c) => c !== a && c !== b)
          .map(
            (c) =>
              a +
              b +
              c +
              [...suits].find((d) => d !== a && d !== b && d !== c)!,
          ),
      ),
  ),
);
export function permuteFlopSuits(cards: readonly string[], mapping: string) {
  if (!suitPermutations.includes(mapping))
    throw Error("Invalid suit permutation");
  return cards.map((card) => {
    if (!/^[2-9TJQKA][shdc]$/.test(card)) throw Error("Invalid card");
    return card[0] + mapping[suits.indexOf(card[1])];
  });
}
function orbitKey(board: ExactFlop) {
  let key: string | undefined;
  for (const mapping of suitPermutations) {
    const candidate = board.cards
      .map((card) => card[0] + mapping[suits.indexOf(card[1])])
      .sort()
      .join("");
    if (!key || candidate < key) key = candidate;
  }
  return key!;
}
type SuitOrbit = {
  key: string;
  representative: string[];
  size: number;
};
let boardOrbits: Map<ExactFlop, SuitOrbit> | undefined;
function getBoardOrbits() {
  if (boardOrbits) return boardOrbits;
  const byKey = new Map<string, SuitOrbit>();
  boardOrbits = new Map();
  for (const board of allExactFlops()) {
    const key = orbitKey(board);
    let group = byKey.get(key);
    if (!group) {
      group = { key, representative: board.cards, size: 0 };
      byKey.set(key, group);
    }
    group.size++;
    boardOrbits.set(board, group);
  }
  return boardOrbits;
}
export function groupFlopsBySuit(boards: readonly ExactFlop[]) {
  const assignments = getBoardOrbits();
  const matching = new Map<SuitOrbit, ExactFlop[]>();
  for (const board of boards) {
    const group = assignments.get(board);
    if (!group) continue;
    const rows = matching.get(group);
    if (rows) rows.push(board);
    else matching.set(group, [board]);
  }
  return [...matching].map(([group, members]) => ({ ...group, members }));
}
