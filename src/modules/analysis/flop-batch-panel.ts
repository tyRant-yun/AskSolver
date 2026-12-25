import {
  findExactFlops,
  groupFlopsBySuit,
  permuteFlopSuits,
  suitPermutations,
} from "./flop-board-catalog.ts";

// A hand-designed diversity panel, not a random sample or a nearest-flop model.
export const panelVersion = "flop196-texture/1";
const unpaired =
  "AKQ AJT AK7 AT6 A72 A54 A32 KQJ KJ8 KQ4 K83 QJT Q95 Q72 JT9 J96 J73 T98 T85 T62 987 975 942 876 852 765 742 654 642 432".split(
    " ",
  );
const paired =
  "AAK AA7 AA2 KK8 QQJ JJ3 TT9 998 774 442 AKK AQQ A77 A22 KJJ K55 QTT 988 866 433".split(
    " ",
  );
const trips = "AAA KKK JJJ 888 555 222".split(" ");
const extraExact = [
  ["8h", "7d", "2c"],
  ["9c", "6s", "2d"],
  ["Qs", "8h", "4d"],
];
export const holdoutRankPattern = "J97";
export type PanelSize = 196 | 199;
export const boardKey = (cards: readonly string[]) =>
  [...cards].sort().join("");

export function flopPanel(size: PanelSize) {
  const groups = groupFlopsBySuit(
    findExactFlops({
      pattern: "",
      rankShape: "all",
      suitShape: "all",
    }).boards,
  );
  const byBoard = new Map(
    groups.flatMap((g) =>
      g.members.map((member) => [boardKey(member.cards), g] as const),
    ),
  );
  const rows = [
    ...groups
      .filter(({ representative }) => {
        const pattern = representative.map((c) => c[0]).join("");
        return [...unpaired, ...paired, ...trips].includes(pattern);
      })
      .map((g) => ({
        board: [...g.representative],
        orbit: g.key,
        physical: g.size,
      })),
    ...(size === 199
      ? extraExact.map((board) => {
          const g = byBoard.get(boardKey(board));
          if (!g) throw Error("Missing exact board");
          return { board: [...board], orbit: g.key, physical: g.size };
        })
      : []),
  ];
  if (rows.length !== size || new Set(rows.map((r) => r.orbit)).size !== size)
    throw Error("Flop panel definition changed");
  return rows;
}

// Range inputs are physical combo weights, with missing and explicit zero equivalent.
// Require ONE permutation preserving both seats' full original weights, not separate
// mappings per seat or coincidentally equal marginals after board blocking.
export function preservedSuitPermutations(
  ranges: readonly Record<string, number>[],
) {
  if (ranges.length !== 2) throw Error("Two positional ranges required");
  const sides = ranges.map((weights) => {
    const result = new Map<string, number>();
    for (const [combo, value] of Object.entries(weights)) {
      const cards = combo.match(/../g) ?? [];
      if (
        combo.length !== 4 ||
        cards.length !== 2 ||
        cards[0] === cards[1] ||
        cards.some((c) => !/^[2-9TJQKA][shdc]$/.test(c)) ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > 10000
      )
        throw Error("Invalid physical combo");
      const key = boardKey(cards);
      if (result.has(key)) throw Error("Duplicate combo");
      result.set(key, value);
    }
    return result;
  });
  return suitPermutations.filter((mapping) =>
    sides.every((side) =>
      [...side].every(([key, w]) => {
        const permuted = boardKey(permuteFlopSuits(key.match(/../g)!, mapping));
        return (side.get(permuted) ?? 0) === w;
      }),
    ),
  );
}

export function equivalentPhysicalBoards(
  board: readonly string[],
  mappings: readonly string[],
) {
  return [
    ...new Set(
      mappings.map((mapping) => boardKey(permuteFlopSuits(board, mapping))),
    ),
  ].sort();
}
