/** New product NLHE studies use integer centibb. Existing archived game specs are not migrated. */
export const minimumBetCbb = 100;

/** Lowering policies of the currently shipped workers. These are different tree models. */
export const gameRules = {
  compact: {
    id: "nlhe-explicit-menu/1",
    verifiedWorkerSource: "d3d7830221c168f8500e548cf7599d80393da78f",
    minBetCbb: minimumBetCbb,
    allIn: "explicit-menu-only",
  },
  resident: {
    id: "nlhe-resident-spr-jam/1",
    // Re-verified on the storage candidate: game.py and src/cpu legal action sources are unchanged; small legal-action tests pass.
    verifiedWorkerSource: "d3d7830221c168f8500e548cf7599d80393da78f",
    minBetCbb: minimumBetCbb,
    allIn: "implicit-after-call-spr-1.5",
    explicitJam: "seat-street-menu-regardless-of-ordinary-cap",
  },
} as const;
