/** New product NLHE studies use integer centibb. Existing archived game specs are not migrated. */
export const minimumBetCbb = 100;

/** Lowering policies of the currently shipped workers. These are different tree models. */
export const gameRules = {
  compact: {
    id: "nlhe-explicit-menu/1",
    verifiedWorkerSource: "14b0a077a1b9953f136cec64f55406d3587db846",
    minBetCbb: minimumBetCbb,
    allIn: "explicit-menu-only",
  },
  resident: {
    id: "nlhe-resident-spr-jam/1",
    verifiedWorkerSource: "8f44632dae53421863331472e1a8fb7697e058ce",
    minBetCbb: minimumBetCbb,
    allIn: "implicit-after-call-spr-1.5",
  },
} as const;
