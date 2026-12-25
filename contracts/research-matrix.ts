import {z} from "zod";
import {studyCombo} from "./solver/offline-study.ts";
import {actionId,canonicalNodeTarget,evidenceProof,fraction,harnessVersion,mass,metricNumber,physicalCard,rowAvailability} from "./research-harness.ts";

export const handClass=z.string().regex(/^[2-9TJQKA]{2}[so]?$/).refine(h=>h[0]===h[1]?h.length===2:h.length===3&&"AKQJT98765432".indexOf(h[0])<"AKQJT98765432".indexOf(h[1]));
const suit=z.enum(["c","d","h","s"]);
const selector=z.discriminatedUnion("kind",[
 z.strictObject({kind:z.literal("hand-class"),hands:handClass.array().min(1).max(24)}),
 z.strictObject({kind:z.literal("combos"),combos:studyCombo.array().min(1).max(24)}),
 z.strictObject({kind:z.literal("flush-draw"),street:z.enum(["current","flop-origin"]),draw:z.enum(["direct","backdoor","none","made-flush"]),suit:suit.optional(),privateCards:z.union([z.literal(0),z.literal(1),z.literal(2)]).optional()}),
 z.strictObject({kind:z.literal("straight-draw"),street:z.enum(["current","flop-origin"]),draw:z.enum(["direct","backdoor","none","made-straight"])}),
 z.strictObject({kind:z.literal("made"),street:z.enum(["current","flop-origin"]),made:z.enum(["high-card","pair","two-pair","trips","straight","flush","full-house","quads","straight-flush"])}),
 z.strictObject({kind:z.literal("contains-card"),card:physicalCard}),
]);
export const rangeFilter=z.strictObject({allOf:selector.array().max(6)});
export type RangeFilter=z.infer<typeof rangeFilter>;
const groupRequest=z.strictObject({id:z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),filter:rangeFilter});
const requested=z.strictObject({...canonicalNodeTarget.shape,includeValues:z.boolean().optional(),sampleLimit:z.number().int().min(0).max(12).optional()});
export const rangeAnalyzeQuery=requested.extend({groups:groupRequest.array().min(1).max(8)}).refine(q=>new Set(q.groups.map(g=>g.id)).size===q.groups.length);
export const rangeContrastQuery=requested.extend({
 left:groupRequest,right:groupRequest,match:z.enum(["none","same-ranks","same-ranks-and-current-made"]),
 matchedWeight:z.enum(["own-reach","common-min"]),
}).refine(q=>q.left.id!==q.right.id&&(q.match!=="none"||q.matchedWeight==="own-reach"));
export type RangeAnalyzeQuery=z.infer<typeof rangeAnalyzeQuery>;
export type RangeContrastQuery=z.infer<typeof rangeContrastQuery>;
const count=z.number().int().min(0).max(1326);
export const groupCoverage=z.strictObject({
 physical:count,boardBlocked:count,legal:count,archivedLegal:count,absentLegal:count,positive:count,zeroReach:count,
 completeness:z.enum(["exact","incomplete"]),jointMass:mass,observedRangeJointMass:mass,
}).superRefine((v,c)=>{
 if(v.physical!==v.boardBlocked+v.legal||v.legal!==v.archivedLegal+v.absentLegal||v.archivedLegal!==v.positive+v.zeroReach||v.jointMass>v.observedRangeJointMass+1e-8||(v.completeness==="exact"&&v.absentLegal!==0))
  c.addIssue({code:"custom",message:"coverage counts and joint mass must reconcile; absent is not zero"});
});
const fractionMetric=metricNumber.refine(v=>v.state!=="ready"||fraction.safeParse(v.value).success);
const groupAction=z.strictObject({
 action:actionId,conditionalFrequency:fractionMetric,observedRangeContribution:fractionMetric,
 fixedActionEvBb:metricNumber,selectionConditionedEvBb:metricNumber,selectedJointMass:mass,
});
export const groupEvidence=z.strictObject({
 id:groupRequest.shape.id,filter:rangeFilter,coverage:groupCoverage,
 share:fractionMetric,evBb:metricNumber,equity:fractionMetric,actions:groupAction.array().max(256),
 samples:z.strictObject({combo:studyCombo,availability:rowAvailability,jointMass:mass.nullable(),
  equity:fractionMetric,evBb:metricNumber,frequencies:fraction.array().max(256).nullable()}).array().max(12),
}).superRefine((g,c)=>{
 if(new Set(g.actions.map(a=>a.action)).size!==g.actions.length||g.samples.some(s=>(s.availability==="absent")!==(s.jointMass===null)||s.frequencies!==null&&s.frequencies.length!==g.actions.length))
  c.addIssue({code:"custom",message:"action menu mismatch"});
 if(g.coverage.jointMass===0&&(g.evBb.state==="ready"||g.equity.state==="ready"||g.actions.some(a=>a.conditionalFrequency.state==="ready"||a.fixedActionEvBb.state==="ready"||a.selectionConditionedEvBb.state==="ready")))
  c.addIssue({code:"custom",message:"zero denominator is unavailable, never a ready zero mean"});
 if(g.coverage.observedRangeJointMass===0&&g.share.state==="ready")c.addIssue({code:"custom",message:"range share has zero denominator"});
});
export const rangeAnalyzeResult=z.strictObject({
 version:z.literal(harnessVersion),proof:evidenceProof,rootRelativeReach:fraction,
 sourceLineReach:fraction.nullable(),groups:groupEvidence.array().min(1).max(8),
}).refine(v=>new Set(v.groups.map(g=>g.id)).size===v.groups.length&&v.groups.every(g=>JSON.stringify(g.actions.map(a=>a.action))===JSON.stringify(v.proof.identity.kind==="decision"&&v.proof.identity.actor===v.proof.identity.seat?v.proof.identity.actions:[])));
export type RangeAnalyzeResult=z.infer<typeof rangeAnalyzeResult>;
export const rangeContrastResult=z.strictObject({
 version:z.literal(harnessVersion),proof:evidenceProof,rootRelativeReach:fraction,sourceLineReach:fraction.nullable(),
 relation:z.literal("same-node-descriptive-not-causal"),left:groupEvidence,right:groupEvidence,
 match:rangeContrastQuery.shape.match,matchedWeight:rangeContrastQuery.shape.matchedWeight,
 matchedPairs:count,unmatchedLeft:count,unmatchedRight:count,
 matchedLeftJointMass:mass,matchedRightJointMass:mass,
 matchedActions:z.strictObject({action:actionId,leftFrequency:fractionMetric,rightFrequency:fractionMetric,delta:metricNumber.refine(v=>v.state!=="ready"||(v.value>=-1&&v.value<=1))}).array().max(256),
}).refine(v=>v.left.id!==v.right.id&&(v.match!=="none"||v.matchedPairs===0&&v.matchedActions.length===0)&&v.matchedPairs<=Math.min(v.left.coverage.positive,v.right.coverage.positive)&&JSON.stringify(v.matchedActions.map(a=>a.action))===JSON.stringify(v.match!=="none"&&v.proof.identity.kind==="decision"&&v.proof.identity.actor===v.proof.identity.seat?v.proof.identity.actions:[])&&[v.left,v.right].every(g=>JSON.stringify(g.actions.map(a=>a.action))===JSON.stringify(v.proof.identity.actor===v.proof.identity.seat?v.proof.identity.actions:[])));
export type RangeContrastResult=z.infer<typeof rangeContrastResult>;
