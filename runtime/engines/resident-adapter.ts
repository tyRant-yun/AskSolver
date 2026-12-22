import { z } from "zod";
import { observeTraining } from "./resident-progress.ts";

// Worker-specific wire identities. Existing archives keep the original identity.
export const historicalDcfr = "alternating-dcfr-1.5-0-2-f32/1";
export const dcfr = "alternating-dcfr-1.5-0-2-f32-packed-e6m9-weyl/1";
export const algorithmName = (id: string) =>
  id === dcfr || id === historicalDcfr ? "DCFR" : "CFR+";

// Solver selects kernels and exact orbits. Never repeat its selection rules here.
export function layoutArgs(algorithm: string) {
  return algorithm === dcfr ? ["--dcfr", "--auto-layout-v2"] : [];
}

const count = z.number().int().positive();
const layout = z
  .object({
    version: z.literal("resident-dcfr-layout/1"),
    turnRiverStorage: z.literal("e6m9-weyl/1"),
    archiveAverageEncoding: z.literal("little-endian-fp32"),
    physicalPolicyBytes: count,
    residentTableBytes: count,
  })
  .passthrough();

export const layoutFields = {
  trainingLayout: layout.optional(),
  policyExport: z.enum(["physical-pipeline/1", "gpu-direct-full/1"]).optional(),
  layoutSelection: z
    .object({
      reason: z.enum(["compact", "river-unavailable", "no-net-saving"]),
      netBytesSaved: z.number().int().nonnegative(),
    })
    .passthrough()
    .optional(),
};
type Report = {
  trainingLayout?: z.infer<typeof layout>;
  policyExport?: string;
  fp32TableBytes?: number;
};

export function checkLayout(algorithm: string, report: Report, state?: number) {
  const plan = report.trainingLayout;
  if (algorithm === dcfr) {
    if (
      !plan ||
      !report.policyExport ||
      plan.physicalPolicyBytes * 2 !== report.fp32TableBytes ||
      (state !== undefined && plan.residentTableBytes !== state)
    )
      throw Error("CUDA_LAYOUT_MISMATCH");
  } else if (plan || report.policyExport) {
    throw Error("CUDA_LAYOUT_MISMATCH");
  }
}

// Embeddable Python ignores the script directory. Supply only the verified
// worker path. Isolated mode keeps user site and PYTHONPATH out of the process.
const launch = `
import os, sys
sys.argv.pop(0)
sys.path.insert(0, os.path.dirname(sys.argv[0]))
import worker
sys.exit(worker.main())
`;
export function workerCli(
  worker: string,
  progress = false,
  numeric = false,
  studyRoot?: string,
) {
  const setup = studyRoot
    ? "import sys; sys.path.insert(0,sys.argv.pop(1))\n"
    : "";
  return [
    "-I",
    ...(numeric ? [] : ["-S"]),
    "-B",
    "-c",
    setup + (progress ? observeTraining : launch),
    ...(studyRoot ? [studyRoot] : []),
    worker,
  ];
}
