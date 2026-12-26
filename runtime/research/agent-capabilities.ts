import { z } from "zod";
import { operations, type ResearchReply } from "../../contracts/research.ts";

const capabilities = z.object({
  operations: z.string().array(),
  lock: z.object({policyWindow:z.string().optional(),paired:z.object({version:z.string()}).nullish()}).nullish(),
  solve: z
    .object({
      storage: z
        .object({ profile: z.string(), startStreets: z.string().array() })
        .optional(),
    })
    .nullish(),
});

export type PreviewOperation = "solve.preview" | "constraint.preview";
export function supportedPreview(
  cap: ResearchReply,
  name: PreviewOperation,
  input: unknown,
) {
  const c = cap.ok ? capabilities.safeParse(cap.data).data : undefined;
  if (!c || !c.operations.includes(name)) return false;
  if (name === "constraint.preview") {
    const q = operations[name].parse(input);
    return (
      c.operations.includes("experiment.submit") &&
      (q.paired ? c.lock?.paired?.version===q.paired.version : c.lock?.policyWindow === "policy-explicit-river-window/1") &&
      !q.referencePolicy
    );
  }
  const n = operations[name].parse(input).board.length;
  const profile = c.solve?.storage;
  return (
    c.operations.includes("solve.submit") &&
    profile?.profile === "policy-lossless-1" &&
    profile.startStreets.includes(n === 3 ? "flop" : n === 4 ? "turn" : "river")
  );
}
