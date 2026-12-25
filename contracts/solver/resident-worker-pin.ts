import pin from "./resident-worker.json" with { type: "json" };

// FP32 worker with non-overlapping reach lanes for asymmetric ranges (01f6e6d).
export const residentWorkerSource = "5ea7da55b22f8fcb798d9fd50eca5e739417bb5f";
export const { mainlineWorkerSource, residentEvaluationSourceSha256 } = pin;
export const legacyModules = [
  "audit", "build", "driver", "game", "monitor", "reader", "training", "worker",
];
export const mainlineModules = [
  ...legacyModules, "discount", "e6m9", "export_fast", "resident_layout", "river_fast",
];
// Native storage annex is deliberately excluded from historical worker buildHash.
export const nativeStorageModules = ["packed_native"];
export const storageTargetProtocol = (pin as { storageTargetProtocol?: string }).storageTargetProtocol;
export const dcfrMaxRounds = 4096;
export const checkpointStride = (limit: number) =>
  Math.max(25, Math.ceil(limit / 64));
export const riverBinary16Storage = "river-binary16/1";
export const riverBinary16MaxRounds = 256;
