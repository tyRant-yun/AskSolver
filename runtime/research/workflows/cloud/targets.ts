import { z } from "zod";
import { handClass } from "../../../../contracts/research-harness.ts";
import { studyCombo } from "../../../../contracts/solver/offline-study.ts";
import { comboHand, comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import type { Position } from "../../small-model-position.ts";

// The provider names referents. This file never scans a user's sentence
// for a rank, suit, intent, action or keyword. A quotation is an exact
// provenance pointer, not proof of what the quoted words mean.
export const references = z
  .array(
    z.strictObject({
      value: z.string().min(2).max(4),
      quote: z.string().min(1).max(160).nullish(),
    }),
  )
  .max(6);

export const physical = (v: string) => studyCombo.safeParse(v).success;
export const pair = (x: string) => [x.slice(0, 2), x.slice(2, 4)];
const isCard = (x: string) => x.length === 2 && "23456789TJQKA".includes(x[0]) && "cdhs".includes(x[1]);

export function quoted(question: string, fragment?: string | null) {
  return !!fragment?.trim() && question.includes(fragment.trim());
}

export type Targets = ReturnType<typeof resolveTargets>;
export function resolveTargets(
  q: string,
  p: Position,
  supplied: z.infer<typeof references> = [],
  previous?: string,
  reusableHands: readonly string[] = [],
) {
  const current = p.focus?.combo;
  const combos = new Set<string>(),
    hands = new Set<string>(),
    deals = new Set<string>();
  const blocked = new Set<string>();
  let duplicate = false,
    invalid = false;
  // All targets here came from the immediately preceding server turn.
  // A match only authorizes a new read at the same decision. Merely being
  // available never selects a hand for a task or opens it in the workbench.
  for (const hand of reusableHands) {
    if (
      p.id.kind === "decision" &&
      physical(hand) &&
      !pair(hand).some((c) => p.id.board.includes(c)) &&
      (!current || comboKey(hand) !== comboKey(current))
    )
      combos.add(comboKey(hand));
  }
  for (const ref of supplied) {
    // These IDs were bound by the host, independent of this turn's words.
    // Mentioning an old selection is not authorization to fetch it at a new node.
    if (physical(ref.value) && combos.has(comboKey(ref.value))) continue;
    if (physical(ref.value) && [current, previous].some((c) => c && comboKey(c) === comboKey(ref.value)))
      continue;
    if (ref.value === (p.focus?.hand ?? (current ? comboHand(current) : undefined))) continue;
    // Board cards can be context for a line (e.g. condition on this turn).
    // They confer no binding as a new subject or a candidate next deal.
    if (p.id.kind === "decision" && isCard(ref.value) && p.id.board.includes(ref.value)) continue;
    if (!quoted(q, ref.quote)) {
      invalid = true;
      continue;
    }
    const id = ref.value;
    if (isCard(id) && p.id.kind === "chance") {
      if (p.id.board.includes(id)) blocked.add(id);
      deals.add(id);
    } else if (p.id.kind === "decision" && id.length === 4 && pair(id).every(isCard)) {
      const [a, b] = pair(id);
      if (a === b) duplicate = true;
      for (const c of [a, b]) if (p.id.board.includes(c)) blocked.add(c);
      if (physical(id)) combos.add(comboKey(id));
      else invalid = true;
    } else if (p.id.kind === "decision" && handClass.safeParse(id).success) hands.add(id);
    else invalid = true;
  }
  return {
    combos: [...combos],
    hands: [...hands],
    deals: [...deals],
    invalid: invalid || duplicate || blocked.size > 0,
    blocked: [...blocked],
    duplicate,
    current,
    hand: p.focus?.hand ?? (current ? comboHand(current) : undefined),
  };
}
export function targetProblem(t: Targets) {
  if (t.blocked.length)
    return (
      t.blocked.join("、") +
      " 已在公共牌上，不能同时作为" +
      (t.deals.length ? "下一张公共牌" : "手牌") +
      "。请换一张未被占用的牌再比较。"
    );
  if (t.duplicate) return "同一张实体牌不能用两次。请说明两张牌各自的花色。";
}
