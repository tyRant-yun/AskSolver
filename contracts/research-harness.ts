import { z } from "zod";
import { studyCombo, studyDigest } from "./solver/offline-study.ts";
import { turnBudgetReceipt } from "./research-budget.ts";

export const harnessVersion = "asksolver-harness/1" as const;
export const sha = studyDigest;
export const physicalCard = z.string().regex(/^[2-9TJQKA][cdhs]$/);
export const physicalBoard = physicalCard.array().min(3).max(5).refine(v=>new Set(v).size===v.length);
export const physicalPath = z.array(z.union([z.number().int().min(0).max(255),physicalCard])).max(96);
export const positionSeat = z.union([z.literal(0),z.literal(1)]);
export const actionId = z.string().regex(/^(?:fold|call|check|(?:bet|raise)-to:[1-9][0-9]{0,9})$/);
export const canonicalNodeTarget=z.strictObject({studyId:sha,path:physicalPath,seat:positionSeat});
export const fraction=z.number().finite().min(0).max(1);
export const mass=z.number().finite().nonnegative();
export const valueAvailability=z.enum(["archived-ready","fixed-policy-ready","deferred","stored-deferred","absent","error"]);
export const rowAvailability=z.enum(["blocked","absent","zero-reach","not-actor","available","non-decision"]);
export const metricNumber=z.discriminatedUnion("state",[
 z.strictObject({state:z.literal("ready"),value:z.number().finite()}),
 z.strictObject({state:z.literal("deferred"),value:z.null()}),
 z.strictObject({state:z.literal("absent"),value:z.null()}),
 z.strictObject({state:z.literal("error"),value:z.null(),code:z.string().regex(/^[A-Z_]{1,48}$/)}),
]);
export type MetricNumber=z.infer<typeof metricNumber>;
export const harnessNodeIdentity=z.strictObject({
 version:z.literal(harnessVersion),...canonicalNodeTarget.shape,
 gameId:sha,contextId:sha,archiveKind:z.enum(["legacy-valued","policy-lossless-1","policy-explicit-river-window/1"]),
 rootBoard:physicalBoard,board:physicalBoard,kind:z.enum(["decision","chance","terminal"]),
 actor:positionSeat.nullable(),actions:actionId.array().max(256),
 scope:z.enum(["complete-tree","complete-subtree"]),encoding:z.string().min(1).max(96),
 valueAvailability,evaluatorSha256:sha.nullable(),
}).superRefine((i,c)=>{
 const bad=(message:string)=>c.addIssue({code:"custom",message});
 const dealt=i.path.filter((v):v is string=>typeof v==="string");
 if(JSON.stringify([...i.rootBoard,...dealt])!==JSON.stringify(i.board))bad("board must be the physical root plus path deals");
 if(new Set(i.actions).size!==i.actions.length)bad("duplicate actions");
 if(i.kind==="decision"?(i.actor===null||!i.actions.length):(i.actor!==null||i.actions.length>0))bad("actor and action menu disagree");
 if(i.archiveKind==="legacy-valued"&&(!["archived-ready","stored-deferred","absent","error"].includes(i.valueAvailability)||i.evaluatorSha256!==null))bad("legacy cannot claim lazy policy evaluation");
 if(i.archiveKind!=="legacy-valued"&&["archived-ready","stored-deferred"].includes(i.valueAvailability))bad("policy archive values are not stored legacy EV");
 if((i.valueAvailability==="fixed-policy-ready")!==(i.evaluatorSha256!==null))bad("evaluator identity required only for materialized fixed-policy metrics");
});
export type HarnessNodeIdentity=z.infer<typeof harnessNodeIdentity>;
export const harnessDenominators=z.strictObject({
 weight:z.literal("compatible-joint-reach"),
 nodeShare:z.literal("current-node-seat-joint-mass"),
 absoluteReach:z.literal("study-root-including-chance"),
 frequency:z.literal("fraction"),
 equity:z.literal("fraction"),
 ev:z.literal("display-bb"),
});
export const harnessDenominatorValues=harnessDenominators.parse({weight:"compatible-joint-reach",nodeShare:"current-node-seat-joint-mass",absoluteReach:"study-root-including-chance",frequency:"fraction",equity:"fraction",ev:"display-bb"});
export const evidenceProof=z.strictObject({
 identity:harnessNodeIdentity, querySha256:sha, projection:z.enum(["exact","sampled","incomplete"]),
 classificationVersion:z.string().min(1).max(96),denominators:harnessDenominators,
 sourceQuality:z.enum(["unknown","met","unmet","not-evaluated"]),
 reads:z.number().int().min(0).max(256), cache:z.enum(["read","verified-reuse"]),
});
export type EvidenceProof=z.infer<typeof evidenceProof>;
// Internal authorized cache key; current UI revision is intentionally NOT part of immutable archive data identity.
export const evidenceProjectionKey=z.strictObject({authorizationScopeSha256:sha,identity:harnessNodeIdentity,querySha256:sha,classificationVersion:z.string().min(1).max(96),projection:z.enum(["exact","sampled","incomplete"])});
export const harnessFailure=z.enum(["none","provider-empty","provider-length","provider-incomplete","provider-protocol","provider-auth","provider-rate-limit","provider-server","provider-network-unknown-spend","budget","no-progress","tool-failure","cancelled","interrupted","revoked","stale-context"]);
export const answerCoverage=z.strictObject({
 state:z.enum(["complete","partial","unanswered"]),
 verified:z.array(sha).max(32),missing:z.array(z.string().regex(/^[A-Z_]{1,48}$/)).max(16),
}).refine(v=>v.state==="complete"?v.missing.length===0:v.missing.length>0);
export const publicEvidenceRef=z.strictObject({
 receiptSha256:sha,operation:z.string().regex(/^[a-zA-Z.]{1,40}$/),identity:harnessNodeIdentity,
 querySha256:sha,read:z.enum(["authenticated","verified-reuse"]),
});
export const turnAttempt=z.strictObject({
 version:z.literal(harnessVersion),conversation:z.uuid(),turn:z.uuid(),attempt:z.uuid(),parentAttempt:z.uuid().nullable(),
 state:z.enum(["running","complete","partial","interrupted","cancelled","failed"]),
 failure:harnessFailure,authorizationScopeSha256:sha,frozenIdentity:harnessNodeIdentity.nullable(),
 viewRevision:z.uuid().nullable(),coverage:answerCoverage,budget:turnBudgetReceipt.nullable(),
 evidence:publicEvidenceRef.array().max(32),sideEffectIds:z.uuid().array().max(16),
 recovery:z.enum(["none","explicit-continue","one-shot-synthesis"]),
}).superRefine((v,c)=>{
 const bad=(message:string)=>c.addIssue({code:"custom",message});
 if(v.state==="complete"&&(v.failure!=="none"||v.coverage.state!=="complete"||v.recovery!=="none"))bad("complete attempt cannot remain recoverable");
 if(v.state==="cancelled"&&(v.failure!=="cancelled"||v.recovery!=="none"))bad("cancelled attempts cannot resume");
 if(v.state==="interrupted"&&v.failure!=="interrupted")bad("interrupted attempt must retain its failure");
 if(v.state==="running"&&(v.failure!=="none"||v.recovery!=="none"||v.coverage.state==="complete"))bad("running attempt cannot claim final coverage");
 if(["partial","failed"].includes(v.state)&&(v.failure==="none"||v.coverage.state==="complete"))bad("failed or partial attempt needs incomplete coverage and a failure");
 if(v.recovery==="explicit-continue"&&!["partial","interrupted","failed"].includes(v.state))bad("only failed/interrupted/partial attempts may continue");
 if(v.recovery==="explicit-continue"&&(!v.frozenIdentity||!v.evidence.length))bad("continuation requires a frozen identity and actual evidence");
 if(["cancelled","revoked","stale-context","provider-auth"].includes(v.failure)&&v.recovery!=="none")bad("forbidden recovery");
 if(v.recovery==="one-shot-synthesis"&&(!["provider-empty","provider-length","provider-incomplete"].includes(v.failure)||!v.evidence.length||!v.budget||v.budget.synthesis||v.budget.providerRequests>=v.budget.limitRequests||v.budget.elapsedMs>=v.budget.limitElapsedMs||v.budget.chargedCompletionUpperBound>=v.budget.limitCompletionTokens))bad("unsafe or repeated synthesis");
 if(v.recovery==="one-shot-synthesis"&&v.state==="complete")bad("terminal complete");
 if(new Set(v.sideEffectIds).size!==v.sideEffectIds.length)bad("duplicate side effect identity");
});
export type TurnAttempt=z.infer<typeof turnAttempt>;
// Additive sidecar; never extend or rewrite strict Notebook v1. No provider prompts, credentials or reasoning fields.
export const turnCheckpoint=z.strictObject({
 version:z.literal(harnessVersion),attempt:turnAttempt,question:z.string().trim().min(1).max(2000),
 createdAtMs:z.number().int().nonnegative(),expiresAtMs:z.number().int().nonnegative(),
 publicAnswer:z.string().max(16000).nullable(),integritySha256:sha,
}).refine(v=>v.attempt.state!=="running"&&v.attempt.recovery==="explicit-continue"&&v.expiresAtMs>v.createdAtMs);
export type TurnCheckpoint=z.infer<typeof turnCheckpoint>;
export const handClass=z.string().regex(/^[2-9TJQKA]{2}[so]?$/).refine(h=>h[0]===h[1]?h.length===2:h.length===3&&"AKQJT98765432".indexOf(h[0])<"AKQJT98765432".indexOf(h[1]));
export const presentationPanel = z.enum(["strategy","ev","report","ranges","lineage","composition"]);
export const presentationTarget=z.strictObject({
 identity:harnessNodeIdentity,panel:presentationPanel,hand:handClass.optional(),combo:studyCombo.optional(),querySha256:sha.optional(),
}).refine(v=>!v.hand||(!v.combo&&(v.panel==="strategy"||v.panel==="lineage")))
.refine(v=>!v.combo||!v.combo.match(/../g)?.some(c=>v.identity.board.includes(c)));
export const presentationAck=z.strictObject({
 version:z.literal(harnessVersion),turn:z.uuid(),requestId:z.uuid(),viewRevision:z.uuid(),
 target:presentationTarget,status:z.enum(["rendered","unavailable","stale","cancelled"]),
 actual:presentationTarget.nullable(),
}).superRefine((v,c)=>{
 if(v.status==="rendered"?(v.actual===null||JSON.stringify(v.target)!==JSON.stringify(v.actual)):v.actual!==null)c.addIssue({code:"custom",message:"ACK must match actually rendered physical target"});
});
export type PresentationAck=z.infer<typeof presentationAck>;
export const harnessEvaluation=z.strictObject({
 version:z.literal(harnessVersion),productCommit:z.string().regex(/^[a-f0-9]{40}$/),coreCommit:z.string().regex(/^[a-f0-9]{40}$/),
 binarySha256:sha.nullable(),fixtureSha256:sha,attempt:z.uuid(),scenario:z.string().min(1).max(80),
 provider:z.enum(["scripted","actual","none"]),evidenceSha256:sha.array().max(32),
 acks:presentationAck.array().max(16),hardFailures:z.array(z.string().min(1).max(120)).max(32),
 status:z.enum(["passed","failed","blocked"]),elapsedMs:z.number().int().nonnegative(),
 budget:turnBudgetReceipt.nullable(),
}).refine(v=>v.status!=="passed"||v.hardFailures.length===0);
