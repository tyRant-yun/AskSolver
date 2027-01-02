/** Independent check of the fixed HU policies. Enumerate private-card
 * compatibility exactly, then sample the board AND the suit orientation within
 * each compatible class pair. Never use this file to populate practice tables.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { handClasses } from "../src/modules/study/domain.ts";
import { cardId, strengthOn } from "../src/modules/analysis/studio-strength.ts";

export const ordered = ["pair", "s", "o"].flatMap((kind) =>
  handClasses
    .filter((h) =>
      kind === "pair" ? h.label.length === 2 : h.label.endsWith(kind),
    )
    .sort((a, b) => {
      const ranks = "AKQJT98765432";
      return (
        ranks.indexOf(a.label[0]) - ranks.indexOf(b.label[0]) ||
        ranks.indexOf(a.label[1]) - ranks.indexOf(b.label[1])
      );
    }),
);
export const labels = ordered.map((h) => h.label);
assert.equal(new Set(labels).size, 169);
assert.equal(labels[13], "AKs");
assert.equal(labels[91], "AKo");
const combos = ordered.map((h) =>
  h.combos.map((c) => [cardId(c.slice(0, 2)), cardId(c.slice(2))]),
);
export function compatiblePairs(i: number, j: number) {
  const pairs: number[][] = [];
  for (const [a, b] of combos[i])
    for (const [c, d] of combos[j])
      if (a !== c && a !== d && b !== c && b !== d) pairs.push([a, b, c, d]);
  return pairs;
}

// sfc32. Rejection before taking remainders avoids modulo bias.
function randomStream(seed: number) {
  let a = 0x243f6a88,
    b = 0x85a308d3,
    c = seed | 0,
    n = 1;
  const next = () => {
    const t = (a + b + n) | 0;
    n = (n + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 32; i++) next();
  const limits = Array.from(
    { length: 145 },
    (_, i) => Math.floor(4294967296 / i) * i,
  );
  return (bound: number) => {
    let v = next();
    while (v >= limits[bound]) v = next();
    return v % bound;
  };
}

function sample(
  pairs: number[][],
  draw: (n: number) => number,
  trials: number,
) {
  const decks = pairs.map((cards) =>
    Uint8Array.from(
      Array.from({ length: 52 }, (_, i) => i).filter((i) => !cards.includes(i)),
    ),
  );
  let score = 0,
    squares = 0;
  const board = [0, 0, 0, 0, 0];
  for (let t = 0; t < trials; t++) {
    const k = draw(pairs.length),
      cards = pairs[k],
      deck = decks[k];
    // A partial Fisher-Yates shuffle is uniform starting from any permutation.
    for (let s = 0; s < 5; s++) {
      const index = s + draw(48 - s),
        card = deck[index];
      deck[index] = deck[s];
      deck[s] = board[s] = card;
    }
    const rank = strengthOn(board);
    const hero = rank(cards[0], cards[1]),
      villain = rank(cards[2], cards[3]);
    const x = hero > villain ? 1 : hero === villain ? 0.5 : 0;
    score += x;
    squares += x * x;
  }
  const eq = score / trials;
  return { eq, se: Math.sqrt((squares / trials - eq * eq) / (trials - 1)) };
}

export function samplePhysical(trials: number, seed: number) {
  assert(Number.isSafeInteger(trials) && trials >= 256 && trials <= 1_048_576);
  assert(Number.isSafeInteger(seed) && seed > 0 && seed <= 0xffffffff);
  const draw = randomStream(seed),
    n = labels.length;
  const eq: number[] = Array(n * n).fill(0.5),
    se: number[] = Array(n * n).fill(0);
  for (let i = 0; i < n; i++) {
    // Same-class matchups have 50% mean equity by exchangeability.
    for (let j = i + 1; j < n; j++) {
      const s = sample(compatiblePairs(i, j), draw, trials);
      eq[i * n + j] = s.eq;
      eq[j * n + i] = 1 - s.eq;
      se[i * n + j] = se[j * n + i] = s.se;
    }
  }
  return { model: "hu-physical-showdown-v1", labels, seed, trials, eq, se };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [, , output, count = "65536", randomSeed = "1249927"] = process.argv;
  assert(output, "give a new output path");
  const start = performance.now();
  const matrix = samplePhysical(Number(count), Number(randomSeed));
  writeFileSync(output, JSON.stringify(matrix) + "\n", { flag: "wx" });
  console.log({
    trials: matrix.trials,
    seed: matrix.seed,
    boards: matrix.trials * 169 * 84,
    maxStandardError: Math.max(...matrix.se),
    aaVsKk: matrix.eq[1],
    seconds: (performance.now() - start) / 1000,
  });
}
