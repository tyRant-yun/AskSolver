import { indexIndependentTurn } from "./independent-turn-index.mjs";
import { planIndependentProductJob } from "./independent-input.ts";
import { solveIndependentAttempt, reopenIndependentAttempt, reopenIndependentArchive, readIndependentArchive } from "./independent-attempt.mjs";

/** Isolated new-only product adapter; the normal desktop routes are not switched. */
export async function solveIndependentSchema8({input,identity,installRoot,pin,outputRoot,signal,onProgress,workbenchFlop=false}) {
  const plan=planIndependentProductJob(input,identity);
  return solveIndependentAttempt({installRoot,pin,outputRoot,signal,onProgress,job:plan.job,
    timeoutMs:plan.timeoutMs,maxMemoryBytes:plan.requiredMemoryBytes,sourceInputHash:plan.sourceInputHash,workbenchFlop});
}

export function readIndependentSchema8Archive({input,identity,outputRoot}) {
  return readIndependentArchive(outputRoot,planIndependentProductJob(input,identity).job);
}

export function reopenIndependentSchema8({input,identity,outputRoot,receipt,archiveBytes}) {
  const plan=planIndependentProductJob(input,identity);
  if (![plan.sourceInputHash,plan.legacySourceInputHash].includes(receipt?.sourceInputHash) || receipt?.timeoutMs!==plan.timeoutMs
      || receipt?.maxMemoryBytes!==plan.requiredMemoryBytes) {
    throw Error("INDEPENDENT_JOB: product input or requested limits changed");
  }
  if(archiveBytes!==undefined) return reopenIndependentArchive(archiveBytes,plan.job,receipt);
  return reopenIndependentAttempt(outputRoot,plan.job,receipt);
}


/** Query only a verified, previously saved turn study. No EV/equity contract yet. */
export function reopenIndependentTurnIndex(request) {
  const street=request.receipt?.street;
  if (street!=="turn" && street!=="river" && street!=="flop") throw Error("INDEPENDENT_JOB: queryable flop, turn, or river study required");
  const {snapshot,audit}=reopenIndependentSchema8(request);
  return {index:indexIndependentTurn(snapshot,street),audit};
}
