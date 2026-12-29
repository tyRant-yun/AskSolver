import { z } from "zod";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import type { StudyReader } from "./offline-study-reader.ts";
import {matchesPolicyLimit,policyLimitDetail,type PolicyLimitDetail,policyEvaluationToken,policyMetricReadiness,policyBankProgress,policyRootState,type RootAction,type RootState} from "../../contracts/solver/policy-evaluation.ts";

type Path=(number|string)[];
type Lane="equity"|"values"|"attribution";
const digest=studyDigest;
const token=policyEvaluationToken;
const count=z.number().int().nonnegative().safe();
const readiness=policyMetricReadiness;
const initialReadiness={equity:"deferred",ev:"deferred","action-ev":"deferred"} as const;
const progress=policyBankProgress;
const stateSchema=z.object({
  jobId:token,status:z.enum(["queued","running","paused","ready","cancelled","resource-limit","failed","evicted"]),
  error:z.string().nullable(),archiveSha256:digest,physicalPath:z.array(z.union([z.number().int().nonnegative(),z.string().regex(/^[2-9TJQKA][cdhs]$/)])),
  seat:z.union([z.literal(0),z.literal(1)]),requested:z.enum(["equity","ev","action-ev","values","attribution"]),
  limitDetail:policyLimitDetail.optional(),
  readiness,evaluatorSha256:digest,bankProgress:progress,attempts:count,preemptions:count,shared:z.boolean(),
}).strict();
type State=z.infer<typeof stateSchema>;
const subscribed=z.object({subscription:token}).strict();
const ok=z.object({ok:z.literal(true)}).strict();
const result=z.object({result:z.unknown()}).strict();
function fault(code:string) {return Object.assign(Error(code),{code});}
const resourceReason = z.enum([
  "VALUE_RESOURCE_LIMIT", "VALUE_LIMIT_WORKSPACE", "VALUE_LIMIT_GROUP_CELLS",
  "VALUE_LIMIT_TOTAL_CELLS", "VALUE_LIMIT_FRONTIER", "VALUE_LIMIT_HOST",
  "VALUE_LIMIT_RESULT", "VALUE_LIMIT_ATTRIBUTION_NODES", "VALUE_ALLOCATION_FAILED",
]);
type ResourceReason = z.infer<typeof resourceReason>;
type FailureReason = "VALUE_HOST_SAMPLE_FAILED" | "VALUE_READ_FAILED";

// The original scheduler knows only the two generic errors. A newer worker
// can report a narrower cause. Never forward arbitrary native messages.
function cause(s: State): ResourceReason | FailureReason | null {
  if (s.status === "resource-limit")
    return resourceReason.safeParse(s.error).data ?? "VALUE_RESOURCE_LIMIT";
  if (s.status === "failed")
    return s.error === "VALUE_HOST_SAMPLE_FAILED" ? s.error : "VALUE_READ_FAILED";
  return null;
}

class EvaluationError extends Error {
  constructor(readonly code: "POLICY_VALUE_RESOURCE_LIMIT" | "POLICY_VALUE_UNAVAILABLE",
              readonly reason: ResourceReason | FailureReason, readonly limitDetail?:PolicyLimitDetail) {
    super(code);
  }
}

const standaloneFailure = z.object({
  error:z.string().max(240),
  reason:z.union([resourceReason,z.literal("VALUE_HOST_SAMPLE_FAILED")]),
  limitDetail:policyLimitDetail.optional(),
}).strict();

// Older workers only send a short text error. Do not interpret untrusted
// native strings as precise sizes or pass them back to the workbench.
export function standaloneMetricError(raw:unknown, window:boolean) {
  const parsed=standaloneFailure.safeParse(raw);
  if(!parsed.success) return fault("POLICY_VALUE_IDENTITY");
  const {reason, limitDetail}=parsed.data;
  if(limitDetail && (!matchesPolicyLimit(reason,limitDetail) ||
     window && (limitDetail.stage!=="river" || limitDetail.unit!=="bytes" || limitDetail.group!==undefined)))
    return fault("POLICY_VALUE_IDENTITY");
  if(window && !["VALUE_LIMIT_WORKSPACE","VALUE_LIMIT_HOST","VALUE_HOST_SAMPLE_FAILED","VALUE_ALLOCATION_FAILED"].includes(reason))
    return fault("POLICY_VALUE_IDENTITY");
  return new EvaluationError(reason==="VALUE_HOST_SAMPLE_FAILED"?"POLICY_VALUE_UNAVAILABLE":"POLICY_VALUE_RESOURCE_LIMIT",
    reason,limitDetail);
}

export function policyFailureDetail(error: unknown): {
  reason?: ResourceReason | FailureReason;
  limitDetail?: PolicyLimitDetail;
} {
  return error instanceof EvaluationError ? {reason: error.reason,
    ...(error.limitDetail?{limitDetail:error.limitDetail}:{})} : {};
}

// Background receipts report terminal failure as state, not an exception.
// Apply the same closed set of reasons as a foreground subscription.
export function rootFailure(state: RootState) {
  if (state.status === "resource-limit")
    return new EvaluationError(
      "POLICY_VALUE_RESOURCE_LIMIT",
      resourceReason.safeParse(state.error).data ?? "VALUE_RESOURCE_LIMIT",
      state.limitDetail,
    );
  if (state.status === "error")
    return new EvaluationError("POLICY_VALUE_UNAVAILABLE",
      state.error === "VALUE_HOST_SAMPLE_FAILED" ? state.error : "VALUE_READ_FAILED");
}

export function idleRoot(archiveSha256:string):RootState {
  return {status:"idle",jobId:null,archiveSha256,physicalPath:[],evaluatorSha256:null,
    bankProgress:{completed:0,total:0},error:null,readiness:{...initialReadiness}};
}
const normalized=(s:State):RootState=>({status:s.status==="ready"?"complete":s.status==="failed"?"error":s.status,
  jobId:s.jobId,archiveSha256:s.archiveSha256,physicalPath:[],evaluatorSha256:s.evaluatorSha256,
  bankProgress:s.bankProgress,error:cause(s),readiness:s.readiness,
  ...(s.limitDetail?{limitDetail:s.limitDetail}:{})});

/** One authenticated archive, one shared native scheduler. Only short control messages
 * occupy the JSONL queue; await native results outside it. An abandoned HTTP waiter
 * never cancels another subscriber or the independent root job. */
export class HybridReader {
  private rootToken?:string;
  private rootPeer?:string;
  private root:RootState;
  private rootTail:Promise<unknown>=Promise.resolve();
  private fingerprints=new Map<Lane,string>();
  private readonly retainPair: boolean;
  constructor(
    private readonly reader: Pick<StudyReader, "request" | "available">,
    private readonly digest: string,
    private readonly deadline: number,
    evaluators?: Readonly<Record<"equity" | "values", string>>,
  ) {
    this.root=idleRoot(digest);
    this.retainPair = !!evaluators;
    // The packaged host has already authenticated both evaluator identities.
    // Check even the first state, before trusting a completion or denial.
    if (evaluators) {
      this.fingerprints.set("equity", evaluators.equity);
      this.fingerprints.set("values", evaluators.values);
    }
  }
  protectsRoot() {
    return ["queued","running","paused"].includes(this.root.status);
  }
  private validate(s:State,path:Path,seat:0|1,lane:Lane) {
    if(s.archiveSha256!==this.digest||JSON.stringify(s.physicalPath)!==JSON.stringify(path)||s.seat!==seat||s.requested!==lane)
      throw fault("POLICY_VALUE_IDENTITY");
    if(s.limitDetail&&(s.status!=="resource-limit"||!matchesPolicyLimit(s.error,s.limitDetail)||
       s.limitDetail.stage==="attribution"&&lane!=="attribution"))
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
  private async state(subscription:string,path:Path,seat:0|1,lane:Lane,expectedJob?:string|null) {
    const reply = await this.reader.request(stateSchema,{op:"state",subscription});
    // A subscription never changes jobs. A matching path and evaluator
    // alone cannot distinguish a late reply from an earlier attempt.
    if (expectedJob && reply.jobId !== expectedJob) throw fault("POLICY_VALUE_IDENTITY");
    return this.validate(reply,path,seat,lane);
  }
  async read<T>(
    schema: z.ZodType<T>,
    path: Path,
    seat: 0 | 1,
    lane: Lane,
    signal?: AbortSignal,
  ): Promise<T> {
    return (await this.projection(schema, path, seat, lane, signal)).value;
  }

  async readPair<T>(
    schema: z.ZodType<T>,
    path: Path,
    lane: "values" | "equity",
    signal: AbortSignal,
    background: boolean,
  ) {
    // A background observation must never subscribe again. Even between
    // state and result Core can evict the job, in which case skip the save.
    const tokens = background ? [this.rootToken, this.rootPeer] : undefined;
    if (tokens && (!tokens[0] || !tokens[1])) throw fault("POLICY_VALUE_EVICTED");
    const [first, second] = await Promise.all([
      this.projection(schema, path, 0, lane, signal, tokens?.[0]),
      this.projection(schema, path, 1, lane, signal, tokens?.[1]),
    ]);
    if (first.state.jobId !== second.state.jobId) throw fault("POLICY_VALUE_IDENTITY");
    return {
      ranges: [first.value, second.value] as [T, T],
      root: !path.length && lane === "values" ? normalized(first.state) : undefined,
    };
  }
  private async projection<T>(schema:z.ZodType<T>,path:Path,seat:0|1,lane:Lane,signal?:AbortSignal,existing?:string) {
    signal?.throwIfAborted();
    const sub=existing??await this.subscribe(path,seat,lane,"foreground");
    let job = existing ? this.root.jobId : null;
    const start=performance.now();
    // Most cached projections and small river replays finish within a few ms.
    // Keep long bank runs at the original bounded polling cadence.
    let interval=2;
    try {
      // One large bank run may outlive the timeout. Only a new committed
      // high-water mark buys time, never polling, retrying or preemption.
      let progressAt=start, completed=0;
      while(true) {
        signal?.throwIfAborted();
        const s=await this.state(sub,path,seat,lane,job);
        job=s.jobId;
        if(s.bankProgress.completed>completed){
          completed=s.bankProgress.completed;
          progressAt=performance.now();
        } else if(["queued","running","paused"].includes(s.status) && performance.now()-progressAt>this.deadline){
          throw fault("POLICY_VALUE_TIMEOUT");
        }
        if(s.status==="ready"){
          const raw=await this.reader.request(result,{op:"result",subscription:sub});
          // A ready view can be evicted between state and result. Never return guessed values.
          if(raw.result===null)throw fault("POLICY_VALUE_EVICTED");
          // A non-null, malformed result contradicts the ready receipt. It
          // cannot be dismissed as a failure to retain the completed pair.
          const parsed = schema.safeParse(raw.result);
          if (!parsed.success) throw fault("POLICY_VALUE_IDENTITY");
          const value = parsed.data;
          const evidence=(value as {evaluation?:{archiveSha256:string;evaluatorSha256:string}}).evaluation;
          if(!evidence||evidence.archiveSha256!==this.digest||evidence.evaluatorSha256!==s.evaluatorSha256)
            throw fault("POLICY_VALUE_IDENTITY");
          signal?.throwIfAborted();
          return {value,state:s};
        }
        const reason = cause(s);
        if (reason) throw new EvaluationError(
          s.status === "resource-limit" ? "POLICY_VALUE_RESOURCE_LIMIT" : "POLICY_VALUE_UNAVAILABLE", reason, s.limitDetail,
        );
        if (s.status === "evicted") throw fault("POLICY_VALUE_EVICTED");
        if (s.status === "cancelled") throw fault("POLICY_VALUE_CANCELLED");
        await delay(interval,undefined,{signal});
        interval=Math.min(35,interval*3);
      }
    }finally {
      if(!existing&&this.reader.available()) await this.reader.request(ok,{op:"release",subscription:sub}).catch(()=>undefined);
    }
  }
  rootCommand(action:RootAction):Promise<RootState>{
    const run=this.rootTail.then(async()=>{
      const snapshot=()=>policyRootState.parse(structuredClone(this.root));
      if(this.rootToken) {
        this.root=normalized(await this.state(this.rootToken,[],0,"values",this.root.jobId));
      }
      if(action==="status")return snapshot();
      if(action==="start-root"){
        if(this.rootToken&&["complete","queued","running","paused"].includes(this.root.status))return snapshot();
        if (this.rootToken) {
          await this.reader.request(ok,{op:"release",subscription:this.rootToken});
          this.rootToken = undefined;
          if(this.rootPeer)await this.reader.request(ok,{op:"release",subscription:this.rootPeer});
          this.rootPeer=undefined;
          // Pause is scheduler-wide and survives cancellation. Only a new
          // explicit start may clear it, never a status poll or a duplicate.
          await this.reader.request(ok,{op:"resume-background"});
        }
        this.rootToken=await this.subscribe([],0,"values","background");
        this.root=normalized(await this.state(this.rootToken,[],0,"values"));
        // Bind both seats to the same job without promoting paused work
        // to foreground or retrying a rejected background request.
        if(this.retainPair&&(this.protectsRoot()||this.root.status==="complete")){
          const peer=await this.subscribe([],1,"values","background").catch(()=>undefined);
          if(peer){
            const state=await this.state(peer,[],1,"values");
            if(state.jobId===this.root.jobId)this.rootPeer=peer;
            else await this.reader.request(ok,{op:"release",subscription:peer});
          }
        }
      } else if(this.rootToken&&["queued","running","paused"].includes(this.root.status)) {
        if(action==="cancel"){
          if(this.rootPeer)await this.reader.request(ok,{op:"cancel",subscription:this.rootPeer});
          await this.reader.request(ok,{op:"cancel",subscription:this.rootToken});
        }
        else await this.reader.request(ok,{op:action==="pause"?"pause-background":"resume-background"});
        this.root=normalized(await this.state(this.rootToken,[],0,"values",this.root.jobId));
      }
      return snapshot();
    });
    this.rootTail=run.catch(()=>{});
    return run;
  }
  closeSnapshot(failed = false):RootState {
    if (this.root.status === "complete") {
      if (!failed) return { ...this.root, status: "evicted", readiness: { ...initialReadiness } };
    } else if (!this.protectsRoot()) return this.root;
    // A lost or invalid worker has no cancellation receipt. Keep the last
    // job and progress, clear readiness and require a new explicit start.
    return {
      ...this.root,
      status: failed ? "error" : "cancelled",
      error: failed ? "VALUE_READ_FAILED" : null,
      readiness: { ...initialReadiness },
    };
  }
}
