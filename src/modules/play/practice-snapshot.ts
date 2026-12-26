import { z } from "zod";
import { practiceBoard, practiceSession } from "./practice.ts";
import {
  practiceActionSchema,
  actionPrice,
  type PracticeAction,
} from "./practice-evidence.ts";

const chips = z.number().int().nonnegative();
const pair = z.tuple([chips, chips]);
const index = chips.max(299);
const combo = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
const fields = practiceSession.shape;
const snapshot = z.strictObject({
  version: z.literal("practice-snapshot/1"),
  handId: z.string().uuid(),
  number: chips.positive(),
  revision: chips,
  created: z.iso.datetime(),
  hero: fields.hero,
  root: fields.root,
  rootHash: fields.rootHash,
  opponent: fields.opponent,
  profileHash: fields.profileHash,
  switchedAt: fields.switchedAt,
  repeat: fields.repeat,
  actions: z.array(practiceActionSchema).min(1).max(300),
  board: practiceBoard,
  combos: z.tuple([combo, combo]),
  returnedCbb: pair,
  finalStacksCbb: pair,
  payoffsCbb: z.tuple([z.number().int(), z.number().int()]),
  bot: z
    .array(
      z.strictObject({
        sequence: index,
        actor: fields.hero,
        requested: z.string().min(1),
        executed: z.string().min(1),
        elapsedMs: z.number().nonnegative(),
      }),
    )
    .max(300),
});
export type PracticeSnapshot = z.infer<typeof snapshot>;

// There can only be one uncalled balance at the end of a completed heads-up
// hand. A fold returns the full unmatched amount, a short call only the excess.
export function returnedChips(
  actions: readonly PracticeAction[],
): [number, number] {
  const bets: [number, number] = [0, 0];
  const last = actions.at(-1);
  if (!last) return bets;
  for (const a of actions)
    if (a.street === last.street) bets[a.actor] = a.toCbb;
  return [Math.max(0, bets[0] - bets[1]), Math.max(0, bets[1] - bets[0])];
}

function valid(snapshot: PracticeSnapshot) {
  const {
    root,
    board,
    combos,
    actions,
    bot,
    hero,
    finalStacksCbb,
    returnedCbb,
    payoffsCbb,
  } = snapshot;
  const all = [...board, ...combos.flatMap((c) => [c.slice(0, 2), c.slice(2)])];
  if (
    new Set(all).size !== all.length ||
    root.board.some((c, i) => c !== board[i]) ||
    combos.some((c, i) => !(root.ranges[i][c] > 0)) ||
    !!root.study !== (snapshot.opponent === "policy") ||
    (snapshot.switchedAt !== undefined &&
      (!root.study || snapshot.switchedAt >= actions.length)) ||
    (snapshot.repeat && actions[snapshot.repeat.from]?.actor !== hero)
  )
    return false;
  const stacks = [...root.stacksCbb],
    bets = [0, 0];
  let pot = root.potCbb,
    street = root.board.length - 2,
    actor = 0,
    checked = false,
    botIndex = 0,
    complete = false;
  for (const [sequence, a] of actions.entries()) {
    if (
      complete ||
      a.actor !== actor ||
      a.street !== street ||
      board.length < street + 2 ||
      stacks[actor] <= 0
    )
      return false;
    let expected: PracticeAction;
    try {
      expected = actionPrice(
        { pot, street, stacks, bets },
        {
          actor,
          kind: a.kind,
          ...(a.kind === "raise" ? { amount: a.toCbb } : {}),
        },
      );
    } catch {
      return false;
    }
    if (
      expected.toCbb !== a.toCbb ||
      expected.addedCbb !== a.addedCbb ||
      expected.callCbb !== a.callCbb ||
      expected.contestablePotCbb !== a.contestablePotCbb ||
      expected.uncallableCbb !== a.uncallableCbb
    )
      return false;
    if (actor !== hero) {
      const record = bot[botIndex++];
      if (
        !record ||
        record.actor !== actor ||
        record.sequence !== sequence ||
        record.requested !== record.executed
      )
        return false;
    }
    pot += a.addedCbb;
    stacks[actor] -= a.addedCbb;
    bets[actor] = a.toCbb;
    if (a.kind === "fold") {
      if (board.length !== street + 2) return false;
      complete = true;
    } else if (a.kind === "call" || (a.kind === "check" && checked)) {
      complete = street === 3 || stacks.includes(0);
      if (complete && board.length !== 5) return false;
      actor = 0;
      street++;
      checked = false;
      bets.fill(0);
    } else {
      actor = 1 - actor;
      checked = a.kind === "check";
    }
  }
  const paid = Math.floor(root.potCbb / 2);
  return (
    complete &&
    botIndex === bot.length &&
    payoffsCbb[0] + payoffsCbb[1] === 0 &&
    returnedChips(actions).every(
      (amount, i) =>
        amount === returnedCbb[i] &&
        finalStacksCbb[i] >= stacks[i] + amount &&
        finalStacksCbb[i] ===
          root.stacksCbb[i] +
            (i === 0 ? paid : root.potCbb - paid) +
            payoffsCbb[i],
    )
  );
}

export const practiceSnapshotSchema = snapshot.refine(
  valid,
  "牌局、相容底牌、价格、行动或结算不一致",
);
