import {z} from "zod";
import { answerCoverage, publicEvidenceRef, turnAttempt } from "./research-harness";
import { rangeAnalyzeResult,rangeContrastResult } from "./research-matrix";

// Additive transient event; never persist this in strict Notebook v1. The
// terminal attempt must independently confirm the receipt before display.
export const coachEvidenceEvent=z.strictObject({
  type:z.literal("coach-evidence"),turn:z.uuid(),ref:publicEvidenceRef,
  data:z.union([rangeAnalyzeResult,rangeContrastResult]),
}).superRefine(({ref,data},ctx)=>{
  const contrast="relation" in data;
  const expected=contrast?"range.contrast":"range.analyze";
  if(ref.operation!==expected ||
     ref.querySha256!==data.proof.querySha256 ||
     JSON.stringify(ref.identity)!==JSON.stringify(data.proof.identity) ||
     (ref.read==="verified-reuse")!==(data.proof.cache==="verified-reuse"))
    ctx.addIssue({code:"custom",message:"Coach receipt does not bind this source/group"});
});
export type CoachEvidenceEvent=z.infer<typeof coachEvidenceEvent>;

export function confirmedCoachEvidence(
  candidate: readonly CoachEvidenceEvent[], attempt:z.infer<typeof turnAttempt>|undefined,
) {
  if(!attempt||attempt.state==="running"||attempt.state==="cancelled"||
     ["revoked","stale-context","cancelled"].includes(attempt.failure))return [];
  const coverage=answerCoverage.parse(attempt.coverage);
  const unique=new Set<string>();
  return candidate.filter(e=>{
    if(e.turn!==attempt.turn||!coverage.verified.includes(e.ref.receiptSha256)||
       !attempt.evidence.some(r=>JSON.stringify(r)===JSON.stringify(e.ref))||
       unique.has(e.ref.receiptSha256))return false;
    unique.add(e.ref.receiptSha256);
    return true;
  }).slice(-6);
}
