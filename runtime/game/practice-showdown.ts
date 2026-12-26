import { practicalHandRank } from "../../engines/policy-core/practical.ts";
import type { PracticeEvidence } from "../../src/modules/play/practice-evidence.ts";
import { splitCombo } from "./practice-deal.ts";

// A superset of the actual facing range is intentional. No hidden cards, node
// reach cutoffs, or assumptions about bluff frequencies can produce this proof.
export function riverShowdown(
  board: readonly string[],
  own: readonly string[],
  rootRange: Readonly<Record<string, number>>,
): PracticeEvidence["terminalProof"] {
  if (board.length !== 5 || own.length !== 2) return;
  const blocked = new Set([...board, ...own]);
  const rank = practicalHandRank([...blocked]);
  let compatible = 0,
    outcome: "win" | "lose" | undefined;
  for (const [combo, weight] of Object.entries(rootRange)) {
    if (!(weight > 0)) continue;
    const cards = splitCombo(combo);
    if (cards.some((c) => blocked.has(c))) continue;
    const value = practicalHandRank([...board, ...cards]);
    if (value === rank) return;
    const result = rank > value ? "win" : "lose";
    if (outcome && result !== outcome) return;
    outcome = result;
    compatible++;
  }
  if (outcome) return { rule: "all-in-river/1", outcome, compatible };
}
