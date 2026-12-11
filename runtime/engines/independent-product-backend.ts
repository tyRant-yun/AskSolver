import type { RealSolution } from "../../src/modules/analysis/real-domain.ts";
import type { SolverInput } from "../analysis/model.ts";
import { independentTurnInputSchema } from "../../contracts/solver/independent-turn-review.ts";
import { planIndependentProductJob } from "./independent-input.ts";
import { independentEnginePath } from "./independent-distribution.mjs";
import { probeIndependentEngine } from "./independent-probe.mjs";
import { readIndependentCpuBudget } from "./independent-cpu-budget.ts";
import { readIndependentSchema8Archive, solveIndependentSchema8, type IndependentArchiveReceipt } from "./independent-schema8.mjs";
import { reopenIndependentTurnWorkbench } from "./independent-turn-workbench.mjs";

export const independentProductMedia="application/x-riverline-independent-attempt+json";
export const independentProductAlgorithm="riverline-independent-cpu-v1";
export const independentFlopRoundLimit=400;
export type IndependentProductConfig={installRoot:string;pin:{sourceCommit:string;manifestSha256:string}};
type Identity={jobId:string;attempt:number};

export function independentProductInstalled(config:IndependentProductConfig){
  try { independentEnginePath(config.installRoot,config.pin);return true; }
  catch { return false; }
}
export function toIndependentProductInput(input:SolverInput){
  if(input.schemaVersion!==8&&input.schemaVersion!==9) throw Error("Choose the HU postflop workbench model for this CPU engine.");
  const caps: Record<string,number>={};
  const streetMenus = {
    flop: input.streetMenus.flop.map(seat => ({...seat,raise:seat.raise.trim() === "@0:" ? "" : seat.raise})),
    turn: input.streetMenus.turn.map(seat => ({...seat,raise:seat.raise.trim() === "@0:" ? "" : seat.raise})),
    river: input.streetMenus.river.map(seat => ({...seat,raise:seat.raise.trim() === "@0:" ? "" : seat.raise})),
  };
  const streets=input.board.length===3?["flop","turn","river"] as const:
    input.board.length===4?["turn","river"] as const:["river"] as const;
  for(const s of streets){
    const raises=streetMenus[s].flatMap(m=>m.raise?m.raise.split(","):[]);
    if(!raises.length)continue;
    const depth=raises.map(x=>/^@([1-4]):/.exec(x.trim()));
    if(depth.some(x=>!x))throw Error("Raise depth must be explicit (for example @1:2.5x).");
    caps[s]=Math.max(...depth.map(x=>Number(x![1])));
  }
  return independentTurnInputSchema.parse({...input,streetMenus,schemaVersion:8,...(Object.keys(caps).length?{independentRaiseCaps:caps}:{})});
}

export function independentDefaultMemoryBytes(){
  const headroom=readIndependentCpuBudget();
  if(!headroom.recommendedMiB) throw Error("Not enough available host memory to prepare a CPU solve.");
  return headroom.recommendedMiB*1024**2;
}
export function planActualIndependent(input:SolverInput,identity:Identity){
  const normalized=toIndependentProductInput(input);
  const plan=planIndependentProductJob(normalized,identity);
  if(normalized.board.length===3&&normalized.limits.maxIterations>independentFlopRoundLimit)
    throw Error("The current independent CPU flop build accepts at most 400 rounds.");
  if(normalized.limits.maxMemoryBytes>readIndependentCpuBudget().maximumMiB*1024**2)
    throw Error("The requested memory is above current host headroom.");
  return {normalized,plan};
}

export async function solveActualIndependent(config:IndependentProductConfig,input:SolverInput,identity:Identity,
  outputRoot:string,signal:AbortSignal,onProgress:(s:string)=>void){
  const {normalized}=planActualIndependent(input,identity);
  const engine=await probeIndependentEngine(config.installRoot,config.pin,signal);
  if(!engine.capabilities.includes("guarded-job-stdin/1")) throw Error("This workbench requires the verified framed CPU engine.");
  const request={...config,input:normalized,identity,outputRoot,signal,onProgress,workbenchFlop:normalized.board.length===3};
  const receipt=await solveIndependentSchema8(request);
  const archive=readIndependentSchema8Archive(request);
  reopenIndependentTurnWorkbench({input:normalized,identity,receipt,archiveBytes:archive});
  return {archive,receipt};
}
export function openActualIndependent(input:SolverInput,receipt:IndependentArchiveReceipt,archiveBytes:Buffer){
  const normalized=toIndependentProductInput(input);
  return reopenIndependentTurnWorkbench({
    input:normalized,identity:{jobId:receipt.jobId,attempt:receipt.attempt},receipt,archiveBytes,
  });
}
export function checkActualIndependent(source:RealSolution,receipt:IndependentArchiveReceipt){
  if(receipt.sourceCommit!==source.engineCommit||receipt.engineSha256!==source.binaryHash||
     receipt.rounds!==source.iterations||receipt.halfNashConvCbb/100!==source.exploitabilityBb)
    throw Error("ARTIFACT_INCOMPLETE: independent receipt binding differs");
}
