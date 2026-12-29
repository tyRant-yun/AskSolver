// Research snapshots never implement StrategyPack or PolicySource.
export type HuMove = number | "fold" | "check" | "call" | "limp" | "jam";
export type HuDepth = 20 | 50 | 100;
export type HuSource = "published" | "single";
export type HuSizes = { open: number; three: number; four: number };
export type HuAction = {
  move: HuMove;
  probability: number[];
  netBb: number[];
  // Same policies as netBb, different independent physical showdown matrix.
  revaluedBb: number[];
  // Only for the single-size model with a second independently solved policy.
  second?: number[];
};
export type HuDecision = {
  path: HuMove[];
  reach: number;
  own: number[];
  share: number[];
  actions: HuAction[];
  localGainBb: number;
};
export type HuGame = {
  sizes: HuSizes | null;
  nashConvBb: number;
  revaluedNashConvBb: number;
  nodes: HuDecision[];
};
export type HuSnapshot = {
  schema: "asksolver.hu-comparison/1";
  model: HuSource;
  depth: HuDepth;
  hands: string[];
  reference: string;
  games: HuGame[];
};
