import { z } from "zod";
import { menuReceipt, riverGame } from "./river-menu.ts";
import { riverTargets } from "./river-targets.ts";
import { experimentRef } from "./practice-experiment.ts";
import type { PracticeResult } from "./practice.ts";
import { parseRangeSnapshot } from "../analysis/studio-snapshot.ts";
import {
  matchesOpponent,
  matchesMethod,
  practiceMethod,
  practiceSearch,
  practiceBoard,
  practiceSession,
} from "./practice.ts";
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
  tuning: fields.tuning,
  experiment: experimentRef.optional(),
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
        method: practiceMethod.optional(),
        search: practiceSearch.optional(),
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

/**
 * PokerKit prices a dead pot with artificial, zero-sum antes. Keep that
 * ledger unchanged for replay. If a closed preflop line led directly here,
 * use each survivor's actual buy-in and preserve the folded seats' chips.
 */
export function practiceResult({
  root,
  actions,
  finalStacksCbb,
}: {
  root: PracticeSnapshot["root"];
  actions: readonly PracticeAction[];
  finalStacksCbb: readonly number[];
}): PracticeResult {
  const line =
    root.board.length === 3 && root.rangeSnapshot
      ? parseRangeSnapshot(root.rangeSnapshot)
      : undefined;
  const start = line?.startStackCbb;
  const [a, b] = returnedChips(actions);
  const awardedCbb =
    actions.reduce((n, x) => n + x.addedCbb, root.potCbb) - a - b;
  if (start != null && line?.history.length) {
    if (
      line.potCbb !== root.potCbb ||
      !root.stacksCbb.every((v) => v === line.stackCbb)
    )
      throw Error("翻前行动与起始筹码不一致");
    return {
      basis: "preflop",
      netCbb: [finalStacksCbb[0] - start, finalStacksCbb[1] - start],
      deadCbb: root.potCbb - 2 * (start - line.stackCbb),
      awardedCbb,
    };
  }
  const half = Math.floor(root.potCbb / 2);
  return {
    basis: "split",
    netCbb: [
      finalStacksCbb[0] - root.stacksCbb[0] - half,
      finalStacksCbb[1] - root.stacksCbb[1] - (root.potCbb - half),
    ],
    deadCbb: null,
    awardedCbb,
  };
}

// Belief updates preserve a positive weight unless the hand was blocked
// at that street or had no compatible opponent then. Check the public
// budget without using the dealt opponent, a solution or Bayes weights.
function riverWidth({ root, board, actions }: PracticeSnapshot) {
  const sides = root.ranges.map((r) => Object.keys(r).filter((h) => r[h] > 0));
  const free = (h: string, b: string[]) =>
    !b.includes(h.slice(0, 2)) && !b.includes(h.slice(2));
  return sides.reduce((total, side, seat) => {
    const previous = actions
      .filter((a) => a.actor === seat && a.street < 3)
      .at(-1);
    const others = previous
      ? sides[1 - seat].filter((h) =>
          free(h, board.slice(0, previous.street + 2)),
        )
      : undefined;
    return (
      total +
      side.filter(
        (h) =>
          free(h, board) &&
          (!others ||
            others.some(
              (other) =>
                !h.includes(other.slice(0, 2)) && !h.includes(other.slice(2)),
            )),
      ).length
    );
  }, 0);
}

function validMenu(
  snapshot: PracticeSnapshot,
  sequence: number,
  pot: number,
  stacks: number[],
  bets: number[],
  record: PracticeSnapshot["bot"][number],
) {
  const { root, tuning, actions } = snapshot;
  const receipt = record.search;
  if (tuning?.kind !== "balanced" || !tuning.menu || receipt?.status !== "menu")
    return false;
  const prefix = actions
    .slice(0, sequence)
    .filter((v) => v.street === 3)
    .map((v) => ({
      kind: v.kind,
      actor: v.actor,
      ...(v.kind === "raise" ? { amount: v.toCbb } : {}),
    }));
  const fraction = root.betPotFractions?.[2] ?? receipt.fraction;
  const game = riverGame(
    pot - bets[0] - bets[1],
    stacks.map((v, i) => v + bets[i]),
    root.minBetCbb,
    fraction,
    tuning.menu,
    prefix,
  );
  if (typeof game === "string") return false;
  const a = actions[sequence];
  const current = game.nodes[game.current];
  if (
    !current.actions.some(
      (x) =>
        x.actor === a.actor &&
        x.kind === a.kind &&
        (a.kind !== "raise" || x.amount === a.toCbb),
    )
  )
    return false;
  const expected = menuReceipt(game, fraction, riverWidth(snapshot));
  return (
    receipt.fraction === fraction &&
    receipt.effectiveCbb === expected.effectiveCbb &&
    receipt.rounds === expected.rounds &&
    receipt.nodeCount === expected.nodeCount &&
    receipt.targetsCbb.length === expected.targetsCbb.length &&
    receipt.targetsCbb.every((v, i) => v === expected.targetsCbb[i]) &&
    receipt.added.length === expected.added.length &&
    receipt.added.every(
      (v, i) =>
        v.step === expected.added[i].step &&
        v.toCbb === expected.added[i].toCbb &&
        v.effectiveCbb === expected.added[i].effectiveCbb,
    )
  );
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
    (root.randomFlop && (!!root.study || root.board.length !== 3)) ||
    root.board.some((c, i) => c !== board[i]) ||
    combos.some((c, i) => !(root.ranges[i][c] > 0)) ||
    !matchesOpponent(snapshot.opponent, snapshot.tuning) ||
    !!root.study !== (snapshot.opponent === "policy") ||
    (snapshot.experiment &&
      (!root.study || snapshot.experiment.actor === hero)) ||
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
        record?.search?.status === "menu" &&
        !validMenu(snapshot, sequence, pot, stacks, bets, record)
      )
        return false;
      if (record?.search?.status === "raises") {
        const { fraction, targetsCbb } = record.search;
        const start = stacks[0] + bets[0];
        if (
          start !== stacks[1] + bets[1] ||
          (root.betPotFractions && root.betPotFractions[2] !== fraction)
        )
          return false;
        const prices = riverTargets(
          pot - bets[0] - bets[1],
          start,
          root.minBetCbb,
          fraction,
        );
        if (
          !prices ||
          prices.length !== targetsCbb.length ||
          prices.some((v, k) => v !== targetsCbb[k])
        )
          return false;
        const raises = actions
          .slice(0, sequence + 1)
          .filter((v) => v.street === 3 && v.kind === "raise");
        if (raises.some((v, j) => v.toCbb !== prices[j])) return false;
      }
      if (
        !record ||
        record.actor !== actor ||
        record.sequence !== sequence ||
        !matchesMethod(snapshot, record, a.street) ||
        (record.search?.status === "used" &&
          record.search.priceCbb !==
            Math.min(stacks[0] + bets[0], stacks[1] + bets[1]))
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
