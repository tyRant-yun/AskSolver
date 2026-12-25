import { z } from "zod";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { StudyReader } from "./offline-study-reader.ts";
import {policyEvaluationToken,policyMetricReadiness,policyBankProgress,policyRootState,type RootAction,type RootState} from "../../contracts/solver/policy-evaluation.ts";

type Path=(number|string)[];
type Lane="equity"|"values";
const digest=studyDigest;
const token=policyEvaluationToken;
const count=z.number().int().nonnegative().safe();
const readiness=policyMetricReadiness;
const initialReadiness={equity:"deferred",ev:"deferred","action-ev":"deferred"} as const;
const progress=policyBankProgress;
const stateSchema=z.object({
  jobId:token,status:z.enum(["queued","running","paused","ready","cancelled","resource-limit","failed","evicted"]),
  error:z.string().nullable(),archiveSha256:digest,physicalPath:z.array(z.union([z.number().int().nonnegative(),z.string().regex(/^[2-9TJQKA][cdhs]$/)])),
  seat:z.union([z.literal(0),z.literal(1)]),requested:z.enum(["equity","ev","action-ev","values"]),
  readiness,evaluatorSha256:digest,bankProgress:progress,attempts:count,preemptions:count,shared:z.boolean(),
}).strict();
type State=z.infer<typeof stateSchema>;
const subscribed=z.object({subscription:token}).strict();
const ok=z.object({ok:z.literal(true)}).strict();
const result=z.object({result:z.unknown()}).strict();
function fault(code:string) {return Object.assign(Error(code),{code});}
export function idleRoot(archiveSha256:string):RootState {
  return {status:"idle",jobId:null,archiveSha256,physicalPath:[],evaluatorSha256:null,
    bankProgress:{completed:0,total:0},error:null,readiness:{...initialReadiness}};
}
const terminal=new Set<State["status"]>(["ready","cancelled","resource-limit","failed","evicted"]);
const normalized=(s:State):RootState=>({status:s.status==="ready"?"complete":s.status==="failed"?"error":s.status,
  jobId:s.jobId,archiveSha256:s.archiveSha256,physicalPath:[],evaluatorSha256:s.evaluatorSha256,
  bankProgress:s.bankProgress,error:s.error,readiness:s.readiness});

/** One authenticated archive, one shared native scheduler. Only short control messages
 * occupy the JSONL queue; await native results outside it. An abandoned HTTP waiter
 * never cancels another subscriber or the independent root job. */
export class HybridReader {
  private rootToken?:string;
  private root:RootState;
  private rootTail:Promise<unknown>=Promise.resolve();
  private fingerprints=new Map<Lane,string>();
  constructor(private readonly reader:StudyReader,private readonly digest:string,private readonly deadline:number) {
    this.root=idleRoot(digest);
  }
  private validate(s:State,path:Path,seat:0|1,lane:Lane) {
    if(s.archiveSha256!==this.digest||JSON.stringify(s.physicalPath)!==JSON.stringify(path)||s.seat!==seat||s.requested!==lane)
      throw fault("POLICY_VALUE_IDENTITY");
    const known=this.fingerprints.get(lane);
    if(known&&known!==s.evaluatorSha256)throw fault("POLICY_VALUE_IDENTITY");
    this.fingerprints.set(lane,s.evaluatorSha256);
    if(s.status!=="ready"&&Object.values(s.readiness).some(v=>v!=="deferred"))throw fault("POLICY_VALUE_IDENTITY");
    if(lane==="equity"&&(s.readiness.ev!=="deferred"||s.readiness["action-ev"]!=="deferred"))throw fault("POLICY_VALUE_IDENTITY");
    return s;
  }
  private async subscribe(path:Path,seat:0|1,lane:Lane,priority:"foreground"|"background") {
    return (await this.reader.request(subscribed,{op:"subscribe",path,seat,metric:lane,
      consumer:randomUUID(),priority})).subscription;
  }
  private async state(subscription:string,path:Path,seat:0|1,lane:Lane) {
    return this.validate(await this.reader.request(stateSchema,{op:"state",subscription}),path,seat,lane);
  }
  async read<T>(schema:z.ZodType<T>,path:Path,seat:0|1,lane:Lane,signal?:AbortSignal):Promise<T> {
    signal?.throwIfAborted();
    const sub=await this.subscribe(path,seat,lane,"foreground");
    const start=performance.now();
    try {
      while(true) {
        signal?.throwIfAborted();
        if(performance.now()-start>this.deadline)throw fault("POLICY_VALUE_TIMEOUT");
        const s=await this.state(sub,path,seat,lane);
        if(s.status==="ready"){
          const raw=await this.reader.request(result,{op:"result",subscription:sub});
          // A ready view can be evicted between state and result. Never return guessed values.
          if(raw.result===null)throw fault("POLICY_VALUE_RESOURCE_LIMIT");
          const value=schema.parse(raw.result);
          const evidence=(value as {evaluation?:{archiveSha256:string;evaluatorSha256:string}}).evaluation;
          if(!evidence||evidence.archiveSha256!==this.digest||evidence.evaluatorSha256!==s.evaluatorSha256)
            throw fault("POLICY_VALUE_IDENTITY");
          signal?.throwIfAborted();
          return value;
        }
        if(terminal.has(s.status))throw fault(s.status==="resource-limit"||s.status==="evicted"?"POLICY_VALUE_RESOURCE_LIMIT":s.status==="cancelled"?"POLICY_VALUE_CANCELLED":"POLICY_VALUE_UNAVAILABLE");
        await delay(35,undefined,{signal});
      }
    }finally {
      if(this.reader.available()) await this.reader.request(ok,{op:"release",subscription:sub}).catch(()=>undefined);
    }
  }
  rootCommand(action:RootAction):Promise<RootState>{
    const run=this.rootTail.then(async()=>{
      const snapshot=()=>policyRootState.parse(structuredClone(this.root));
      if(this.rootToken) {
        this.root=normalized(await this.state(this.rootToken,[],0,"values"));
      }
      if(action==="status")return snapshot();
      if(action==="start-root"){
        if(this.rootToken&&["complete","queued","running","paused"].includes(this.root.status))return snapshot();
        if(this.rootToken)await this.reader.request(ok,{op:"release",subscription:this.rootToken});
        this.rootToken=await this.subscribe([],0,"values","background");
        this.root=normalized(await this.state(this.rootToken,[],0,"values"));
      } else if(this.rootToken&&["queued","running","paused"].includes(this.root.status)) {
        if(action==="cancel")await this.reader.request(ok,{op:"cancel",subscription:this.rootToken});
        else await this.reader.request(ok,{op:action==="pause"?"pause-background":"resume-background"});
        this.root=normalized(await this.state(this.rootToken,[],0,"values"));
      }
      return snapshot();
    });
    this.rootTail=run.catch(()=>{});
    return run;
  }
  closeSnapshot():RootState {
    if(this.root.status==="complete")return {...this.root,status:"evicted",readiness:{...initialReadiness}};
    return ["queued","running","paused"].includes(this.root.status)?{...this.root,status:"cancelled",readiness:{...initialReadiness},error:null}:this.root;
  }
}
