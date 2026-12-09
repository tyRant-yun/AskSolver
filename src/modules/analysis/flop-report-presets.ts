type Candidate = {
  solution: { id: string };
  board: string[];
  coverage: number;
};
export type FlopSelectionPreset = "coverage" | "texture" | "similar";
const key = (cards: string[]) => [...cards].sort().join("");

function textureKey(cards: string[]) {
  return (
    new Set(cards.map((card) => card[0])).size +
    ":" +
    new Set(cards.map((card) => card[1])).size
  );
}
function matchedRanks(a: string[], b: string[]) {
  const ranks = b.map((card) => card[0]);
  let matches = 0;
  for (const card of a) {
    const i = ranks.indexOf(card[0]);
    if (i >= 0) {
      matches++;
      ranks.splice(i, 1);
    }
  }
  return matches;
}
export function selectFlopPreset(
  sources: readonly Candidate[],
  preset: FlopSelectionPreset,
  cap: number,
  anchor: string[],
) {
  const chosen = new Set<string>();
  const available = [...sources]
    .filter(
      (item) =>
        item.board.length === 3 &&
        Number.isFinite(item.coverage) &&
        item.coverage > 0,
    )
    .sort(
      (a, b) =>
        b.coverage - a.coverage ||
        key(a.board).localeCompare(key(b.board)) ||
        a.solution.id.localeCompare(b.solution.id),
    )
    .filter((item) => {
      const boardKey = key(item.board);
      if (chosen.has(boardKey)) return false;
      chosen.add(boardKey);
      return true;
    });
  const limit = Math.max(0, Math.trunc(cap));
  if (preset === "similar") {
    const diff = (board: string[]) =>
      Number(key(board) === key(anchor)) * 10 +
      matchedRanks(board, anchor) * 2 +
      Number(textureKey(board) === textureKey(anchor));
    available.sort((a, b) => diff(b.board) - diff(a.board));
  }
  if (preset !== "texture")
    return available.slice(0, limit).map((row) => row.solution.id);
  const spread: Candidate[] = [],
    remainder: Candidate[] = [];
  const seenTextures = new Set<string>();
  for (const item of available) {
    const texture = textureKey(item.board);
    if (seenTextures.has(texture)) remainder.push(item);
    else {
      seenTextures.add(texture);
      spread.push(item);
    }
  }
  return [...spread, ...remainder]
    .slice(0, limit)
    .map((row) => row.solution.id);
}
