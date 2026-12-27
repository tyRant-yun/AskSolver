import type { HistorySeed } from "./history-record.ts";
import {
  cpuPotPctMax,
  cpuRaiseCapLimit,
} from "../../../contracts/solver/cpu-menu.ts";
import { minimumBetCbb } from "../../../contracts/solver/game-spec.ts";

// The CPU menu uses basis points of the pot after a call, or a multiple of
// the current street high. Only accept tokens that reconstruct the chips.
function token(pot: number, high: number, to: number, cap: number) {
  if (high && to === cap) return "jam";
  const denominator = pot + 2 * high;
  function exact(base: number, offset: number, multiple: boolean) {
    const ratio = ((to - offset) * 10000) / base;
    for (const units of new Set([
      Math.round(ratio),
      Math.ceil(ratio),
      Math.floor(ratio),
    ])) {
      if (units < (multiple ? 10001 : 1) || units > cpuPotPctMax * 100)
        continue;
      if (
        Math.min(cap, offset + Math.floor((base * units + 5000) / 10000)) === to
      )
        return multiple ? units / 10000 + "x" : units / 100 + "%";
    }
    return undefined;
  }
  return (
    exact(denominator, high, false) ?? (high ? exact(high, 0, true) : undefined)
  );
}

export function practiceMenus(
  seed: Pick<HistorySeed, "board" | "potCbb" | "line" | "stacksCbb">,
  { suggestOpening = false } = {},
) {
  const blank = () => [
    { bet: "", raise: "" },
    { bet: "", raise: "" },
  ];
  const streetMenus = { flop: blank(), turn: blank(), river: blank() };
  const menu =
    seed.board.length === 3
      ? streetMenus.flop
      : seed.board.length === 4
        ? streetMenus.turn
        : streetMenus.river;
  const cap = Math.min(...seed.stacksCbb),
    pot = seed.potCbb;
  let high = 0,
    raises = 0,
    last: number = minimumBetCbb;
  const sizes = [new Set<string>(), new Set<string>()];
  for (const row of seed.line) {
    if (row.kind !== "raise") continue;
    const to = Math.min(row.toCbb, cap);
    if (to <= high || (to < cap && to - high < last)) return;
    const amount = token(pot, high, to, cap);
    if (!amount) return;
    if (high) {
      if (++raises > cpuRaiseCapLimit) return;
      sizes[row.actor].add(amount);
    } else menu[row.actor].bet = amount;
    last = to - high;
    high = to;
  }
  if (!high && suggestOpening) {
    const suggested = Math.min(
      cap,
      Math.max(minimumBetCbb, Math.round(pot / 2)),
    );
    const amount = token(pot, 0, suggested, cap);
    if (!amount) return;
    for (const s of menu) s.bet = amount;
  }
  if (raises)
    menu.forEach(
      (s, i) => (s.raise = "@" + raises + ":" + [...sizes[i]].join(",")),
    );
  return streetMenus;
}
