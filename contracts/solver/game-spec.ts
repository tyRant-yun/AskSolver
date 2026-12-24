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
    // Re-verified on db2578c: the game builder and training/layout/reader
    // blobs are unchanged from 8f44632; only the worker save lifecycle changed.
    verifiedWorkerSource: "3730a1bedf7283a10ca62059e60e44c7754cbbca",
    minBetCbb: minimumBetCbb,
    allIn: "implicit-after-call-spr-1.5",
    explicitJam: "seat-street-menu-regardless-of-ordinary-cap",
  },
} as const;
