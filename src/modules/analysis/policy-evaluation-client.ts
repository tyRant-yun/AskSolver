import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { ArchivedStudyView, OfflineTurnView } from "../../../contracts/solver/offline-turn-source";
import { connectAnalysis } from "./client";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
import {policyRootState,type RootState,type RootAction,type PolicyLimitDetail} from "../../../contracts/solver/policy-evaluation";
export type RootPolicyEvaluation=RootState;
export type RootEvaluationAction=RootAction;
export type PolicyMetricStatus="deferred"|"loading"|"ready"|"error"|"not-applicable";
export type CurrentPolicyMetrics = {
  equity: PolicyMetricStatus;
  equityBySeat?: [PolicyMetricStatus, PolicyMetricStatus];
  selectedPlayer?: 0 | 1;
  ev: PolicyMetricStatus;
  equityError?: string;
  evError?: string;
  equityLimit?: PolicyLimitDetail;
  evLimit?: PolicyLimitDetail;
};

export function validateRootPolicyEvaluation(value:unknown,identity:string):RootPolicyEvaluation{
  const r=policyRootState.parse(value);
  if(r.archiveSha256!==identity||r.bankProgress.completed>r.bankProgress.total||
     r.status==="idle"&&(r.jobId!==null||r.evaluatorSha256!==null||r.bankProgress.completed!==0||r.bankProgress.total!==0||
       Object.values(r.readiness).some(x=>x!=="deferred"))||
     r.status!=="idle"&&r.jobId===null||
     r.status==="complete"&&(r.evaluatorSha256===null||r.bankProgress.completed!==r.bankProgress.total))
    throw Error("POLICY_ROOT_STATUS_IDENTITY");
  return r;
}
export async function rootPolicyEvaluation(action:RootEvaluationAction,studyId:string,identity:string,signal:AbortSignal){
  if(studyId!=="study-"+identity)throw Error("POLICY_ROOT_STATUS_IDENTITY");
  const {token}=await connectAnalysis();
  if(signal.aborted)throw new DOMException("Aborted","AbortError");
  const response=await fetch("/api/analysis/policy-evaluation",{method:"POST",signal,cache:"no-store",
    headers:{"Content-Type":"application/json","X-Riverline-Session":token},body:JSON.stringify({action,studyId:identity})});
  const data:unknown=await response.json().catch(()=>null);
  if(!response.ok)throw Error("POLICY_ROOT_STATUS_UNAVAILABLE");
  return validateRootPolicyEvaluation(data,identity);
}
const active=(s:RootPolicyEvaluation["status"])=>s==="queued"||s==="running";
// An automatic foreground subscription would keep a paused bank running
// even after its background owner was cancelled. Read the immutable result
// only after completion. Explicit tools and non-root projections stay free.
export function mayReadSelectedPolicyValues(
  selectedRoot:boolean, managed:boolean, status:RootPolicyEvaluation["status"]|undefined,
) {
  return !managed || !selectedRoot || status==="complete";
}
export function shouldAutoStartRoot(status:RootPolicyEvaluation["status"],allowAuto:boolean,attempted:boolean){
  return status==="idle"&&allowAuto&&!attempted;
}
/** The root bank job is owned by the runtime and the study identity, never a selected path.
 * Navigating only aborts foreground node requests; a window unmount stops status polling,
 * not the durable producer. */
export function useRootPolicyEvaluation(study:string,view:OfflineTurnView|undefined,allowAuto:boolean){
  const [known,setKnown]=useState<{study:string;identity:string}>();
  const candidate=view?.nonterminalEv==="ARCHIVED"&&(view as ArchivedStudyView).study.profile==="fixed-policy-lazy/1"&&(view as ArchivedStudyView).study.scope==="complete-tree"&&(view as ArchivedStudyView).study.policyEvaluationProtocol==="fixed-policy-hybrid/1"?view:undefined;
  useEffect(()=>{
    if(candidate&&candidate.key===study&&digest.safeParse(candidate.identity).success)
      setKnown(last=>last?.study===study&&last.identity===candidate.identity?last:{study,identity:candidate.identity});
  },[candidate,study]);
  const identity=known?.study===study?known.identity:undefined;
  const key=identity?study+":"+identity:undefined;
  const [record,setRecord]=useState<{key:string;value?:RootPolicyEvaluation;error?:string}>();
  const [pending,setPending]=useState<{key:string;action:RootEvaluationAction}>();
  const [epoch,setEpoch]=useState(0);
  const autoAttempt=useRef<string|undefined>(undefined);
  const mutation=useRef<AbortController|undefined>(undefined);
  const state=record?.key===key?record:undefined;
  const busy=pending&&pending.key===key?pending.action:undefined;
  const allowRef=useRef(allowAuto);
  useEffect(()=>{allowRef.current=allowAuto;},[allowAuto]);
  useEffect(()=>{
    if(!key||!identity||busy)return;
    let stopped=false,timer:number|undefined,controller:AbortController|undefined,delay=40;
    async function poll(){
      if(stopped||document.hidden)return schedule();
      const abort=new AbortController();controller=abort;
      try{
        let next=await rootPolicyEvaluation("status",study,identity!,abort.signal);
        if(shouldAutoStartRoot(next.status,allowRef.current,autoAttempt.current===key)){
          autoAttempt.current=key;
          // This starts the root bank once for the accepted strategy archive.
          next=await rootPolicyEvaluation("start-root",study,identity!,abort.signal);
        }
        if(!stopped&&!abort.signal.aborted){setRecord({key:key!,value:next});delay=active(next.status)?Math.min(1200,delay*2):6000;}
      }catch{
        delay=3000;
        if(!stopped&&!abort.signal.aborted)setRecord(old=>({key:key!,value:old&&old.key===key?old.value:undefined,error:"POLICY_ROOT_STATUS_UNAVAILABLE"}));
      }finally{schedule();}
    }
    function schedule(){
      if(!stopped)timer=window.setTimeout(poll,document.hidden?6000:delay);
    }
    void poll();
    return()=>{stopped=true;window.clearTimeout(timer);controller?.abort();};
  },[key,identity,study,busy,epoch]);
  useEffect(()=>()=>mutation.current?.abort(),[key]);
  const command=useCallback(async(action:Exclude<RootEvaluationAction,"status">)=>{
    if(!identity||!key||mutation.current)return;
    if(action==="start-root")autoAttempt.current=key;
    const abort=new AbortController();mutation.current=abort;
    setPending({key,action});
    try{
      const value=await rootPolicyEvaluation(action,study,identity,abort.signal);
      if(!abort.signal.aborted)setRecord({key,value});
    }catch{
      if(!abort.signal.aborted)setRecord(old=>({key,value:old&&old.key===key?old.value:undefined,error:"POLICY_ROOT_STATUS_UNAVAILABLE"}));
    }finally{
      if(mutation.current===abort){mutation.current=undefined;setPending(undefined);setEpoch(n=>n+1);}
    }
  },[key,identity,study]);
  return {available:!!identity,value:state?.value,error:state?.error,pending:busy,command,refresh:()=>setEpoch(n=>n+1),running:!!state?.value&&active(state.value.status)};
}
export type RootPolicyEvaluationState=ReturnType<typeof useRootPolicyEvaluation>;
