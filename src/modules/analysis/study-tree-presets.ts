import type { StudyDraft } from "./study-templates";

const streets = ["flop", "turn", "river"] as const;
type Street = (typeof streets)[number];
type Menu = StudyDraft["streetMenus"]["flop"][number];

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
