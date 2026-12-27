import type { StudyDraft } from "./study-templates";
import {
  hasResidentJamAny,
  residentJamAny,
} from "../../../contracts/solver/resident-menus";

const streets = ["flop", "turn", "river"] as const;
type Street = (typeof streets)[number];
type Menu = StudyDraft["streetMenus"]["flop"][number];

export const splitRaise = (value: string) => {
  const prefix = /^@([0-4]):/.exec(value);
  return prefix
    ? { cap: prefix[1], value: value.slice(prefix[0].length) }
    : { cap: value.startsWith("@") ? "custom" : "auto", value };
};

/** Show the two submitted raise menus separately from the opening bets.
 * A disabled field can still contain a cached size for later editing. */
export function raiseSummary(seats: readonly Menu[]) {
  const menus = seats.map(({ raise }) => splitRaise(raise.trim()));
  const caps = menus.map(({ cap, value }) =>
    cap === "auto" ? (value ? "1" : undefined) : cap,
  );
  if (caps.includes("custom") || (caps[0] && caps[1] && caps[0] !== caps[1]))
    return { sizes: seats.map(({ raise }) => raise || "—").join(" / ") };
  const cap = caps[0] ?? caps[1] ?? "0";
  const sizes = menus.map(({ value }) => {
    if (cap === "0") return hasResidentJamAny(value) ? residentJamAny : "—";
    return (
      (cap === "1" ? value.replace(/([,，]\s*)@1:/g, "$1") : value).trim() ||
      "—"
    );
  });
  return { sizes: sizes.join(" / "), cap };
}

const balancedBets: Record<Street, string> = {
  flop: "33%,75%",
  turn: "50%,100%",
  river: "33%,100%",
};

// A teaching/research preset, not a board-specific recommendation.
// A 60% raise adds 60% of the matched pot; it is not a raise-to multiple.
export function balancedTwoRaiseMenu(street: Street): Menu {
  return { bet: balancedBets[street], raise: "@2:60%" };
}

export function applyStreetMenuPreset(
  menus: StudyDraft["streetMenus"],
  activeIndex: number,
  preset: (street: Street) => Menu,
): StudyDraft["streetMenus"] {
  const next = { ...menus };
  for (const street of streets.slice(activeIndex)) {
    next[street] = [{ ...preset(street) }, { ...preset(street) }];
  }
  return next;
}
