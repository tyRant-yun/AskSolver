import { allCombos, handClasses, type RangeWeights } from "../study/domain.ts";
import { centibb } from "./river-tree-draft.ts";
import { weightedCombos } from "./range-builder-model.ts";
import { validateRanges, type Slot } from "./studio-line.ts";
import type { StudioData } from "./studio-session.ts";
import type {
  HuDecision,
  HuGame,
  HuMove,
  HuSnapshot,
} from "./hu-reference-types.ts";
import { nodeAt } from "./hu-reference.ts";

export function lineAmounts(line: StudioData) {
  function exact(text: string) {
    try {
      return centibb(text.trim()) / 100;
    } catch {
      return NaN;
    }
  }
  return {
    stack: exact(line.sizes.stack),
    open: exact(line.sizes.open),
    three: exact(line.sizes.three),
    four: exact(line.sizes.four),
  };
}
export function matchGame(line: StudioData, file: HuSnapshot) {
  if (line.pair) return;
  const s = lineAmounts(line);
  if (s.stack !== file.depth) return;
  return file.games.find((g) =>
    g.sizes
      ? g.sizes.open === s.open &&
        g.sizes.three === s.three &&
        g.sizes.four === s.four
      : nodeAt(g, [])!.actions.some((a) => a.move === s.open),
  );
}
export function studioHuSelection(line: StudioData) {
  const { open, three, four } = lineAmounts(line);
  const path: HuMove[] =
    line.slot === "open"
      ? []
      : line.slot === "three" || line.slot === "call"
        ? [open]
        : line.slot === "defend" || line.slot === "four"
          ? [open, three]
          : [open, three, four];
  const move: HuMove =
    line.slot === "open"
      ? open
      : line.slot === "three"
        ? three
        : line.slot === "four"
          ? four
          : "call";
  return { path, move };
}

export type DraftComparison =
  | {
      status: "ok";
      slot: Slot;
      reach: number;
      frequency: number;
      own: number;
      coverage: number;
      byHand: (number | null)[];
      share: number[];
    }
  | {
      status:
        | "table"
        | "depth"
        | "amount"
        | "empty"
        | "uncovered"
        | "other"
        | "incompatible"
        | "invalid";
    };

// A Studio line stores absolute *own* reach per combo (0…10000), not
// conditional frequencies. Weight each combo by compatible opposing mass.
// Do not use 169-class averages for asymmetric hand edits.
export function compareHuDraft(
  line: StudioData,
  file: HuSnapshot,
  game: HuGame,
  node: HuDecision,
  move: HuMove,
): DraftComparison {
  if (line.pair) return { status: "table" };
  const s = lineAmounts(line);
  if (!line.sizes.stack.trim()) return { status: "empty" };
  if (s.stack !== file.depth) return { status: "depth" };
  if (
    !file.games.includes(game) ||
    !game.nodes.includes(node) ||
    !node.actions.some((a) => a.move === move)
  )
    return { status: "uncovered" };
  if (matchGame(line, file) !== game) return { status: "amount" };
  const stage = node.path.length;
  const sizes = [s.open, s.three, s.four];
  if (stage > 3 || node.path.some((v, k) => v !== sizes[k]))
    return { status: "amount" };
  let slot: Slot;
  if (stage === 0 && move === s.open) slot = "open";
  else if (stage === 1 && move === "call") slot = "call";
  else if (stage === 1 && move === s.three) slot = "three";
  else if (stage === 2 && move === "call") slot = "defend";
  else if (stage === 2 && move === s.four) slot = "four";
  else if (stage === 3 && move === "call") slot = "last";
  else return { status: "other" };
  let r;
  try {
    r = validateRanges(line.ranges);
  } catch {
    return { status: "invalid" };
  }
  const own = stage === 2 ? r.open : stage === 3 ? r.three : undefined;
  const other =
    stage === 1
      ? r.open
      : stage === 2
        ? r.three
        : stage === 3
          ? r.four
          : undefined;
  const action = r[slot];
  if (
    !Object.keys(action).length ||
    (other && !Object.keys(other).length) ||
    (own && !Object.keys(own).length)
  )
    return { status: "empty" };
  return compareWeights(own, other, action, slot);
}
function compareWeights(
  own: RangeWeights | undefined,
  other: RangeWeights | undefined,
  action: RangeWeights,
  slot: Slot,
): DraftComparison {
  const unblocked = other
    ? Object.entries(other)
        .filter(([, v]) => v > 0)
        .map(([c, v]) => ({
          a: c.slice(0, 2),
          b: c.slice(2),
          v: v / 10000,
        }))
    : [];
  let totalMass = 0,
    selectedMass = 0;
  const byHand: (number | null)[] = [],
    mass: number[] = [];
  for (const hand of handClasses) {
    let w = 0,
      picked = 0;
    for (const c of hand.combos) {
      const parent = own ? (own[c] ?? 0) / 10000 : 1;
      if (!parent) continue;
      let available = 1225;
      if (other) {
        // Direct nonnegative sums preserve a very small compatible residual.
        available = 0;
        const a = c.slice(0, 2),
          b = c.slice(2);
        for (const v of unblocked)
          if (v.a !== a && v.a !== b && v.b !== a && v.b !== b)
            available += v.v;
      }
      w += parent * available;
      picked += ((action[c] ?? 0) / 10000) * available;
    }
    totalMass += w;
    selectedMass += picked;
    mass.push(w);
    byHand.push(w ? picked / w : null);
  }
  if (!(totalMass > 0)) return { status: "incompatible" };
  const selected = weightedCombos(action);
  return {
    status: "ok",
    slot,
    byHand,
    share: mass.map((x) => x / totalMass),
    frequency: selectedMass / totalMass,
    own: selected / (own ? weightedCombos(own) : allCombos.length),
    coverage: selected / allCombos.length,
    reach: totalMass / (allCombos.length * 1225),
  };
}

// Accumulating 1,225 compatible pairs and reversing a stored own reach can
// introduce machine roundoff. This tolerance only affects display.
export const sameHuRate = (delta: number) => Math.abs(delta) <= 1e-12;

// Hold the reference distribution over hand CLASSES fixed. A suit-specific
// edit can still change the conditional action inside a class, so these are
// comparisons of frequencies, never EV losses or full-policy scores.
export function compareMatchedHands(
  draft: Extract<DraftComparison, { status: "ok" }>,
  node: HuDecision,
  move: HuMove,
) {
  const target = node.actions.find((a) => a.move === move);
  if (!target) return;
  let support = 0,
    model = 0,
    user = 0,
    absolute = 0;
  const rows: { index: number; delta: number; weight: number }[] = [];
  for (const [i, actual] of draft.byHand.entries()) {
    if (actual === null || !(node.share[i] > 0)) continue;
    const weight = node.share[i],
      rate = target.probability[i],
      delta = actual - rate;
    support += weight;
    model += weight * rate;
    user += weight * actual;
    absolute += weight * Math.abs(delta);
    if (!sameHuRate(delta)) rows.push({ index: i, delta, weight });
  }
  if (!(support > 0)) return;
  rows.sort(
    (a, b) =>
      b.weight * Math.abs(b.delta) - a.weight * Math.abs(a.delta) ||
      a.index - b.index,
  );
  const all = node.share.every((v, i) => !v || draft.byHand[i] !== null);
  return {
    support: all ? 1 : support / node.share.reduce((s, x) => s + x, 0),
    model: model / support,
    user: user / support,
    meanAbsolute: absolute / support,
    rows,
  };
}

export function bestMoveChanged(node: HuDecision, hand: number) {
  // Ties at the stored precision have no strict preference to reverse.
  const top = Math.max(...node.actions.map((a) => a.netBb[hand]));
  const rechecked = Math.max(...node.actions.map((a) => a.revaluedBb[hand]));
  return !node.actions.some(
    (a) => a.netBb[hand] === top && a.revaluedBb[hand] === rechecked,
  );
}
