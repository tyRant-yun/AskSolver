import { z } from "zod";
import type { generalPostflopInputSchema } from "./general-postflop.ts";

type Menus = z.infer<typeof generalPostflopInputSchema>["streetMenus"];
const cap = z.number().int().min(0).max(4);
export const residentCaps = z
  .object({ flop: cap, turn: cap, river: cap })
  .strict();
export const legacyGame = "riverline-resident-flop/1";
export const cappedGame = "riverline-resident-flop/2";

// The editor prefixes a whole seat menu. Old RLP edits repeated @1: on
// every size. Neither spelling authorizes a depth-specific jam.
function seatMenu({ bet, raise }: Menus["flop"][number]) {
  const match = /^@([0-4]):/.exec(raise);
  const raw = raise.slice(match?.[0].length ?? 0).trim();
  const limit = match ? Number(match[1]) : raw ? 1 : undefined;
  if (limit === 0 && raw) throw Error("CUDA_UNSUPPORTED_RAISE");
  if (!raw) return { limit, seat: { bet, raise: "" } };
  const sizes = raw.split(/[,，]/).map((part, i) => {
    const token =
      match && limit === 1 && i ? part.trim().replace(/^@1:/, "") : part.trim();
    if (!/^(?:\d+(?:\.\d{1,2})?%|\d+(?:\.\d{1,4})?x)$/.test(token))
      throw Error("CUDA_UNSUPPORTED_RAISE");
    return token;
  });
  return { limit, seat: { bet, raise: sizes.join(",") } };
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
  const multi = Object.values(caps).some((n) => n > 1);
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
      raise: n ? `@${n}:${raise}` : "",
    }));
  }
  return {
    flop: restore("flop"),
    turn: restore("turn"),
    river: restore("river"),
  };
}
