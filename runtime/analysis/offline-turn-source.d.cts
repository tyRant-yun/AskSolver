import type { OfflineTurnApi } from "../../contracts/solver/offline-turn-source";
export function runEquityWorker(input: {
  board: number[];
  hero: number[][];
  opponent: number[][];
}, signal?: AbortSignal): Promise<{ values: (number|null)[] }>;
export function createOfflineTurnApi(
  directory: string,
  packagedDirectory?: string,
): OfflineTurnApi | undefined;
export function createDroppedOfflineTurnApi(
  root?: string,
): OfflineTurnApi | undefined;
