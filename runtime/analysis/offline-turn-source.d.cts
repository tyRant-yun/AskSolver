import type { OfflineTurnApi } from "../../contracts/solver/offline-turn-source";
export function createOfflineTurnApi(
  directory: string,
  packagedDirectory?: string,
): OfflineTurnApi | undefined;
export function createDroppedOfflineTurnApi(
  root?: string,
): OfflineTurnApi | undefined;
