// The package is deliberately independent of the generator and practice providers.
// All public monetary quantities are integer hundredths of a big blind.
export const sixSeats = ["UTG", "HJ", "CO", "BTN", "SB", "BB"] as const;
export type SixSeat = (typeof sixSeats)[number];
export type SixAction =
  | "fold"
  | "call"
  | "raise-to-250"
  | "raise-to-1000"
  | "raise-to-2400"
  | "raise-to-10000";
export const sixGame = {
  format: "asksolver-sixmax-study/1",
  source: "AskSolver · scripts/solve-sixmax-study.ts",
  license: "AGPL-3.0-or-later",
  quality: "experimental-not-certified",
  game: "NLHE",
  seats: sixSeats,
  stackCbb: 10000,
  smallBlindCbb: 50,
  bigBlindCbb: 100,
  anteCbb: 0,
  rake: "none",
  open: "fold-or-raise-to-250",
  threeBet: "to-1000-only-before-any-call",
  coldResponse: "fold-or-call",
  fourBet: "to-2400-only-heads-up",
  fiveBet: "all-in-to-10000",
  postflop: "forced-checkdown-to-five-board-cards",
  chance: "52-without-replacement-including-folded-hands",
  abstraction: "169-suit-symmetric-holdings",
  method: "linear-cfr-chance-sampling-simultaneous-batches/2",
  continuation: "fixed-six-seat-prefix-stratified-regret-matching-plus/2",
  reach: "six-hand-product-rejection-conditioned-on-prefix",
} as const;

const unopened = ["UTG:fold", "HJ:fold", "CO:fold"];
const facingOpen = [...unopened, "BTN:raise-to-250", "SB:fold"];
const facingThree = [...facingOpen, "BB:raise-to-1000"];
const facingFour = [...facingThree, "BTN:raise-to-2400"];
export const sixNodes = [
  {
    id: "btn-open",
    actor: "BTN",
    history: unopened,
    actions: ["fold", "raise-to-250"],
  },
  {
    id: "bb-vs-open",
    actor: "BB",
    history: facingOpen,
    actions: ["fold", "call", "raise-to-1000"],
  },
  {
    id: "btn-vs-three",
    actor: "BTN",
    history: facingThree,
    actions: ["fold", "call", "raise-to-2400"],
  },
  {
    id: "bb-vs-four",
    actor: "BB",
    history: facingFour,
    actions: ["fold", "call", "raise-to-10000"],
  },
  {
    id: "btn-vs-jam",
    actor: "BTN",
    history: [...facingFour, "BB:raise-to-10000"],
    actions: ["fold", "call"],
  },
] as const satisfies readonly {
  id: string;
  actor: SixSeat;
  history: string[];
  actions: SixAction[];
}[];
export type SixNodeId = (typeof sixNodes)[number]["id"];
export const referenceRun = {
  seed: 20261229,
  batchSize: 1024,
  batches: 32768,
  validationSeed: 610251,
  validationDeals: 2097152,
  boardsPerDeal: 8,
  refinementDeals: 134217728,
  refinementSteps: 4096,
  refinementSeed: 11022887,
} as const;

export type SamplingRun = { [K in keyof typeof referenceRun]: number };
export type SixNodeData = {
  id: SixNodeId;
  actor: SixSeat;
  history: string[];
  actions: SixAction[];
  // Number of collision-free full six-hand tickets, grouped by actor class.
  accepted: number[];
  ownReach: number[];
  policy: (number[] | null)[];
};
export type SixPacket = {
  model: typeof sixGame;
  run: SamplingRun;
  hands: string[];
  folds: Record<"UTG" | "HJ" | "CO" | "SB", number[]>;
  nodes: SixNodeData[];
};
