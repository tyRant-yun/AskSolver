import type { WorkflowServices } from "./orchestrator.ts";

// A standalone planning branch has neither analysis nor teaching. Do not
// invent either on a missing dependency. I6 binds both at compile time.
export function productWorkflows(): WorkflowServices | undefined {
  return undefined;
}
