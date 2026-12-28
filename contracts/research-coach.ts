import {z} from "zod";
import { answerCoverage, publicEvidenceRef, turnAttempt } from "./research-harness.ts";
import { rangeAnalyzeResult,rangeContrastResult } from "./research-matrix.ts";

// The transient event and its authorizing attempt are never stored. Only
// the bound reading can be retained after terminal coverage is confirmed.
export const coachGroupReading=z.strictObject({
  ref:publicEvidenceRef,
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
export type CoachGroupReading=z.infer<typeof coachGroupReading>;
export function readingGroups({data}:CoachGroupReading) {
  return "groups" in data ? data.groups : [data.left, data.right];
}

// Group contrasts must share the same checked node and population.
export function groupSourceKey(reading: CoachGroupReading) {
  return JSON.stringify([reading.ref.identity, reading.data.rootRelativeReach,
    reading.data.proof.sourceQuality, readingGroups(reading)[0].coverage.observedRangeJointMass]);
}

// A conditional action frequency and its node-wide contribution share the
// numerator, but use different denominators. Check both before quoting rates.
export function consistentGroupRates(group: ReturnType<typeof readingGroups>[number]) {
  const { coverage, actions, share } = group;
  const { jointMass: w, observedRangeJointMass: node } = coverage;
  return coverage.positive > 0 && w > 0 && node > 0 &&
    share.state === "ready" && Math.abs(share.value - w / node) <= 1e-9 &&
    Math.abs(actions.reduce((sum,a) => sum + a.selectedJointMass, 0) / w - 1) <= 1e-7 &&
    actions.every(a => a.conditionalFrequency.state === "ready" &&
      a.observedRangeContribution.state === "ready" &&
      Math.abs(a.conditionalFrequency.value - a.selectedJointMass / w) <= 1e-9 &&
      Math.abs(a.observedRangeContribution.value - a.selectedJointMass / node) <= 1e-9);
}

// Only for already bound readings. This does not verify legal support,
// solver quality, value fields or the user's intent.
export function hasGroupFrequencies(reading: CoachGroupReading) {
  const {data, ref:{identity}}=reading;
  if (identity.kind !== "decision" || identity.actor !== identity.seat ||
      data.rootRelativeReach <= 0 || data.proof.projection === "sampled") return false;
  if ("relation" in data && data.match !== "none" &&
      (!data.matchedPairs || !data.matchedLeftJointMass || !data.matchedRightJointMass ||
       data.matchedActions.some(a => a.leftFrequency.state !== "ready" || a.rightFrequency.state !== "ready"))) return false;
  const groups = readingGroups(reading);
  const node = groups[0].coverage.observedRangeJointMass;
  return node > 0 &&
    (data.proof.projection === "incomplete") === groups.some(g => g.coverage.absentLegal > 0) &&
    groups.some(g => g.coverage.positive > 0) &&
    groups.every(g => g.coverage.observedRangeJointMass === node &&
      (consistentGroupRates(g) ||
        // A supplementary filter can have no archived hands. It supplies
        // no rate and cannot satisfy either side of a contrast.
        ("groups" in data && g.coverage.legal > 0 &&
          g.coverage.absentLegal === g.coverage.legal && g.coverage.archivedLegal === 0 &&
          g.coverage.positive === 0 && g.coverage.jointMass === 0 &&
          g.share.state === "absent" && g.actions.every(a =>
            a.selectedJointMass === 0 && a.conditionalFrequency.state === "absent" &&
            a.observedRangeContribution.state === "absent"))));
}
export const coachEvidenceEvent=coachGroupReading.safeExtend({
  type:z.literal("coach-evidence"),turn:z.uuid(),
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
