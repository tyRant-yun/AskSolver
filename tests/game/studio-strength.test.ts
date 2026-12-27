import test from "node:test";
import assert from "node:assert/strict";
import { independentRankMade } from "../../runtime/engines/independent-hand-rank.mjs";
import {
  cardId,
  strengthOn,
} from "../../src/modules/analysis/studio-strength.ts";

test("best five matches the independent 5-of-7 oracle, including wheels, double trips, three pairs and board-only hands", () => {
  const cases = [
    "Ac 2c 3c 4c 5c Kh Ks",
    "Ac 2d 3h 4s 5c",
    "6c 5d 4s 3d 2d Ah",
    "As Ad Ah Kh Kc Kd 2s",
    "3c 3d 6c 6h 7s 7h Jd",
    "Ah Ad As Ac Kd 9s 8h",
    "5h 6h Qh 9h 7h Jh Kh",
    "Ac Ad Ah Kd Qh Jd Ts",
    "Tc Jc Qc Kc Ac 2s 2d",
    "Ah As 4d 5h 6h 4h 7h",
    "As Ks 9s 8s 7s 6s 5s",
  ];
  let seed = 0x72533;
  const next = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed;
  };
  function check(cards: number[]) {
    const actual = strengthOn(cards.slice(2))(cards[0], cards[1]);
    assert.equal(actual, independentRankMade(cards), cards.join(","));
  }
  for (const str of cases) check(str.split(" ").map(cardId));
  for (let n = 0; n < 3600; n++) {
    const cards = new Set<number>();
    while (cards.size < 5 + (n % 3)) cards.add(next() % 52);
    check([...cards]);
  }
  assert.equal(cardId("2c"), 0);
  assert.equal(cardId("As"), 51);
  assert.throws(() => cardId("aa"), /range-analysis-card/);
});
