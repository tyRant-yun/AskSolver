export type OfflineTurnCatalogEntry = {
  profile?: "solutions";
  key: string;
  label: string;
  board: string[];
};
export type OfflineTurnCatalog = {
  scope: "turn-only";
  title: string;
  entries: OfflineTurnCatalogEntry[];
  skipped?: number;
};

export type OfflineTurnMenu = {
  index: number;
  action: string;
  kind: string;
  card: string | null;
  sizeCbb: number;
  frequency?: number | null;
};

export type OfflineTurnRow = {
  combo: string;
  hand: string;
  conditionalProbability: number | null;
  ownReachWeight: number;
  compatibleMass: number;
  allocation: number[] | null;
  conditionalLineReach?: number | null;
  equity: null;
  evBb: null;
  actionEvBb: null;
  availability: "available" | "unreachable" | "not-actor";
};

export type OfflinePriorAction = {
  actor: 0 | 1;
  action: string;
  conditionalProbability: number | null;
  forced: boolean;
  comboContributions: { combo: string; reach: number; frequency: number }[];
};
export type OfflineActionHistory = {
  actionProduct: number | null;
  fullProduct: number | null;
  priorAction?: OfflinePriorAction;
};
export type OfflineTurnView = {
  sourceKind: "offline-turn-policy/1";
  fixedOopFirstCheck: boolean;
  conditionalStudy?: { rounds: number; halfNashConvCbb: number; rootPotBb: number; flopPrefix?: "check-check" };
  conditionalReachSummary?: { ownRetention: number | null; jointGivenBoard: number | null };
  canResolveRiver?: boolean;
  riverBatch?: { card:string; index:number }[];
  riverProtocol?: "river-local-request/1" | "river-local-request/2";
  inputWeightOrigin?: "fo10-preflop-input/1";
  provenance?: {
    actionProfile: "fo10-dynamic-low-spr-v1" | "explicit-postflop-menu/1";
    rounds: number;
    fullTreeRawQualityCbb: number;
    frameSha256: string;
  };
  identity: string;
  key: string;
  kind: "decision" | "chance" | "river" | "fold" | "terminal";
  publicBoard: string[];
  potBb: number;
  stacksBb: [number, number];
  steps: {
    action: string;
    sizeCbb: number;
    card: string | null;
    conditionalProbability: number | null;
    forced: boolean;
    allIn?: boolean;
  }[];
  actionHistory: OfflineActionHistory;
  lineReachInputs?: { combo: string; denominator: number; numerator: number }[];
  path: number[];
  defaultPath: number[];
  turnPath: number[] | null;
  menu?: OfflineTurnMenu[];
  rows?: OfflineTurnRow[];
  actor?: 0 | 1;
  player?: 0 | 1;
  investedBb?: number[];
  reachCombos?: number | number[];
  /** Original per-seat mass, after the fifth-card blockers and all archived actions. */
  riverEntryMass?: readonly [number, number];
  code?: "RIVER_RESOLVE_REQUIRED";
  nonterminalEv: "NOT_MATERIALIZED";
  terminalEvBb?: [number, number];
  usedNoSolver: true;
  readStats: {
    policyBlockSize: number;
    verifiedPolicyBlocks: number;
    totalBlocks: number;
  };
};

export type OfflineShowdownEquity = {
  identity: string;
  key: string;
  path: number[];
  board: string[];
  player: 0 | 1;
  method: "exact-showdown-reached-range/1";
  results: { combo: string; equity: number | null }[];
  runouts: number;
  elapsedMs: number;
  cacheHit: boolean;
};

export type OfflineRiverAction = {
  action: "Check" | "Bet" | "Raise" | "Fold" | "Call";
  toCbb: number | null;
  child: number;
};
export type OfflineRiverNode = {
  id: number;
  actor: 0 | 1;
  actions: OfflineRiverAction[];
  actorCommittedCbb: number;
  rows: {
    hand: string;
    reach: number;
    compatibleMass: number;
    evCbb: number | null;
    actionEvCbb: (number | null)[];
    frequencies: number[];
  }[];
  actionFrequencies: number[] | null;
  evCbb: number | null;
};
export type OfflineRiverRequest = {
  schema: "river-local-request/1" | "river-local-request/2";
  actionProfile?: "fo10-dynamic-low-spr-v1";
  requestId: string;
  archiveManifestSha256: string;
  physicalBoardKey: string;
  path: { action: string; toCbb?: number; card?: string }[];
  riverFrameSha256: string;
  riverFrameText: string;
  legacyCheckOnly: boolean;
};
export type OfflineRiverResult = Omit<OfflineRiverRequest,"schema"|"riverFrameText"|"legacyCheckOnly"> & {
  schema: "river-local-result/1" | "river-local-result/2";
  ready: true;
  backend: "cuda-cfr-plus";
  rootNodeId: number;
  legacyCheckOnly: boolean;
  scope: "conditional-local-not-original-continuation";
  units: "centered-cbb-at-river-start";
  potCbb: number;
  stackCbb: number;
  rounds: 200;
  quality: { halfNashConvCbb: number; targetCbb: number; rootEvCbb: [number,number] };
  nodes: OfflineRiverNode[];
};

export type OfflineTurnApi = {
  riverBatchPlan: (key:string,path:string,identity:string)=>{card:string;index:number}[] | null;
  riverProtocol: (key:string,path:string,identity:string)=>"river-local-request/1"|"river-local-request/2"|null;
  riverRequest: (key:string, path:string, identity:string, requestId:string) => OfflineRiverRequest;
  equity: (
    key: string,
    path: string | null,
    player: 0 | 1 | null,
    signal?: AbortSignal,
  ) => Promise<OfflineShowdownEquity>;
  catalog: () => OfflineTurnCatalog;
  view: (
    key: string,
    path: string | null,
    player?: 0 | 1 | null,
  ) => OfflineTurnView;
};

/** Exact physical flop lookup: normalize notation and order, never rename suits. */
export function physicalFlopKey(input: string): string | null {
  const normalized = input
    .toUpperCase()
    .replaceAll("10", "T")
    .replaceAll("♣", "C")
    .replaceAll("♦", "D")
    .replaceAll("♥", "H")
    .replaceAll("♠", "S")
    .replace(/[\s,，/|]+/g, "");
  if (!/^(?:[23456789TJQKA][CDHS]){3}$/.test(normalized)) return null;
  const cards = (normalized.match(/../g) ?? []).map(
    (c) => c[0] + c[1].toLowerCase(),
  );
  if (new Set(cards).size !== 3) return null;
  return cards.sort().join("");
}
