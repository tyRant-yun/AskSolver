import type { StorageTargetIntent } from "./storage-target.ts";
import type { ResidentPrecision } from "./resident-precision.ts";

export type GpuResource = {
  kind: "vram" | "commit" | "encoding" | "disk" | "library";
  requiredBytes: number;
  availableBytes: number;
};

export type GpuPlan = {
  supported: boolean;
  precision?: ResidentPrecision;
  nodes: number;
  archiveBytes: number;
  resources: GpuResource[];
  handSharing: boolean;
  layoutSavedMiB: number;
  // Keep a rejected worker admission blocked even when sampled resources recover.
  workerCommitRejected?: true;
  targetIntent?: StorageTargetIntent;
};

export function gpuResourcesFit(resources: readonly GpuResource[]) {
  return resources.every(({ requiredBytes, availableBytes }) => requiredBytes <= availableBytes);
}
