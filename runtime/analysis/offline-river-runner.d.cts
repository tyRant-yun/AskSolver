import type { OfflineRiverRequest, OfflineRiverResult } from "../../contracts/solver/offline-turn-source";
export function createOfflineRiverRunner(profile:string, schema?: OfflineRiverRequest["schema"]): ((request:OfflineRiverRequest, signal?:AbortSignal) => Promise<OfflineRiverResult>) | undefined;
