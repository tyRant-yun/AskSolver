/** New product NLHE studies use integer centibb. Existing archived game specs are not migrated. */
export const minimumBetCbb = 100;

/** Lowering policies of the currently shipped workers. These are different tree models. */
export const gameRules = {
  compact: {
    id: "nlhe-explicit-menu/1",
    verifiedWorkerSource: "f5053cdce4e40c2ac71280c6960caed6fa183f88",
    minBetCbb: minimumBetCbb,
    allIn: "explicit-menu-only",
  },
  resident: {
    id: "nlhe-resident-spr-jam/1",
    // Core #56 changes storage and readback. The resident game builder and CPU rules match #55.
    verifiedWorkerSource: "f5053cdce4e40c2ac71280c6960caed6fa183f88",
    minBetCbb: minimumBetCbb,
    allIn: "implicit-after-call-spr-1.5",
    explicitJam: "seat-street-menu-regardless-of-ordinary-cap",
  },
} as const;
