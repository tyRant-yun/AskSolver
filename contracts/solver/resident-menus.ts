import { z } from "zod";
import type { generalPostflopInputSchema } from "./general-postflop.ts";

type Menus = z.infer<typeof generalPostflopInputSchema>["streetMenus"];
const cap = z.number().int().min(0).max(4);
export const residentCaps = z
  .object({ flop: cap, turn: cap, river: cap })
  .strict();
export const legacyGame = "riverline-resident-flop/1";
export const cappedGame = "riverline-resident-flop/2";

// A CPU/editor "@N:jam" must never silently become a GPU jam at all depths.
// This explicit Product token means every eligible node of THIS seat/menu/street.
export const residentJamAny = "jam-any";

const parts = (menu: string) => menu.split(/[,，]/).map((part) => part.trim());
export const hasResidentJamAny = (menu: string) =>
  parts(menu.replace(/^@[0-4]:/, "")).includes(residentJamAny);

function lowerMenu(text: string, raising: boolean, repeatOne: boolean) {
  if (!text) return "";
  const bad = () => {
    throw Error(raising ? "CUDA_UNSUPPORTED_RAISE" : "CUDA_UNSUPPORTED_BET");
  };
  const seen = new Set<string>();
  const tokens = parts(text).map((part, i) => {
    if (part.startsWith("@") && /jam|all-in/i.test(part)) bad();
    const raw = repeatOne && i ? part.replace(/^@1:/, "") : part;
    // Match the CPU editor's two typographic suffixes. Preserve every
    // previously valid spelling (including uppercase X) in the input hash.
    const token = raising ? raw.replace(/×$/, "x").replace(/％$/, "%") : raw;
    const jam =
      token === residentJamAny || (!raising && /^(jam|all-in)$/i.test(token));
    const multiple = raising && /^\d+(?:\.\d{1,4})?x$/i.test(token);
    if (!jam && !multiple && !/^\d+(?:\.\d{1,2})?%$/.test(token)) bad();
    const scaled = jam
      ? 0
      : Math.round(Number(token.slice(0, -1)) * (multiple ? 10000 : 100));
    if (!jam && (scaled <= (multiple ? 10000 : 0) || scaled > 100000)) bad();
    const key = jam ? "jam" : (multiple ? "x" : "%") + scaled;
    if (seen.has(key) || seen.size >= 8) bad();
    seen.add(key);
    return token === residentJamAny ? "jam" : token;
  });
  // Previously accepted opening menus may participate byte-for-byte in archive identity.
  return !raising &&
    !text.includes("，") &&
    !parts(text).includes(residentJamAny)
    ? text
    : tokens.join(",");
}

function seatMenu({ bet, raise }: Menus["flop"][number]) {
  const match = /^@([0-4]):/.exec(raise);
  const raw = raise.slice(match?.[0].length ?? 0).trim();
  const limit = match ? Number(match[1]) : raw ? 1 : undefined;
  if (limit === 0 && raw && raw !== residentJamAny)
    throw Error("CUDA_UNSUPPORTED_RAISE");
  return {
    limit,
    seat: {
      bet: lowerMenu(bet, false, false),
      raise: lowerMenu(raw, true, !!match && limit === 1),
    },
  };
}

function street(pair: Menus["flop"]) {
  const [a, b] = pair.map(seatMenu);
  if (a.limit !== undefined && b.limit !== undefined && a.limit !== b.limit)
    throw Error("CUDA_UNSUPPORTED_RAISE");
  return { limit: a.limit ?? b.limit ?? 0, seats: [a.seat, b.seat] };
}

export function freezeMenus(menus: Menus) {
  const flop = street(menus.flop),
    turn = street(menus.turn),
    river = street(menus.river);
  const caps = { flop: flop.limit, turn: turn.limit, river: river.limit };
  const multi =
    Object.values(caps).some((n) => n > 1) ||
    [flop, turn, river].some(
      (st) => st.limit === 0 && st.seats.some((s) => s.raise),
    );
  return {
    format: multi ? cappedGame : legacyGame,
    streetMenus: { flop: flop.seats, turn: turn.seats, river: river.seats },
    ...(multi ? { raiseCaps: caps } : {}),
  };
}

export function restoreMenus(input: {
  streetMenus: Record<string, { bet: string; raise: string }[]>;
  raiseCaps?: z.infer<typeof residentCaps>;
}) {
  function restore(st: keyof Menus) {
    const seats = input.streetMenus[st];
    const n = input.raiseCaps?.[st] ?? (seats.some((s) => s.raise) ? 1 : 0);
    return seats.map(({ bet, raise }) => ({
      bet,
      raise:
        n || raise
          ? `@${n}:${raise
              .split(",")
              .map((t) => (t === "jam" ? residentJamAny : t))
              .join(",")}`
          : "",
    }));
  }
  return {
    flop: restore("flop"),
    turn: restore("turn"),
    river: restore("river"),
  };
}
