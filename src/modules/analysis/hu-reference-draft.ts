import { handClasses } from "../study/domain.ts";
import { nodeAt, verifiedHuSnapshot } from "./hu-reference.ts";
import type { HuGame, HuMove, HuSnapshot } from "./hu-reference-types.ts";
import { lineAmounts } from "./hu-reference-compare.ts";
import { lineKeys, type StudioData } from "./studio-session.ts";
import { validateRanges, type Ranges, type Slot } from "./studio-line.ts";

export function emptyHuDraft(line: StudioData) {
  return (
    !line.pair &&
    !line.reference &&
    !line.automatic &&
    !line.profiles &&
    !Object.keys(line.anchors).length &&
    lineKeys.every((k) => !Object.keys(line.ranges[k]).length)
  );
}

// Only fill missing amounts. Even a partial manually entered line fixes the
// corresponding field, including the starting stack and all raise-to amounts.
export function huSeedSizes(line: StudioData, file: HuSnapshot, game: HuGame) {
  if (
    !verifiedHuSnapshot(file) ||
    file.model !== "single" ||
    !file.games.includes(game) ||
    !game.sizes ||
    !emptyHuDraft(line)
  )
    return;
  const expected = { stack: file.depth, ...game.sizes };
  const actual = lineAmounts(line);
  const sizes = { ...line.sizes };
  for (const key of ["stack", "open", "three", "four"] as const) {
    if (!sizes[key]) sizes[key] = String(expected[key]);
    else if (
      !/^\d+(?:\.\d{1,2})?$/.test(sizes[key]) ||
      actual[key] !== expected[key]
    )
      return;
  }
  return sizes;
}

// Studio stores per-combo cumulative reach for the SAME player only. The
// opponent and card removal are applied once, when the two ranges are used.
// No BTN response to a jam fits this six-slot line. The unassigned part of
// BB's last decision includes both folding and shoving.
export function seedHuDraft(
  line: StudioData,
  file: HuSnapshot,
  game: HuGame,
): StudioData {
  const sizes = huSeedSizes(line, file, game);
  if (!sizes || !game.sizes) throw Error("hu-seed-unavailable");
  const { open, three, four } = game.sizes;
  const r: Ranges = {
    open: {},
    call: {},
    three: {},
    defend: {},
    four: {},
    last: {},
  };
  function fill(slot: Slot, path: HuMove[], move: HuMove, parent?: Slot) {
    const p = nodeAt(game, path)?.actions.find(
      (a) => a.move === move,
    )?.probability;
    if (!p) throw Error("hu-seed-action");
    for (const [h, hand] of handClasses.entries()) {
      if (!p[h]) continue;
      for (const c of hand.combos) {
        const previous = parent ? (r[parent][c] ?? 0) : 10000;
        const v = previous * p[h];
        if (v > 0) r[slot][c] = v;
      }
    }
  }
  fill("open", [], open);
  fill("call", [open], "call");
  fill("three", [open], three);
  fill("defend", [open, three], "call", "open");
  fill("four", [open, three], four, "open");
  fill("last", [open, three, four], "call", "three");
  const reference =
    "HU RM+ v1 · " +
    [file.depth, open, three, four].join("/") +
    " · no limp · checkdown · study only";
  return { ...line, reference, sizes, slot: "open", ranges: validateRanges(r) };
}
