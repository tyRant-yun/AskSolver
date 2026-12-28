import {z} from "zod";
import {turnAttempt,type HarnessNodeIdentity} from "../../../contracts/research-harness";
import {cardSelection} from "../../../contracts/research-agent";
import {researchFocus} from "../../../contracts/research";
import type {Focus} from "./research-focus";

export const recoverableTurn=z.strictObject({
  attempt:turnAttempt,question:z.string().trim().min(1).max(2000),
  createdAtMs:z.number().int().nonnegative(),expiresAtMs:z.number().int().nonnegative(),
  focus:researchFocus.nullable(),selection:cardSelection.optional(),fixedReasoning:z.literal(true).optional(),
}).refine(v=>v.attempt.recovery==="explicit-continue"&&v.expiresAtMs>v.createdAtMs);
export type RecoverableTurn=z.infer<typeof recoverableTurn>;

// Full physical path and exact requested panel; old guesses are never used.
export function sameFocus(a:Focus|null,b:Focus|null){
  if(!a||!b)return a===b;
  return a.studyId===b.studyId&&JSON.stringify(a.path)===JSON.stringify(b.path)&&
    a.seat===b.seat&&a.panel===b.panel&&a.hand===b.hand&&a.combo===b.combo;
}
export function canRecover(row:RecoverableTurn,focus:Focus|null,conversation:string,now=Date.now()){
  return row.attempt.conversation===conversation&&row.expiresAtMs>now&&sameFocus(row.focus,focus);
}
export type RecoveryRequest={conversation:string;attachment?:import('./coach-source').AttachedSource;temporary?:boolean;parentAttempt?:string;attempt?:(a:z.infer<typeof turnAttempt>)=>void;step?:(e:import("./coach-steps").CoachStep)=>void;coachEvidence?:(e:import("../../../contracts/research-coach").CoachEvidenceEvent)=>void;presentationAck?:(a:PresentationAck)=>void};

/** A synthesis request remains inside one attempt; an explicit continuation is
 * a new turn and child. No event may silently relabel another in-flight turn. */
export function acceptAttempt(prior:z.infer<typeof turnAttempt>|undefined,current:z.infer<typeof turnAttempt>,turn:string,recovery:RecoveryRequest){
  if(current.turn!==turn||current.conversation!==recovery.conversation||
    current.parentAttempt!==(recovery.parentAttempt??null)||
    (!prior&&current.state!=="running")||
    (prior&&(prior.state!=="running"||prior.attempt!==current.attempt||current.state==="running")))
    throw Error("AGENT_ATTEMPT_MISMATCH");
  return current;
}

// Rendered target is narrower than immutable receipt identity: the workbench
// can show the underlying actor/node, but does not yet implement typed group
// predicates. Never say a group filter is selected or render a fake matrix.
export function isGroupSource(focus:Focus|null,identity:HarnessNodeIdentity,panel:"strategy"|"composition"="strategy"){
  return !!focus&&focus.studyId===identity.studyId&&
    JSON.stringify(focus.path)===JSON.stringify(identity.path)&&
    focus.seat===identity.seat&&focus.panel===panel&&identity.actor===identity.seat;
}

import type {PresentationAck} from "../../../contracts/research-harness";
import type {ActualPresentation} from "./presentation";
export type PendingPresentation={target:ActualPresentation;actual:ActualPresentation|null};
export function acceptPresentationAck(
  receipt:PresentationAck,turn:string,pending:PendingPresentation|undefined,
  priorRenderedRevisions:ReadonlySet<string>,
){
  if(!pending||receipt.turn!==turn||JSON.stringify(receipt.target)!==JSON.stringify(pending.target)||
    (receipt.status==="rendered"&&(!pending.actual||
      JSON.stringify(receipt.actual)!==JSON.stringify(pending.actual)||
      priorRenderedRevisions.has(receipt.viewRevision))))
    throw Error("AGENT_PRESENTATION_ACK_MISMATCH");
  return receipt;
}
