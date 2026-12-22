export function calculateShowdownEquity(input: {
  board: number[];
  hero: number[][];
  opponent: number[][];
}): { values: (number | null)[]; runouts: number };
