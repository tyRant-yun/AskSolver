import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { computeJob, computeJobsReply, type ComputeJob } from "../contracts/compute-jobs.ts";
import { write } from "./analysis/managed-studies.ts";

type Seed = Pick<ComputeJob,"id"|"engine"|"inputSha256"|"storage"|"name"|"board"|"pot"|"stack"|"source">;
type Patch = Partial<Pick<ComputeJob,"phase"|"rounds"|"limit"|"nodes"|"done"|"total"|"saveProgress"|"canCancel"|"cancelRequested">>;
type Ending = Pick<ComputeJob,"status"|"reason"|"output">;

export function desktopComputeJobs(directory: string, clock = Date.now) {
  const journal = join(directory,"desktop-compute-jobs.json");
  const rows = new Map<string, ComputeJob>();
  function snapshot() {
    return [...rows.values()].sort((a,b) => Number(b.status === "running")-Number(a.status === "running") || b.startedAt-a.startedAt).slice(0,12);
  }
  function persist() {
    try {mkdirSync(directory,{recursive:true}); write(journal,{jobs:snapshot()});}
    catch { console.warn("Could not write local compute job history"); }
  }
  try {
    if (existsSync(journal)) {
      const persisted = computeJobsReply.parse(JSON.parse(readFileSync(journal,"utf8")));
      let changed = false;
      for(const row of persisted.jobs) {
        // A UI reload never recreates this registry. A new runtime process
        // cannot prove that its old child process is still owned or resumable.
        const running = row.status === "running";
        changed ||= running;
        rows.set(row.id,running ? {...row,status:"interrupted",updatedAt:Math.max(clock(),row.updatedAt),canCancel:false,reason:"runtime-restarted"} : row);
      }
      if(changed) persist();
    }
  } catch { console.warn("Local compute job history could not be read"); }
  const put=(row:ComputeJob)=>{const parsed=computeJob.safeParse(row);if(parsed.success)rows.set(row.id,parsed.data);};
  return {
    list:snapshot,
    get:(id:string)=>rows.get(id),
    start(seed:Seed,phase:string,limit?:number) {
      const now=clock();
      put({...seed,status:"running",startedAt:now,updatedAt:now,phase,phaseStartedAt:now,limit,canCancel:false,cancelRequested:false});
      for(const row of [...rows.values()].sort((a,b)=>b.startedAt-a.startedAt).slice(12))
        if(row.status!=="running") rows.delete(row.id);
      persist();
    },
    progress(id:string,patch:Patch) {
      const row=rows.get(id);
      if(!row || row.status!=="running") return;
      const now=Math.max(clock(),row.updatedAt), phase=patch.phase ?? row.phase, changed=phase!==row.phase;
      put({...row,...patch,phase,phaseStartedAt:changed?now:row.phaseStartedAt,updatedAt:now});
      // No disk work per iteration. Persist phase boundaries only.
      if(changed || patch.cancelRequested===true && !row.cancelRequested) persist();
    },
    finish(id:string,outcome:Ending) {
      const row=rows.get(id);
      if(!row || row.status!=="running" || outcome.status==="running") return;
      const next={...row,...outcome,updatedAt:Math.max(clock(),row.updatedAt),canCancel:false};
      // A malformed projection cannot leave a dead job looking permanently live.
      const result=computeJob.safeParse(next);
      put(result.success?result.data:{...row,status:"failed",reason:"invalid-result-identity",updatedAt:next.updatedAt,canCancel:false});
      persist();
    },
  };
}
export type DesktopComputeJobs = ReturnType<typeof desktopComputeJobs>;
