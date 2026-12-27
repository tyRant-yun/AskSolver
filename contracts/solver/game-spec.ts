/** New product NLHE studies use integer centibb. Existing archived game specs are not migrated. */
export const minimumBetCbb = 100;

/** Lowering policies of the currently shipped workers. These are different tree models. */
export const gameRules = {
  compact: {
    id: "nlhe-explicit-menu/1",
    verifiedWorkerSource: "b193b65394d53584c357876bcde41afc24d7cbe3",
    minBetCbb: minimumBetCbb,
    allIn: "explicit-menu-only",
  },
  resident: {
    id: "nlhe-resident-spr-jam/1",
    // The resident builder retains its SPR jam policy and explicit street menu.
    verifiedWorkerSource: "b193b65394d53584c357876bcde41afc24d7cbe3",
    minBetCbb: minimumBetCbb,
    allIn: "implicit-after-call-spr-1.5",
    explicitJam: "seat-street-menu-regardless-of-ordinary-cap",
  },
} as const;
