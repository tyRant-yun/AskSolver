import assert from "node:assert/strict";
import { Rules } from "../../runtime/game/rules.ts";
import { hash } from "../../runtime/store.ts";
import type { GameAction } from "../../src/modules/play/domain.ts";

export const deck = [..."23456789TJQKA"].flatMap((r) =>
  [..."cdhs"].map((s) => r + s),
);
export const fold = (actor: number): GameAction => ({ actor, kind: "fold" });
export const check = (actor: number): GameAction => ({ actor, kind: "check" });
export const call = (actor: number): GameAction => ({ actor, kind: "call" });
export const raise = (actor: number, amount: number): GameAction => ({
  actor,
  kind: "raise",
  amount,
});
export const multi = [
  fold(2),
  fold(3),
  raise(4, 267),
  call(5),
  fold(0),
  call(1),
  raise(1, 137),
  fold(4),
  call(5),
  check(1),
  check(5),
  raise(1, 111),
  call(5),
];

/** A full synthetic history verified by PokerKit. Never read a user database. */
export async function sixmaxFixture(
  actions: GameAction[] = multi,
  hero = 5,
  number = 1,
) {
  const rules = new Rules();
  try {
    const state = await rules.replay({ players: 6, deck, actions });
    assert(state.complete);
    const hand = {
      id: crypto.randomUUID(),
      number,
      revision: 0,
      players: 6,
      hero,
      deck,
      actions,
      marks: [],
      state,
      created: new Date().toISOString(),
    };
    const payload = {
      version: "riverline-hands/1",
      hands: [hand],
      studies: [],
    };
    return {
      handId: hand.id,
      backup: { payload, checksum: hash(payload), privateReplayData: true },
    };
  } finally {
    rules.close();
  }
}
