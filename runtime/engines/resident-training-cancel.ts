import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ResidentProgress } from "./resident-progress.ts";

export type TrainingCancelReply = { status: "requested" | "protected" | "inactive" };

// Scope the marker to a server-created job directory, never a client path.
// A marker is a request, not proof that the worker actually stopped.
export class ResidentTrainingControl {
  private current?: { id: string; marker: string; allowed: boolean; requested: boolean };
  begin(id: string, directory: string) {
    this.current = { id, marker: join(directory, "cancel"), allowed: false, requested: false };
  }
  progress(id: string, p: ResidentProgress): ResidentProgress {
    const job = this.current;
    if (!job || job.id !== id) return p;
    job.allowed = p.stage === "prepare" || p.stage === "train";
    return { ...p, jobId: id, canCancelTraining: job.allowed };
  }
  cancel(id: string): TrainingCancelReply {
    const job = this.current;
    if (!job || job.id !== id) return {status: "inactive"};
    if (!job.allowed) return {status: "protected"};
    if (!job.requested) {
      try { writeFileSync(job.marker, "", { flag: "wx" }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw Error("CUDA_CANCEL_MARKER_FAILED");
      }
      job.requested = true;
    }
    return {status: "requested"};
  }
  finish(id: string) {
    if (this.current?.id === id) this.current = undefined;
  }
}
