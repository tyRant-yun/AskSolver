import type { StorageTargetIntent } from "./storage-target.ts";
import type { ResidentPrecision } from "./resident-precision.ts";

export type GpuResource = {
  kind: "vram" | "commit" | "encoding" | "disk" | "library";
  requiredBytes: number;
  availableBytes: number;
};

export type GpuVramMeasurement = {
  /** Matched worker sample only. No device identifier is exposed to the UI. */
  deviceName?: string;
  userCapBytes: number;
  cudaFreeBytes: number;
  nvmlFreeBytes: number;
  reserveBytes: number;
  estimatedGpuBufferBytes: number;
  runtimeMarginBytes: number;
  requiredBytes: number;
  effectiveAvailableBytes: number;
};

export type GpuPlan = {
  vram?: GpuVramMeasurement;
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
  nativeHostAdmission?: { phase:"preflight";plannedEncoderWorkers:number;plannedHostRequirementBytes:number;
    physicalAvailableBytes:number;commitAvailableBytes:number;effectiveAvailableBytes:number };
};

export function gpuResourcesFit(resources: readonly GpuResource[]) {
  return resources.every(({ requiredBytes, availableBytes }) => requiredBytes <= availableBytes);
}
