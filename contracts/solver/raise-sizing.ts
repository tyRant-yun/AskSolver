import { z } from "zod";
import { encodeCpuMenu } from "./cpu-menu.ts";
import { cappedGame, legacyGame, residentCaps } from "./resident-menus.ts";

// Preserve only the public recipe from the authenticated Study spec. In
// particular, never send spec.ranges or a frame to the renderer.
const seat = z.object({ bet: z.string().max(160), raise: z.string().max(160) });
const street = z.union([z.string().max(4096), z.tuple([seat, seat])]);
export const studyRaiseFields = {
  format: z.string().optional(),
  streetMenus: z
    .object({ flop: street, turn: street, river: street })
    .partial()
    .optional(),
  raiseCaps: residentCaps.optional(),
};
const recipe = z.object(studyRaiseFields);
type Recipe = z.infer<typeof recipe>;

/** Both numeric rules use units of 1/10000. "x" is a raise-to, "%" is
 * the increment over the call as a fraction of the matched pot. */
type RaiseSize = { unit: "x" | "%"; units: number };
export type RaiseMenu = {
  sizes: RaiseSize[];
  explicitJam: boolean;
  resident: boolean;
};

type Step = { action: string; card: string | null };
export function archiveRaiseMenu(
  spec: Recipe | undefined,
  boardLength: number,
  actor: 0 | 1 | null,
  steps: readonly Step[],
): RaiseMenu | undefined {
  if (!spec || actor === null) return;
  const key = (["flop", "turn", "river"] as const)[boardLength - 3];
  const menu = spec.streetMenus?.[key];
  if (!menu) return;
  let depth = 1;
  for (let i = steps.length - 1; i >= 0; --i) {
    const step = steps[i];
    if (step.card !== null || step.action === "Deal") break;
    if (step.action === "Raise") ++depth;
  }

  let cap: number;
  let encoded: string;
  const resident = spec.format === legacyGame || spec.format === cappedGame;
  if (resident) {
    if (typeof menu === "string") return;
    cap = spec.format === legacyGame ? 1 : (spec.raiseCaps?.[key] ?? -1);
    if (cap < 0) return;
    try {
      encoded = encodeCpuMenu(menu[actor].raise, true);
    } catch {
      return;
    }
  } else {
    if (
      typeof menu !== "string" ||
      (spec.format !== "riverline-study-streets/1" &&
        spec.format !== "riverline-study-current/1")
    )
      return;
    // Public CPU recipe: cap / OOP bet / IP bet / OOP raise / IP raise.
    // Never infer a missing seat or the unit from the sorted action index.
    const fields = menu.split("/");
    if (fields.length !== 5 || !/^[0-4]$/.test(fields[0])) return;
    cap = Number(fields[0]);
    if (depth > cap) return;
    encoded = fields[3 + actor];
  }
  if (encoded === "-") return;
  const tokens = encoded.split(",");
  if (tokens.length > 8 || new Set(tokens).size !== tokens.length) return;
  const sizes: RaiseSize[] = [];
  let explicitJam = false;
  for (const token of tokens) {
    const parsed = /^(?:@([1-4]):)?(jam|[0-9]{1,6}x?)$/.exec(token);
    if (!parsed) return;
    const at = Number(parsed[1] ?? 0);
    if (at > cap) return;
    if (at && at !== depth) continue;
    const size = parsed[2];
    if (size === "jam") {
      explicitJam = true;
      continue;
    }
    const multiple = size.endsWith("x");
    const units = Number(multiple ? size.slice(0, -1) : size);
    if (units <= (multiple ? 10000 : 0) || units > 100000) return;
    if (depth <= cap) sizes.push({ unit: multiple ? "x" : "%", units });
  }
  return sizes.length ? { sizes, explicitJam, resident } : undefined;
}

/** Mirror public_tree.Streets.targets and cuda.worker.game.Game.targets
 * only to identify a displayed action. The solver's action remains final. */
export function matchRaiseSize(
  menu: RaiseMenu,
  high: number,
  matchedPot: number,
  amount: number,
  allIn: boolean,
) {
  if (
    ![high, matchedPot, amount].every(Number.isSafeInteger) ||
    high <= 0 ||
    matchedPot <= 0 ||
    amount <= high
  )
    return;
  // A resident low-SPR jam is legal independently of the ordinary menu.
  if (
    allIn &&
    (menu.explicitJam ||
      (menu.resident && 2 * (amount - high) <= 3 * matchedPot))
  )
    return;
  let match: { size: RaiseSize; capped: boolean; rounded: boolean } | undefined;
  for (const size of menu.sizes) {
    const multiple = size.unit === "x";
    const product = (multiple ? high : matchedPot) * size.units;
    if (!Number.isSafeInteger(product + 5000)) return;
    const target = (multiple ? 0 : high) + Math.floor((product + 5000) / 10000);
    if (allIn ? target < amount : target !== amount) continue;
    // Duplicate physical amounts are one action even for different units.
    if (match) return;
    match = { size, capped: target > amount, rounded: product % 10000 !== 0 };
  }
  return match;
}
