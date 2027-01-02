import {numericReaderCode,numericReaderMessage} from "./reader-issues.ts";
import {publicLockDetail} from "./lock-budget.ts";
import type {PolicyLimitDetail} from "../../contracts/solver/policy-evaluation.ts";
import {responseRequest} from "../../contracts/research-response-sheet.ts";
import {readResponseSheet} from "./coach-response-sheet.ts";
import {closeReportEv, EVReportRequest, verifyRequestedSheet} from "../../contracts/research-contributions.ts";
import {experimentLesson,hasLessonFigures} from "./coach-experiment-lesson.ts";
import {valuePolicy,hiddenValues,withheldMetric,noValueHistory,valueLane,requestedValueLine,verifiedDefense} from "./coach-value-policy.ts";
import {visibleStrategy} from "./coach-strategy-answer.ts";
import {groupRequirements} from "./coach-group-requirements.ts";
import {specifiedTarget, suitNavigation} from "./action-coach-coverage.ts";
import {comparisonIntent} from "./comparison-prefetch.ts";
import {equityResult} from "../../contracts/research-numeric.ts";
import {sensitivityJob} from "./agent-sensitivity.ts";
import {sensitivityEvidence} from "../../contracts/research-sensitivity.ts";
import {readLine,previewLine,pairedLinePlan,twoStreetPlan} from "../../src/modules/analysis/coach-underbluff.ts";
import {scopedQuestion} from "../agent/coach-memory.ts";
import {currentOnly,researchOpAllowed} from "../../contracts/research-grant.ts";
import {studyUnderbluff} from "./coach-underbluff.ts";
import type { ComparisonRead } from "./comparison-prefetch.ts";
import { sourceInput,sourceCaps,type AttachedSource } from "../../src/modules/analysis/coach-source.ts";
import { readSource,explainSource,type ReadTeaching } from "./agent-sources.ts";
import { turnLatency } from "./turn-latency.ts";
import { inspectClass, classQuery, checkClass } from "../../src/modules/analysis/coach-class.ts";
import { physicalBoard } from "../../contracts/research-harness.ts";
import { bindEvidence, evidenceTrace } from "./evidence.ts";
import { equitySnapshot } from "./workflows/equity-snapshot.ts";
import { codeCoach } from "./code-coach.ts";
import { smallModel } from "./local-harness.ts";
import { position, samePosition, type Position } from "./small-model-position.ts";
import type { ResearchActivity } from "../../contracts/research-progress.ts";
import { knowledgeContext } from "./knowledge-context.ts";
import {
  extractPresentation,
  presentationRegistry,
  removeModelCitationLabels,
} from "./agent-presentation.ts";
import { evidenceCards, selectionError, sameBoard } from "./agent-visuals.ts";
import type {
  AgentConfig,
  ResearchTrace,
} from "../../contracts/research-agent.ts";
import {
  retainInitialComparison,
  noChart,
  chanceIntent,
} from "../../contracts/research-composition.ts";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { z } from "zod";
import { askAgent, traceEvent, type Proposal } from "../../contracts/research-agent.ts";
import {
  operations,
  readOperations,
  researchFocus,
  type ResearchFocus,
  type ResearchOperation,
  type ResearchReply,
} from "../../contracts/research.ts";
import type { Target } from "./presentation.ts";
import { problem } from "./observe.ts";
import {
  rangeMetrics,
  rangeAssumptions,
  extraFigures,
  resultReview,
  compareMetrics,
  comboMetrics,
} from "./agent-result.ts";
import { resolveLine } from "./agent-line.ts";
import { isDeepStrictEqual } from "node:util";
import { approvalScope, type ApprovalScope } from "../../src/modules/analysis/coach-authorization.ts";
import { pairedJobBrief } from "./agent-paired.ts";
import { supportedPreview } from "./agent-capabilities.ts";
import { secretText, sameImmutable } from "./turn-recovery.ts";
import { approvals } from "./agent-approval.ts";
import { runAgent } from "./agent-engine.ts";
import { coachReadIntent } from "./coach-wire-catalog.ts";
import {dealtDefense,defenseRequest,currentNumericPlan,requestedNumeric,storedValueCheck,unresolvedCurrentHand,verifiedWindowValues,numericProof} from "./numeric-coach.ts";
import {boundPublicAnswer} from "./final-answer.ts";
import { turnBudget } from "./turn-budget.ts";
import { localFactAnswer, unboundCurrentNode } from "./local-fact.ts";
import { bothRangePlan,verifiedStep } from "./agent-steps.ts";
import type { AgentTraceFactory } from "./dev-trace.ts";
import {recoveryStore,recoveryEnvelope,recoverableTurns,recoverableConversations,cancelTurn, type RecoveryTracker, evidenceIdentity,failureForTool,confirmsReadMenu,readCoverageKey} from "./turn-recovery.ts";
import {harnessVersion,presentationAck,presentationTarget,type PresentationAck,type TurnAttempt} from "../../contracts/research-harness.ts";
import {coachEvidenceEvent} from "../../contracts/research-coach.ts";
import {hash} from "../store.ts";
import { productWorkflows } from "./workflows/bindings.ts";
import { compileLessonPresentation } from "./workflows/presentation.ts";
import { runWorkflow } from "./workflows/orchestrator.ts";
import { runCloud } from "./workflows/cloud/run.ts";
import { researchPolicy } from "./workflows/cloud/plan.ts";
import type { Anchor } from "./workflows/cloud/context.ts";
import type { WorkflowHost } from "./workflows/reads.ts";
import { auditWorkflow } from "./workflows/model.ts";
import { clarification, type Antecedent } from "./workflows/planner.ts";
import {resolveResearchSubject,subjectMarker,subjectEvidence,clarifySubject} from "./research-subject.ts";

export type LocalView = {
  /** Only the server's post-render verification can request this re-read. */
  verifyEvDisplay?: boolean;
  /** In-process capability for an already projected action column, never exposed to tools. */
  displayedEvOnly?: true;
  /** Internal request for the current row denominator and display availability, never the values. */
  workflowMetadata?: boolean;
  /** Only the internal verified workflow can request the exclusion witness. */
  removalProof?: true;
  /** Scoped to a single range.equity read. Never supplied by a provider. */
  compareSeatRanges?: boolean;
  focus: ResearchFocus | null;
  revision?: string;
  guardRead?: () => void;
  signal?:AbortSignal;
  admitRead?: () => boolean;
  authorizationScopeSha256?:string;
  show: (
    target: Target,
    path: ResearchFocus["path"],
  ) => Promise<{
    status: "shown" | "prepared";
    panel: Target["panel"];
    seat?: 0 | 1;
    hand?: string;
    combo?: string;
  }>;
};
type Call = (
  name: ResearchOperation,
  input: unknown,
  compute: boolean,
  local?: LocalView,
) => Promise<ResearchReply>;
const ack = z.strictObject({
  action: z.literal("ack"),
  turn: z.uuid(),
  id: z.uuid(),
  focus: researchFocus.nullable(),
  // Parse optional actual at the pending request; malformed proof is never accepted.
  actual:z.unknown().optional(),
});
const action = z.discriminatedUnion("action", [
  inspectClass,readLine,previewLine,EVReportRequest,responseRequest,
  z.strictObject({action:z.literal("source-read"),source:sourceInput}),
  z.strictObject({action:z.literal("source-capabilities")}),
  ack,
  z.strictObject({
    action: z.literal("replan"),
    scope:approvalScope,
    id: z.uuid(),
    plan: operations["solve.preview"],
  }),
  z.strictObject({
    action: z.literal("locate"),
    target: operations["view.show"],
    board:physicalBoard.optional(),
  }),
  z.strictObject({
    action: z.literal("confirm"),
    scope:approvalScope,
    id: z.uuid(),
    acceptDecoded: z.boolean(),
  }),
  z.strictObject({ action: z.literal("revoke-access"), conversation: z.uuid() }),
  z.strictObject({ action: z.literal("reject"), id: z.uuid() }),
  z.strictObject({ action: z.literal("status"), jobId: z.uuid() }),
]);
const failure = (message: string): ResearchReply => ({
  ok: false,
  code: "INFORMATION_RESTRICTED",
  message,
});
class MetricIssue extends Error {
  constructor(readonly issue:string,message:string,readonly valueLimitDetail?:PolicyLimitDetail){ super(message); }
}
function safe(error: unknown) {
  return error instanceof Error &&
    !(error instanceof z.ZodError) &&
    /^[一-龥]/.test(error.message) && !secretText(error.message) &&
    !/[\r\n\\/]/.test(error.message)
    ? error.message.slice(0, 180)
    : "请求未完成，请检查模型、连接或研究参数。";
}
function keyOf(c?: string) {
  return c?.match(/../g)?.sort().join("");
}
const menuFields = z.object({ actor: z.number().nullable(), kind: z.string(), actions: z.string().array() });
const text = (value: unknown) => JSON.stringify(value).slice(0, 1100);
export function embeddedAgent(
  call: Call,
  allowed: () => boolean,
  engine = runAgent,
  resolveProfile?: (config: AgentConfig) => Promise<AgentConfig>,
  traceFactory?: AgentTraceFactory,
  checkpointDirectory?:string,
) {
  // One small, verified receipt, never serialized. There is no safe "peek"
  // on the evaluator queue, so a cache miss never falls through to a read.
  type SavedValue={session:string;key:string;expires:number;result:ResearchReply};
  let receiptCache:SavedValue|undefined;
  // Keep validated subjects, never provider prose or prior facts. The key
  // includes the conversation and resolved permission/model boundary.
  const antecedents=new Map<string,Antecedent>();
  const anchors=new Map<string,Anchor>();
  const localReads=new Set<AbortController>();
  const lineReads=new Map<string,AbortController>();
  function authorized(){
    if(allowed())return true;
    antecedents.clear(); anchors.clear();
    receiptCache=undefined;
    for(const r of localReads)r.abort();
    for(const r of lineReads.values())r.abort();
    tickets.clear();
    return false;
  }
  const tickets = approvals(async(n,q)=>{
    if(!authorized())return failure("当前页面不可使用研究服务");
    const result=await call(n,q,true);
    return authorized()?result:failure("研究权限已关闭");
  });
  const live = new Map<string, {controller:AbortController;conversation?:string;attempt?:string;explicit:boolean}>();
  const recovery=recoveryStore(checkpointDirectory);
  const waiting = new Map<string, (a: z.infer<typeof ack>) => void>();
  async function control(raw: unknown,readTeaching?:ReadTeaching,response?:ServerResponse) {
    if (!authorized()) throw Error("当前页面不可使用研究服务");
    const listing=recoverableTurns.safeParse(raw);
    if(listing.success)return recovery.list(listing.data.conversation,listing.data.config);
    const orphan=recoverableConversations.safeParse(raw);
    if(orphan.success)return recovery.list(undefined,orphan.data.config);
    const cancellation=cancelTurn.safeParse(raw);
    if(cancellation.success){
      const q=cancellation.data,r=live.get(q.turn);
      if(!r||r.conversation!==q.conversation||r.attempt!==q.attempt)throw Error("Turn is not active.");
      r.explicit=true;r.controller.abort();
      return {cancelled:true};
    }
    const q = action.parse(raw);
    switch (q.action) {
      case "revoke-access": {
        antecedents.clear(); anchors.clear();
        receiptCache=undefined;
        for(const entry of live.values()){
          if(entry.conversation!==q.conversation)continue;
          entry.explicit=true;
          entry.controller.abort();
        }
        lineReads.get(q.conversation)?.abort();
        tickets.supersede(q.conversation);
        recovery.revoke(q.conversation);
        return {revoked:true};
      }
      case "underbluff-read":
      case "underbluff-preview": {
        const id=q.scope.conversation!;
        if(lineReads.size>=4&&!lineReads.has(id))throw Error("已有研究正在读取，请稍后重试。");
        lineReads.get(id)?.abort();
        tickets.supersede(id);
        const c=new AbortController(),abort=()=>c.abort();
        lineReads.set(id,c);
        response?.once("close",abort);
        const check=()=>{
          c.signal.throwIfAborted();
          if(!authorized())throw Error("研究权限已关闭。");
        };
        const local:LocalView={focus:q.scope.focus,signal:c.signal,guardRead:check,
          show:async()=>{throw Error("本次研究只允许读数。");}};
        try{
          const line=await studyUnderbluff({...q,action:"underbluff-read"},async(name,input)=>{
            check();
            const result=await call(name,input,name==="node.inspect"||name==="capabilities.get",local);
            check();return result;
          });
          check();
          if(q.action==="underbluff-read")return line;
          const series=q.contrast?twoStreetPlan(line,q):undefined;
          const plan=series??pairedLinePlan(line,q);
          const result=await call("constraint.preview",plan,true,local);
          check();
          if(!result.ok)throw Object.assign(Error("预检未通过。"+result.message),{code:result.code,limitDetail:result.limitDetail});
          const card=series?tickets.prepareSensitivity(result.data,series,q.scope)
            :tickets.prepare("constraint.preview",result.data,q.scope);
          if(!card)throw Error("预算或原档不满足配对预检，请核对原档与资源。");
          if(hash(card.plan)!==hash(plan)){tickets.reject(card.id);throw Error("预检方案不一致，已停止。");}
          tickets.activate(card.id,q.scope);return card;
        }finally{
          response?.off("close",abort);
          if(lineReads.get(id)===c)lineReads.delete(id);
        }
      }
      case "replan": {
        return tickets.replan(q.id,q.plan,q.scope,async plan=>{
          const cap=await call("capabilities.get",{},true);
          if(!authorized()||!supportedPreview(cap,"solve.preview",plan))return failure("当前没有该求解能力。");
          const result=await call("solve.preview",plan,true);
          return authorized()?result:failure("研究权限已关闭");
        });
      }
      case "source-capabilities":
        return sourceCaps.parse({version:"coach-source/1",practice:!!readTeaching,range:"asksolver.range-snapshot/1"});
      case "source-read": {
        const preview=await readSource(q.source,readTeaching);
        if(!authorized())throw Error("研究权限已关闭。");
        return preview;
      }
      case "response-sheet": {
        const guard=()=>{if(response?.destroyed||!authorized())throw Error("研究权限已关闭。");};
        return readResponseSheet(q,async jobId=>{
          guard();
          const r=await call("job.get",{jobId},true);
          guard();
          if(!r.ok)throw Error("无法读取实验，请核对作业和来源。");
          return r.data;
        });
      }
      case "inspect-class":
      case "read-contributions": {
        const focus=q.action==="inspect-class"
          ? {studyId:q.studyId,path:q.path,seat:q.seat,panel:"strategy" as const}
          : q.focus;
        const {studyId,path,seat}=focus;
        const hand=q.action==="read-contributions"&&q.subject==="combo";
        const op=q.action==="inspect-class"?"range.analyze":hand?"combo.contributions":"range.report";
        const input=q.action==="inspect-class"?classQuery(q):hand
          ? {studyId,path,seat,combo:q.focus.combo}
          : {studyId,path,seat,includeContributions:true};
        const c=new AbortController(),abort=()=>c.abort();
        localReads.add(c);
        response?.once("close",abort);
        const guardRead=()=>{
          if(response?.destroyed)abort();
          c.signal.throwIfAborted();
          if(!authorized())throw Error("研究权限已关闭。");
        };
        try{
          guardRead();
          const result=await call(op,input,false,{focus,signal:c.signal,guardRead,
            show:async()=>{throw Error("这里只能核对原档读数。");}});
          guardRead();
          if(!result.ok){
            const code=numericReaderCode(result);
            const message=code&&numericReaderMessage(code,false,result.valueLimitDetail);
            if(code&&message)throw new MetricIssue(code.slice("NUMERIC_".length),message,result.valueLimitDetail);
            if(q.action==="inspect-class")throw Error(q.values?"无法读取此档的行动价值，请保留已核验的范围。":"无法读取原档组合，请核对来源和路径。");
            throw Error(result.message);
          }
          bindEvidence(op,input,result.data);
          if(q.action==="inspect-class")return checkClass(q,result.data);
          const data=z.record(z.string(),z.unknown()).parse(result.data);
          return verifyRequestedSheet(q,hand?data.result:data.contributions);
        }finally{
          response?.off("close",abort);
          localReads.delete(c);
        }
      }
      case "locate": {
        let command: Target | undefined;
        const result = await call("view.show", q.target, false, {
          focus: null,
          show: async (target) => {
            command = target;
            return {
              status: "prepared",
              panel: target.panel,
              seat: target.seat,
              ...(target.hand?{hand:target.hand}:{}), combo: target.combo,
            };
          },
        });
        if (!result.ok) throw Error(result.message);
        if(!authorized())throw Error("研究权限已关闭。");
        if(q.board){
          bindEvidence("view.show",q.target,result.data);
          const shown=z.object({board:physicalBoard}).parse(result.data);
          if(JSON.stringify(shown.board)!==JSON.stringify(q.board))throw Error("公共牌与原档不符，已阻止定位。");
        }
        if (!command) throw Error("未找到匹配的节点。");
        return { ...command, id: randomUUID() };
      }
      case "ack": {
        const accept = waiting.get(q.id);
        if (!accept) throw Error("展示命令已经失效");
        accept(q);
        return {};
      }
      case "reject":
        tickets.reject(q.id);
        return {};
      case "confirm":
        return tickets.confirm(q.id, q.acceptDecoded,q.scope);
      case "status":
        return tickets.status(q.jobId);
    }
  }
  async function ask(
    q: z.infer<typeof askAgent>,
    signal: AbortSignal,
    emit: (e: unknown) => void,
    latency: ReturnType<typeof turnLatency>,
    binding:ApprovalScope,
    lifecycle?:RecoveryTracker,
    attachment?:AttachedSource,
    readTeaching?:ReadTeaching,
    stageValue?:(v:SavedValue|undefined)=>void,
    stageSubject?:(v:Antecedent)=>void,
    stageAnchor?:(v:Anchor)=>void,
  ) {
    function check() {
      signal.throwIfAborted();
      if (!authorized()) throw Object.assign(Error("研究权限已关闭"),{code:"INFORMATION_RESTRICTED"});
    }
    check();
    // Validate the local endpoint pin before profile resolution or study reads.
    const small = smallModel(q.config);
    const experiment=small==="grounded" && process.env.ASKSOLVER_CODE_COACH==="2";
    const v2=experiment && !attachment && !q.resultJobId && !lifecycle?.recovery;
    let questionPosition:Position|undefined;
    const eligibleForPlan = !!(!small && !attachment && !q.resultJobId && !lifecycle?.recovery &&
      q.focus && q.config.researchMode==="verified" && q.config.provider!=="compatible" &&
      q.config.grant?.read!=="dialogue" && q.uiLocale!=="en" && q.config.maxToolRounds!==0);
    // The planner sees position metadata only. Don't classify the same
    // sentence a second time with the classic coaching path.
    let rules = eligibleForPlan ? researchPolicy("standard") : valuePolicy(q.question);
    let limitedOutput = hiddenValues(rules);
    let withoutHistory = noValueHistory(rules);
    let inlineReadings = true;
    let comparedHands: Set<string> | undefined;
    if(withoutHistory && !attachment) q={...q,history:[],memory:undefined,digest:undefined};
    if((attachment?.source.kind==="practice" || q.resultJobId) && limitedOutput)
      throw Error("此复盘包含价值回执，按本轮限制未读取。可单独打开策略节点查看频率。");
    let activitySeq = 0;
    const activity = (value: ResearchActivity) =>
      emit({
        type: "activity",
        turn: q.turn,
        seq: ++activitySeq,
        activity: value,
      });
    activity({ phase: "preparing" });
    let card: Proposal | undefined;
    const refs: string[] = [];
    const trace = evidenceTrace(q.turn);
    let distributionReceipt: unknown;
    const knowledgeRequest={...q,verifiedSolver:false};
    let knowledge = knowledgeContext(eligibleForPlan ? "" : q.question, knowledgeRequest);
    const charts = evidenceCards();
    const registry = presentationRegistry();
    if (q.config.profileId) {
      if (!resolveProfile) throw Error("本机不支持保存的凭据。");
      const endProfile = latency.begin("profile");
      try {
        const resolved=await resolveProfile(q.config);
        q = { ...q, config: {...resolved,grant:q.config.grant} };
        check();
        endProfile();
      } catch (error) {
        endProfile(signal.aborted ? "cancelled" : "error");
        throw error;
      }
    }
    const grant=q.config.grant??currentOnly;
    lifecycle?.resolved(q.config);
    let cloud=eligibleForPlan && q.config.researchMode==="verified" &&
      q.config.provider!=="compatible" && grant.read!=="dialogue";
    const budget = turnBudget(
      q.config,
      q.question,
      () => performance.now(),
      (text) => emit({ type: "progress", text }),
      q.fixedReasoning,
      !!small,
      eligibleForPlan,
    );
    lifecycle?.setBudget(budget.receipt());
    if(experiment && !v2)
      auditWorkflow({skip:attachment?"source":q.resultJobId?"job":"recovery"},budget);
    let layoutDecision: ResearchTrace["layoutDecision"];
    let endFinalize: ReturnType<typeof latency.begin> | undefined;
    const failedReads=new Map<string,string>();
    const snapshot = () => {
      if(budget.receipt().status==="partial")for(const code of failedReads.values())budget.noteMissing(code);
      for(const code of lifecycle?.missing??[])budget.noteMissing(code);
      endFinalize?.();
      lifecycle?.setBudget(budget.receipt());
      return {
        ...trace.snapshot(),
        budget: budget.receipt(),
        latency: latency.snapshot(),
        ...(layoutDecision ? { layoutDecision } : {}),
      };
    };
    // An explicitly attached source is independent of the active study.
    // Re-read at send time. Never persist a raw attachment, its model context
    // or a checkpoint that could be continued without the user's source.
    if(attachment){
      lifecycle?.markBlocked();
      if(q.focus||q.resultJobId||q.selection||q.digest||q.history.length||q.memory||!budget.localRead())
        throw Error("独立材料不能同时附带研究或旧对话。");
      const started=Date.now(),endRead=latency.begin("context");
      const fresh=await readSource(attachment.source,readTeaching);
      endRead();check();
      if(fresh.receipt!==attachment.receipt)throw Error("材料已变化，请重新预览后发送。");
      const en=q.uiLocale==="en";
      const {operation,evidence,anchor,summary}=explainSource(fresh,en);
      const receipt=traceEvent.parse({seq:1,operation,status:"ok",durationMs:Math.max(0,Date.now()-started),
        references:[],receiptSha256:fresh.receipt});
      const raw=await engine(q,evidence,async()=>failure("独立教学仅解释选中的材料。"),
        signal,undefined,budget,undefined,activity,
        // The source card is already visible. Verify model figures before display.
        undefined,
        latency,undefined,undefined,lifecycle,[],undefined,check);
      check();
      activity({phase:"verifying"});
      endFinalize=latency.begin("finalize");
      const clean=removeModelCitationLabels(extractPresentation(raw).answer);
      const unverified=extraFigures(clean,[evidence,summary,q.question]);
      const body=boundPublicAnswer(summary+"\n\n"+(unverified?
        (en?"The explanation included unverified figures. Showing the local evidence.":"讲解中出现材料外的数字，已保留本机依据。"):
        (en?"Model commentary\n":"模型讲解\n")+clean),en);
      if(body.truncated)budget.markIncomplete("public-text-limit");
      return {answer:body.text,context:anchor+"\n提问时 null\n结束位置 null",
        trace:{...snapshot(),events:[receipt]},...(unverified?{unverified:clean}:{})};
    }
    const endContext = latency.begin("context");
    let projectionAttempted = false;
    let latestCombo: string | undefined;
    let valueBasis: string | undefined;
    let range: string | undefined;
    let simple = true;
    let basis: unknown[] | undefined;
    let contributions: string | undefined;
    const verifiedDecisions = new Map<string,ReturnType<typeof evidenceIdentity>>();
    const decisionPots = new Map<string,number>();
    let displayedCurrent:{revision:string;result:ResearchReply}|undefined;
    let latestHand:unknown;
    let verifyingWorkflow=false;
    let workflowReceipt:{id:string;issuedRevision:string;proof:PresentationAck["target"];ack:PresentationAck}|undefined;
    const local: LocalView = {
      focus: q.focus,
      guardRead: check,
      signal,
      admitRead: () => budget.localRead(verifyingWorkflow),
      authorizationScopeSha256:lifecycle?.scope,
      workflowMetadata:cloud,
      revision: randomUUID(),
      show: async (target, path) => {
        check();
        const id = randomUUID();
        // A strategy-only ACK intentionally suppresses automatic values. When
        // this turn already verified the exact hand and evaluator, ask the UI
        // to render that proof and revalidate it after the ACK, just as for EV.
        const expected = target.proofTarget;
        if (expected?.panel === "strategy" && expected.combo && latestHand &&
          !lifecycle?.recovery && rules.ev.show && rules.eq.show &&
          rules.ev.access === "on-demand" && rules.eq.access === "on-demand" &&
          expected.identity.valueAvailability === "deferred") {
          const hand = latestHand as {combo?:string; actionEv?:unknown; eq?:number; ev?:number};
          const ready = evidenceIdentity(latestHand, expected.identity.seat);
          if (ready?.valueAvailability === "fixed-policy-ready" &&
            sameImmutable(ready, expected.identity) && keyOf(hand.combo) === keyOf(expected.combo) &&
            Number.isFinite(hand.ev) && Number.isFinite(hand.eq) && Array.isArray(hand.actionEv) &&
            hand.actionEv.length === ready.actions.length && hand.actionEv.every(Number.isFinite)) {
            target = { ...target, proofTarget: { ...expected, identity: ready } };
          }
        }
        const parsed=target.proofTarget?presentationTarget.safeParse(target.proofTarget):undefined;
        if(parsed&&!parsed.success)throw problem("EVIDENCE_MISMATCH","Invalid authenticated display target.");
        const proof=parsed?.data;
        if(proof&&(proof.identity.studyId!==target.study.slice(6)||JSON.stringify(proof.identity.path)!==JSON.stringify(path)||
          (proof.panel==="ev"&&proof.identity.actor!==target.seat)||proof.identity.seat!==target.seat||proof.panel!==target.panel||
          proof.hand!==target.hand||keyOf(proof.combo)!==keyOf(target.combo)||proof.querySha256!==undefined))
          throw problem("EVIDENCE_MISMATCH","Display command identity mismatch.");
        // Re-authentication for display must not silently substitute a different
        // archive context, action menu or encoding after the strategy read.
        if (proof) {
          const position = hash([proof.identity.studyId,path]);
          const prior = verifiedDecisions.get(position) ??
            (currentIdentity && hash([currentIdentity.studyId,currentIdentity.path])===position ? currentIdentity : undefined);
          if (prior && !sameImmutable({...prior,seat:proof.identity.seat},proof.identity))
            throw problem("EVIDENCE_MISMATCH","The research position changed before display.");
        }
        const issuedRevision=local.revision!;
        const endAck = latency.begin("displayAck", undefined, undefined, id);
        type DisplayResult={status:"accepted";focus:ResearchFocus;actual:z.infer<typeof presentationTarget>|null}|{status:"unavailable"|"stale"|"cancelled"};
        let published=false;
        function publish(status:PresentationAck["status"],actual:PresentationAck["actual"]=null){
          if(!proof||published)return;
          const ack=presentationAck.parse({version:harnessVersion,turn:q.turn,requestId:id,viewRevision:local.revision!,target:proof,status,actual});
          published=true;
          if(v2||cloud)workflowReceipt={id,issuedRevision,proof,ack};
          emit({type:"presentation-ack",ack});
        }
        const result = await new Promise<DisplayResult>((resolve) => {
          let settled=false;
          function end(value:DisplayResult) {
            if(settled)return;
            settled=true;
            waiting.delete(id);
            clearTimeout(timer);
            signal.removeEventListener("abort", abort);
            endAck(value.status==="accepted"?"ok":value.status==="cancelled"?"cancelled":"error");
            resolve(value);
          }
          const abort = () => end({status:"cancelled"});
          const timer = setTimeout(()=>end({status:"unavailable"}),Math.max(1,Math.min(18000,budget.remainingMs())));
          signal.addEventListener("abort", abort, { once: true });
          waiting.set(id, (a) => {
            // A late/foreign request must not consume the valid waiter.
            if (a.turn !== q.turn) throw Error("展示窗口不匹配");
            if(signal.aborted){end({status:"cancelled"});return;}
            if(!authorized()){end({status:"unavailable"});return;}
            const f = a.focus;
            if(!f){end({status:"unavailable"});return;}
            const matches=f.studyId===target.study.slice(6)&&f.panel===target.panel&&
              JSON.stringify(f.path)===JSON.stringify(path)&&
              (target.seat===undefined||f.seat===target.seat)&&
              (target.panel!=="composition"||target.combo||target.hand||(!f.combo&&!f.hand))&&
              (!target.hand||(f.hand===target.hand&&!f.combo))&&
              (!target.combo||keyOf(f.combo)===keyOf(target.combo));
            if(!matches){end({status:"stale"});return;}
            if(!proof){end({status:"accepted",focus:f,actual:null});return;}
            const actual=presentationTarget.safeParse(a.actual);
            if(!actual.success){end({status:a.actual==null?"unavailable":"stale"});return;}
            // Physical combo ordering is irrelevant; all source identity fields are exact.
            const physical=actual.data;
            if(proof.combo&&keyOf(physical.combo)===keyOf(proof.combo))physical.combo=proof.combo;
            if(JSON.stringify(physical)!==JSON.stringify(proof)){
              end({status:"stale"});return;
            }
            end({status:"accepted",focus:f,actual:physical});
          });
          if(signal.aborted){abort();return;}
          emit({ type: "display", command: { id, ...target } });
        });
        if(result.status!=="accepted"){
          publish(result.status);
          throw problem("VIEW_UNAVAILABLE","未收到指定研究视图的显示确认");
        }
        if(proof){
          // Renderer checked the loaded physical view. Re-read the source
          // after its ACK, never infer actual identity from the requested one.
          const verification=AbortSignal.any([signal,AbortSignal.timeout(Math.max(1,Math.min(3000,budget.remainingMs())))]);
          const nextRevision=randomUUID();
          function verifyGuard(){check();verification.throwIfAborted();}
          let stop:()=>void=()=>{};
          try{
            verifyGuard();
            const cancelled=new Promise<never>((_,reject)=>{
              stop=()=>reject(problem("VIEW_UNAVAILABLE","Display proof revalidation timed out or was cancelled."));
              verification.addEventListener("abort",stop,{once:true});
              if(verification.aborted)stop();
            });
            const fresh=await Promise.race([
              // This is the real post-display view.current read, including any
              // selected combo. Reuse that exact receipt in executeTool below.
              checkedCall("view.current",{},{...local,focus:result.focus,revision:nextRevision,signal:verification,guardRead:verifyGuard,
                verifyEvDisplay:proof.panel==="ev" || proof.panel==="strategy" && proof.identity.valueAvailability==="fixed-policy-ready" || proof.panel==="ranges" && proof.identity.valueAvailability==="archived-ready"}),
              cancelled,
            ]);
            verifyGuard();
            const i=fresh.ok?evidenceIdentity(fresh.data,proof.identity.seat):undefined;
            const actual=presentationTarget.safeParse({identity:i,panel:result.actual?.panel, ...(result.actual?.hand?{hand:result.actual.hand}:{}), ...(result.actual?.combo?{combo:result.actual.combo}:{})});
            if(!fresh.ok||!actual.success||JSON.stringify(actual.data)!==JSON.stringify(proof)||JSON.stringify(actual.data)!==JSON.stringify(result.actual)){
              publish(fresh.ok?"stale":"unavailable");
              throw problem("EVIDENCE_MISMATCH","Rendered position no longer matches the authenticated archive.");
            }
            local.focus=result.focus;
            local.revision=nextRevision;
            displayedCurrent={revision:nextRevision,result:fresh};
            publish("rendered",actual.data);
          }catch(error){
            publish(signal.aborted?"cancelled":"unavailable");
            throw error;
          }finally{verification.removeEventListener("abort",stop);}
        }else{
          check();
          local.focus = result.focus;
          local.revision = randomUUID();
        }
        return {
          status: "shown",
          panel: target.panel,
          seat: target.seat,
          ...(target.hand?{hand:target.hand}:{}), combo: target.combo,
        };
      },
    };
    // Bind the raw service receipt before using any data for an answer, chart,
    // preview, or follow-up query. The final enriched reply is checked again.
    async function checkedCallImpl(
      name: ResearchOperation,
      input: unknown,
      view:LocalView=local,
      audience:"model"|"desktop-preview"="model",
    ): Promise<ResearchReply> {
      view.guardRead?.();
      if(!researchOpAllowed(q,name,input))return failure("本轮未授权该读取或预检，请在教练权限中选择所需范围。");
      if (!budget.localRead(verifyingWorkflow))
        return {
          ok: false,
          code: "RESEARCH_BUDGET_EXHAUSTED",
          message: "本机读取或时间预算已到，请依据已获得的回执完成结论。",
        };
      activity({ phase: "local", operation: name });
      const result = await call(name, input, grant.plans||name==="job.get"||name==="job.list", view);
      view.guardRead?.();
      check();
      if (!result.ok) return result;
      const invalid = (): ResearchReply => ({
        ok: false,
        code: "EVIDENCE_MISMATCH",
        message: "研究回执与请求身份不符",
      });
      try {
        bindEvidence(name, input, result.data);
        if (small && q.focus && !q.resultJobId) {
          if (!questionPosition && name==="view.current") {
            questionPosition=position(result.data,rules,q.focus);
            if (!questionPosition) return invalid();
          } else if (questionPosition && ["node.inspect","range.report","combo.inspect","view.current"].includes(name)) {
            const here=questionPosition.id;
            const target=name==="view.current"?view.focus:input as {studyId?:string;path?:unknown};
            if (target?.studyId===here.studyId && JSON.stringify(target.path)===JSON.stringify(here.path)) {
              const fresh=position(result.data,rules);
              if(!fresh || !samePosition(questionPosition,fresh))return invalid();
            }
          }
        }
        if (
          z.object({ truncated: z.literal(true) }).safeParse(result.data)
            .success
        )
          return invalid();
        // Preview eligibility must check the host's actual submit support.
        // Only the local gate sees it. The model cannot submit any job.
        if(name==="capabilities.get"&&audience==="model"){
          const data=z.looseObject({operations:z.array(z.string())}).parse(result.data);
          return {ok:true,data:{...data,operations:data.operations.filter(n=>researchOpAllowed(q,n as ResearchOperation)),
            ...(grant.read==="current"&&!q.focus?{fixedPolicyEquity:undefined,reportCapabilities:undefined,readerScope:undefined}:{}),
            studyAccess:grant.read,requiresDesktopConfirmation:true}};
        }
        if (name === "view.current") {
          const { focus, revision } = z
            .object({
              focus: researchFocus,
              revision: z.uuid().optional(),
            })
            .parse(result.data);
          const expected = view.focus;
          if (
            !expected ||
            focus.studyId !== expected.studyId ||
            JSON.stringify(focus.path) !== JSON.stringify(expected.path) ||
            focus.seat !== expected.seat ||
            focus.panel !== expected.panel ||
            keyOf(focus.combo) !== keyOf(expected.combo) ||
            focus.hand !== expected.hand ||
            (revision !== undefined && revision !== view.revision)
          )
            return invalid();
        }
        if(name==="job.get"){
          const series=sensitivityJob(result.data);
          if(series){
            if(view.focus&&series.referenceStudyId!==view.focus.studyId)
              return {ok:false,code:"EVIDENCE_MISMATCH",message:"请回到两档对照的原研究。"};
            return {ok:true,data:{status:"succeeded",jobId:series.jobId,result:sensitivityEvidence.parse(series)}};
          }
          const paired=pairedJobBrief(result.data);
          if(paired&&view.focus&&paired.referenceStudyId!==view.focus.studyId)
            return {ok:false,code:"EVIDENCE_MISMATCH",message:"请回到配对实验的原研究，再讲解作业回执。"};
          if(paired)return {ok:true,data:{status:"succeeded",jobId:paired.jobId,result:paired}};
        }
        if(name==="solve.preview"||name==="constraint.preview"){
          const returned=z.object({plan:z.unknown()}).parse(result.data);
          if(!isDeepStrictEqual(operations[name].parse(input),returned.plan))return invalid();
        }
        if (name === "range.preview" || name === "solve.preview") {
          const expected = operations[name].parse(input).board;
          const summary =
            name === "solve.preview"
              ? z.object({ summary: z.unknown() }).parse(result.data).summary
              : result.data;
          const { board } = z
            .object({ board: z.string().array() })
            .parse(summary);
          if (board.length !== expected.length || !sameBoard(board, expected))
            return invalid();
        }
      } catch {
        return invalid();
      }
      return result;
    }
    // A display resolves named steps against authenticated parent menus. Nested
    // explanation used to walk every prefix again (quadratic local reads).
    // Cache only the three immutable menu fields, for this turn and archive.
    // Never cache a current view, permission, action EV or display ACK.
    const menus = new Map<string, { ok: true; data: { actor: number | null; kind: string; actions: string[] } }>();
    const menuKey = (node: { studyId: string; path: (string | number)[] }) =>
      JSON.stringify([node.studyId, node.path]);

    async function checkedCall(name: ResearchOperation, input: unknown, view:LocalView=local, audience:"model"|"desktop-preview"="model") {
      const end = latency.begin("local", name);
      try {
        const result = await checkedCallImpl(name, input,view,audience);
        if (name === "node.inspect" && result.ok && menus.size < 64) {
          const at = operations["node.inspect"].safeParse(input);
          const fields = menuFields.safeParse(result.data);
          if (at.success && fields.success) menus.set(menuKey(at.data), { ok: true, data: fields.data });
        }
        end(result.ok ? "ok" : "error");
        return result;
      } catch (error) {
        end(signal.aborted ? "cancelled" : "error");
        throw error;
      }
    }
    const initialStart = Date.now();
    const initialRevision = local.revision;
    const first =
      q.focus && !q.resultJobId ? await checkedCall("view.current", {}) : null;
    if (first)
      trace.record(
        "view.current",
        initialStart,
        first,
        first.ok ? bindEvidence("view.current", {}, first.data) : [],
        local.revision,
      );
    if (first && !first.ok){
      lifecycle?.markFailure(failureForTool(first.code));
      throw Object.assign(Error(first.message),{code:first.code});
    }
    let initialRef: ReturnType<RecoveryTracker["track"]>;
    if(first?.ok){
      // The authenticated question-time node is also a valid first menu.
      const initialMenu = menuFields.safeParse((first.data as {node?:unknown}).node);
      if (q.focus && initialMenu.success)
        menus.set(menuKey(q.focus), {ok:true, data:initialMenu.data});
      budget.verified("view.current");
      lifecycle?.setBudget(budget.receipt());
      lifecycle?.freeze(first.data,local.revision);
      initialRef=lifecycle?.track("view.current",{},first,trace.snapshot().events.at(-1)?.receiptSha256,local.revision);
    }
    let current = first?.data ?? null;
    if (current && q.selection) {
      const { node } = z
        .object({ node: z.object({ board: z.string().array() }) })
        .parse(current);
      if (
        (q.selection.board && !sameBoard(node.board, q.selection.board)) ||
        (q.selection.board && q.selection.board.length !== node.board.length) ||
        (q.selection.combo &&
          (keyOf(q.selection.combo) !== keyOf(q.focus?.combo) ||
            q.selection.seat !== q.focus?.seat))
      ) {
        // An explicit hypothetical hand must not inherit a different hand's EV or strategy.
        const { focus, node: study } = z
          .object({
            focus: researchFocus,
            node: z.object({
              board: z.string().array(),
              actions: z.string().array(),
              potBb: z.number(),
              actor: z.number().nullable(),
            }),
          })
          .parse(current);
        current = {
          workspaceOnly: { studyId: focus.studyId, path: focus.path, ...study },
          note: "工作台与本轮选牌不同，先核对节点，不得移用原组合的策略。",
        };
        local.focus = null;
        local.revision = randomUUID();
      }
    }
    check();
    function publishStep(step:ReturnType<typeof verifiedStep>){
      if(!step)return;
      if(!limitedOutput||!step.hand)return emit(step);
      const hand={...step.hand};
      if(!rules.ev.show){hand.ev=null;hand.actionEv=null;}
      if(!rules.eq.show)hand.eq=null;
      emit({...step,hand});
    }
    if (!cloud && lifecycle && local.focus && initialRef) {
      const step = verifiedStep(q.turn,lifecycle.id,local.focus,initialRef,current);
      publishStep(step);
    }
    knowledgeRequest.verifiedSolver=!!(first?.ok&&evidenceIdentity(current));
    cloud=cloud && !!(first?.ok && initialRevision && local.focus && evidenceIdentity(current));
    local.workflowMetadata=cloud;
    const researchSubject=v2||cloud?{kind:"none" as const}:resolveResearchSubject(q,current);
    let subjectVerified=false,subjectIncomplete=false;
    function classicRules() {
      rules=valuePolicy(q.question);
      limitedOutput=hiddenValues(rules);
      withoutHistory=noValueHistory(rules);
      if (withoutHistory) q={...q,history:[],memory:undefined,digest:undefined};
      knowledge=knowledgeContext(q.question,knowledgeRequest);
    }
    if(eligibleForPlan && !cloud) classicRules();
    let groupChecks=groupRequirements(cloud?"":q.question,rules);
    if(researchSubject.kind==="clarify"){
      lifecycle?.noteMissing(researchSubject.reason==="source-changed"?"REFERENCE_SCOPE_CHANGED":"REFERENCE_SUBJECT_UNRESOLVED");
      lifecycle?.markFailure(researchSubject.reason==="source-changed"?"stale-context":"tool-failure");
      lifecycle?.markBlocked(); // Same unchanged question cannot settle ambiguity.
      budget.markIncomplete();
      endContext(); endFinalize=latency.begin("finalize");
      activity({phase:"verifying"});
      return {answer:clarifySubject(researchSubject,q.uiLocale),context:["提问时 "+text(q.focus),"结束位置 "+text(local.focus)].join("\n"),trace:snapshot()};
    }
    const localAnswer =
      !v2 && !cloud && first?.ok && current && initialRevision && !limitedOutput && !budget.reason()
        ? localFactAnswer(q, current, initialRevision)
        : undefined;
    const missingAnswer = !v2 && !cloud ? unboundCurrentNode(q) : undefined;
    if (researchSubject.kind==="none"&&!lifecycle?.recovery&&(localAnswer || missingAnswer)) {
      endContext();
      endFinalize = latency.begin("finalize");
      activity({ phase: "verifying" });
      return {
        answer: (localAnswer ?? missingAnswer)!,
        context: [
          "提问时 " + text(q.focus), "结束位置 " + text(local.focus),
        ].join("\n"),
        trace: snapshot(),
      };
    }
    function classicTargets() {
      const currentValuePlan=currentNumericPlan(q,current);
      const stored=storedValueCheck(q,current);
      const direct=currentValuePlan??stored;
      return {
        currentValuePlan,stored,direct,directCombo:direct?.target.kind==="combo"?direct.target.combo:undefined,
        handConflict:unresolvedCurrentHand(q,current),
        coachStudy:coachReadIntent(q,current)?q.focus?.studyId:undefined,
        defense:defenseRequest(q,current),requestedValue:requestedNumeric(q.question),suitTargets:suitNavigation(q),
      };
    }
    let {currentValuePlan,stored,handConflict,direct,directCombo,coachStudy,defense,requestedValue,suitTargets}:
      Partial<ReturnType<typeof classicTargets>>=cloud?{}:classicTargets();
    const initialMatches = !handConflict &&
      (!directCombo || keyOf(directCombo) === keyOf(q.focus?.combo));
    const initialCharts = evidenceCards();
    let initialVerified: string | undefined;
    if (current && first?.ok && initialMatches) {
      const v = z
        .object({
          focus: researchFocus,
          node: z.unknown(),
          facts: z.object({
            combo: z.record(z.string(), z.unknown()).optional(),
          }),
        })
        .safeParse(current);
      if (v.success) {
        const { node, focus, facts } = v.data;
        if (facts.combo) {
          const selected = { node, seat: focus.seat, ...facts.combo };
          initialCharts.collect("combo.inspect", selected);
          initialVerified = comboMetrics(selected);
        } else initialCharts.collect("node.inspect", node);
        for (const chart of initialCharts.items)
          registry.bindVisual(chart, trace.snapshot().events[0]);
      }
    }
    const initialOffers = initialCharts.items
      .map(registry.offer)
      .filter(Boolean);
    if (current && initialOffers.length)
      current = {
        ...z.record(z.string(), z.unknown()).parse(current),
        presentationEvidence: initialOffers,
      };

    // Catalog discovery restores schemas, never expands this question’s authorized subject.
    const currentIdentity = evidenceIdentity(current);
    const currentPolicy=currentIdentity?.archiveKind==="policy-lossless-1";
    const origin=(current as {node?:{assessment?:unknown;harnessSourceQuality?:string;lockReference?:{sourcePolicySha256?:string}}}|null)?.node;
    const sessionKey = lifecycle && stageValue && currentPolicy && !withoutHistory
      ? hash([lifecycle.scope,q.focus,q.selection??null,currentIdentity,origin?.assessment??null,origin?.harnessSourceQuality??null,origin?.lockReference?.sourcePolicySha256??null]) : undefined;
    // Never inspect the saved receipt on a no-read turn, even to count a hit.
    if(!sessionKey||sessionKey!==receiptCache?.session)receiptCache=undefined;
    let verifiedEquity:number|undefined;
    const failedSupplements = new Set<string>();
    const reusedValues=new Set<string>();
    const expiredValueWaits=new Set<string>();
    const executeTool = async (
      name: ResearchOperation,
      input: unknown,
      scenario?: string,
      project: typeof charts.collect = () => undefined,
      settledRange?:ResearchReply,
      column?: "displayed-ev",
    ): Promise<ResearchReply> => {
      check();
      if (!Object.hasOwn(operations, name)) return failure("没有这项操作");
      if(lifecycle?.recovery&&(!readOperations.has(name)||name==="view.show"))
        return failure("Continuing a partial explanation only permits read-only evidence. Start a new request for a changed action or view.");
      const valid = operations[name].safeParse(input);
      if (!valid.success)
        return {
          ok: false,
          code: "INVALID_INPUT",
          message: "参数不符 " + valid.error.issues[0].path.join("."),
        };
      if (
        !readOperations.has(name) &&
        ![
          "solve.preview",
          "constraint.preview",
          "job.get",
          "job.list",
          "job.cancel",
        ].includes(name)
      )
        return failure("提交只能在桌面确认卡上完成");
      if(!researchOpAllowed(q,name,valid.data))return failure("请先授权该研究范围或预检。计算始终需要手动确认。");
      if(coachStudy){
        const scope=valid.data as {studyId?:string;otherStudyId?:string};
        if(["study.list","range.preview","solve.preview","constraint.preview","job.get","job.list","job.cancel"].includes(name)||
          local.focus?.studyId!==coachStudy||[scope.studyId,scope.otherStudyId].some(id=>id!==undefined&&id!==coachStudy))
          return failure("This current-node coaching request permits read-only evidence in the authenticated study; ask separately to change research scope.");
      }
      const valueInput=valid.data as {studyId?:string;path?:unknown;seat?:0|1;combo?:string;includeValues?:boolean;otherStudyId?:string;otherPath?:unknown};
      if(column && !(cloud && scenario==="workflow" && name==="combo.inspect" &&
        valueInput.includeValues===false && rules.ev.show && rules.ev.access==="on-demand" &&
        rules.eq.access==="none" && local.focus?.combo && local.revision===initialRevision &&
        valueInput.studyId===local.focus.studyId && hash(valueInput.path)===hash(local.focus.path) &&
        valueInput.seat===local.focus.seat && keyOf(valueInput.combo)===keyOf(local.focus.combo)))
        return failure("The selected action values are unavailable for this request.");
      const lane = valueLane(name,valid.data,currentPolicy);
      const partsRead=lane==="report";
      const numericRead=currentPolicy&&!!lane;
      const bothRanges = name === "range.equity" && !q.selection &&
        !!requestedValue?.needsEq && /双方|两边|两家|两方|咱俩|咱们俩|我俩|我们俩|我和对手|对手和我|both (?:players|ranges|seats|sides)|OOP.{0,12}IP|IP.{0,12}OOP/iu.test(q.question) &&
        operations["range.equity"].parse(valid.data).target.kind === "range";
      const crossComparison = name==="node.compare" && grant.read==="library" && comparisonIntent(q);
      const selected=cloud ? undefined : specifiedTarget(q);
      const selectedCombo=selected?.kind==="combo"?selected.combo:q.focus?.combo;
      const rule=lane==="eq"?rules.eq:rules.ev;
      // Resuming an interrupted turn must not silently start another
      // fixed-policy evaluation, including through a model retry.
      if(lifecycle?.recovery&&currentPolicy&&lane==="ev")
        return failure("Reopen the current strategy and request a new evaluation explicitly.");
      const existingOnly=rule.access==="existing";
      if(withoutHistory && (name==="job.get" || name==="job.list")) return failure("This answer excludes saved value reports.");
      if(name==="view.show" && (limitedOutput||rules.ev.access!=="on-demand"||rules.eq.access!=="on-demand"))
        return failure("This view may show additional values. Use read-only strategy evidence instead.");
      const inspected = verifiedDecisions.get(hash([valueInput.studyId??null,valueInput.path??null]));
      let numericIdentity = currentIdentity;
      // Even a strategy-only read can carry stored EV on older archives.
      // Check direct hand reads before rendering charts or caching a receipt.
      // Explicit comparisons, dealt lines and defense reads have separate scopes.
      const handRead = name === "combo.inspect" || name === "combo.contributions";
      const parentRead = name === "node.inspect" || name === "range.report";
      const verifiedAlternate=cloud && scenario==="workflow" && handRead &&
        currentIdentity && currentIdentity.actor===currentIdentity.seat &&
        local.revision===initialRevision && currentIdentity.studyId===valueInput.studyId &&
        currentIdentity.seat===valueInput.seat && hash(currentIdentity.path)===hash(valueInput.path) &&
        !!valueInput.combo && comparedHands?.has(keyOf(valueInput.combo)!);
      if (handConflict && !verifiedAlternate && (handRead || parentRead || (lane && !bothRanges && !crossComparison)))
        return failure("Clarify the physical hand and seat before requesting values.");
      if (handRead && stored?.gap === "NUMERIC_TARGET_BOARD_BLOCKED")
        return failure("The requested physical hand overlaps a board card.");
      if (handRead && valueInput.includeValues && stored?.gap === "NUMERIC_ACTION_MENU_UNAVAILABLE" &&
          stored.identity.actor === stored.identity.seat)
        return failure("The requested action or size is absent from this menu.");
      if (direct && (handRead || (stored && parentRead)) && !defense && !suitTargets) {
        const anchor = direct.identity;
        if (local.revision !== initialRevision || valueInput.studyId !== anchor.studyId ||
            hash(valueInput.path) !== hash(anchor.path) ||
            (valueInput.seat !== undefined && valueInput.seat !== anchor.seat) ||
            (handRead && !verifiedAlternate && directCombo && keyOf(valueInput.combo) !== keyOf(directCombo)))
          return failure("Use the requested physical hand at the current study, node and seat.");
      }
      if (directCombo && name === "node.inspect" && valueInput.includeValues &&
          !/范围|整体|全局|range|overall/iu.test(q.question))
        return failure("Read this combination for its EV, not the whole node.");
      if(lane){
        if(rule.access==="none" || (lane!=="eq"&&rules.eq.access==="none"))return failure("Do not read this metric, including saved values. Use checked frequencies.");
        if(q.resultJobId)return failure("Use only the attached receipt.");
        const explicitRunout = requestedValue?.metric==="ev" && !lifecycle?.recovery &&
          local.revision===initialRevision && selected?.kind==="combo" &&
          (name==="combo.inspect"||name==="combo.contributions"||
            (name==="view.show" && (valueInput as {panel?:string}).panel==="ev")) &&
          requestedValueLine(q.question,currentIdentity,
            inspected,
            valueInput.combo,selected.combo,valueInput.seat);
        const defenseRead = scenario==="resolved-combo-line" && name==="combo.inspect" &&
          !lifecycle?.recovery && local.revision===initialRevision && valueInput.seat===0 &&
          valueInput.includeValues && inspected && dealtDefense(q,currentIdentity,inspected,valueInput.combo,path=>{
            const key=hash([inspected.studyId,path]);
            return {id:verifiedDecisions.get(key), pot:decisionPots.get(key)};
          }) || scenario==="defense-line" && name==="combo.inspect" &&
          valueInput.includeValues && defense?.allowValues && !lifecycle?.recovery &&
          local.revision===initialRevision && valueInput.seat===currentIdentity?.seat &&
          keyOf(valueInput.combo)===keyOf(defense.combo) && inspected &&
          (inspected.archiveKind==="policy-lossless-1" && ["deferred","fixed-policy-ready"].includes(inspected.valueAvailability) ||
           inspected.archiveKind==="legacy-valued" && ["stored-deferred","archived-ready"].includes(inspected.valueAvailability)) &&
          verifiedDefense(currentIdentity,verifiedDecisions.get(hash([inspected.studyId,inspected.path.slice(0,-1)])),inspected,defense.bet);
        if(explicitRunout || defenseRead)numericIdentity=inspected;
        if(!explicitRunout&&!defenseRead&&name!=="range.lineage"&&!(name==="view.show"&&(valueInput as {panel?:string}).panel==="report")&&!crossComparison&&(currentPolicy||currentIdentity?.valueAvailability==="stored-deferred"||!requestedValue)){
          if(!currentIdentity||local.revision!==initialRevision||!local.focus||local.focus.studyId!==valueInput.studyId||
            hash(local.focus.path)!==hash(valueInput.path)||(valueInput.seat!==undefined&&valueInput.seat!==local.focus.seat&&!bothRanges)||
            (name==="node.compare"&&(valueInput.otherStudyId!==local.focus.studyId||hash(valueInput.otherPath)!==hash(local.focus.path)))||
            (name==="node.inspect"&&currentIdentity.actor!==local.focus.seat))
            return failure("Use this authenticated study, physical node and seat for supplementary values.");
          if(currentValuePlan?.boardBlocked||currentValuePlan?.menuMissing)
            return failure("The specified physical target or action comparison is impossible in this node.");
          const hand=valueInput.combo;
          const permitted = suitTargets && (name==="combo.inspect" || name==="view.show")
            ? name==="view.show" ? [suitTargets.primary] : suitTargets.combos
            : currentValuePlan?.target.kind==="combos" && name==="combo.inspect"
              ? currentValuePlan.target.combos
              : selectedCombo ? [keyOf(selectedCombo)!] : undefined;
          if(hand && ((!verifiedAlternate&&permitted&&!permitted.includes(keyOf(hand)!))||hand.match(/../g)?.some(c=>currentIdentity.board.includes(c))))
            return failure("Use the selected compatible physical hand.");
          if(!cloud && !requestedValue && selectedCombo && !hand && name!=="range.equity" && name!=="view.show")
            return failure("Read the selected physical combo before substituting a wider range.");
          if(!cloud && !requestedValue && ((local.focus.seat===0?/\bIP\b/i:/\bOOP\b/i).test(q.question)))
            return failure("The question and the displayed seat differ. Clarify the seat.");
        }
        if(stored && !verifiedAlternate && valueInput.includeValues && name==="combo.inspect" && stored.target.kind==="combo"&&keyOf(valueInput.combo)!==keyOf(stored.target.combo))
          return failure("Read the requested archived hand at this node and seat.");
      }
      const existingArchive = currentIdentity?.valueAvailability==="stored-deferred" &&
        ["combo.inspect","node.inspect","range.report"].includes(name)&&!partsRead;
      const requireSaved = !!lane && (existingOnly||lane!=="eq"&&rules.eq.access==="existing") && !existingArchive;
      const receiptKey = numericIdentity===currentIdentity && name==="combo.inspect" && valueInput.includeValues && sessionKey && currentPolicy
        ? hash([sessionKey,valid.data]) : undefined;
      const saved=(requireSaved || scenario==="workflow") && receiptKey && receiptCache?.key===receiptKey && receiptCache.expires>Date.now()?receiptCache:undefined;
      const useSaved=!!saved;
      if(requireSaved && !saved){
        // A cache-only miss does not mean the live grant was revoked.
        if(scenario==="workflow")return {ok:false,code:"NO_VERIFIED_VALUE_CACHE",message:"No matching value was cached. No computation started."};
        return failure("No verified existing value for this selection. Do not compute or retry; answer with available frequencies.");
      }
      if(name==="range.equity"&&q.selection){const eq=operations["range.equity"].parse(valid.data);if(eq.seat!==q.selection.seat||q.selection.combo&&(eq.target.kind!=="combo"||keyOf(eq.target.combo)!==keyOf(q.selection.combo)))return failure("Reached equity must use the explicitly selected physical target.");}
      if(name==="action.response"){
        const qAction=operations["action.response"].parse(valid.data);
        if(!local.focus||qAction.studyId!==local.focus.studyId||hash(qAction.path)!==hash(local.focus.path))return failure("Action-response evidence is restricted to the authenticated current parent.");
        if(q.selection&&qAction.seat!==q.selection.seat)return failure("Action-response must use the explicitly selected seat.");
        if(q.selection?.combo&&(qAction.target.kind!=="combo"||keyOf(qAction.target.combo)!==keyOf(q.selection.combo)||qAction.seat!==q.selection.seat))return failure("Action-response must use the explicitly selected physical hand and seat.");
      }
      if (scenario==="prior-bettor") {
        const last=currentIdentity?.path.at(-1);
        if (name!=="range.analyze" || valueInput.includeValues || lifecycle?.recovery ||
            !currentIdentity || !inspected || !local.focus || local.revision!==initialRevision ||
            local.focus.studyId!==currentIdentity.studyId || hash(local.focus.path)!==hash(currentIdentity.path) ||
            typeof last!=="number" || !currentIdentity.actions.includes("call") ||
            currentIdentity.actor!==currentIdentity.seat || currentIdentity.actor===inspected.actor ||
            inspected.actor!==valueInput.seat || inspected.seat!==valueInput.seat ||
            inspected.studyId!==currentIdentity.studyId || inspected.contextId!==currentIdentity.contextId ||
            inspected.gameId!==currentIdentity.gameId || hash(inspected.board)!==hash(currentIdentity.board) ||
            hash(inspected.path)!==hash(currentIdentity.path.slice(0,-1)) ||
            !/^(?:bet|raise)-to:/.test(inspected.actions[last]??""))
          return failure("Only the verified immediately preceding bet can be inspected.");
      } else if(!cloud && (String(name)==="range.analyze"||String(name)==="range.contrast")&&local.focus&&
        /(?:这里|当前|这个节点|这手|this node|here|current)/i.test(q.question)&&
        !/(?:另一|其它|其他节点|切换|换到|different node|another node|switch)/i.test(q.question)){
        const group=valid.data as {studyId?:string;path?:unknown;seat?:0|1};
        if(group.studyId!==local.focus.studyId||hash(group.path)!==hash(local.focus.path)||
          (group.seat!==local.focus.seat&&!/(?:对手|opponent|villain)/i.test(q.question)))
          return failure("The current range comparison must use the authenticated study, path and requested seat.");
      }
      if (
        q.selection &&
        [
          "view.show",
          "combo.inspect",
          "combo.contributions",
          "range.preview",
          "solve.preview",
          "chance.report",
          "range.report",
          "range.analyze",
          "range.contrast",
          "range.lineage",
          "action.response",
          "constraint.preview",
        ].includes(name)
      ) {
        if(name==="range.lineage" && q.selection.combo){
          const l=operations["range.lineage"].parse(valid.data);
          if(l.target.kind!=="combo"||keyOf(l.target.combo)!==keyOf(q.selection.combo)||l.seat!==q.selection.seat)
            return failure("追溯须使用本轮指定的实体手牌和席位。");
        }
        if(String(name)==="range.analyze"||String(name)==="range.contrast"){
          const group=valid.data as {seat?:0|1};
          if(group.seat!==q.selection.seat)return failure("Use the explicitly selected seat for this range comparison.");
          if(q.selection.combo&&(cloud||!/(群|范围|所有|哪些|同类|对比|比较|前门|后门|range|group|compare|frontdoor|backdoor)/i.test(q.question)))
            return failure("An explicitly selected combo cannot be replaced by a broader range without clarification.");
        }
        const issue = selectionError(q.selection, name, valid.data);
        if (issue) return failure(issue);
        if (
          q.selection.board &&
          name !== "range.preview" &&
          name !== "solve.preview"
        ) {
          const node = await checkedCall(
            "node.inspect",
            operations["node.inspect"].strip().parse({...valid.data,includeValues:false}),
          );
          if (!node.ok) return node;
          const board = z
            .object({ board: z.string().array() })
            .parse(node.data).board;
          if (
            !sameBoard(board, q.selection.board) ||
            q.selection.combo?.match(/../g)?.some((c) => board.includes(c))
          )
            return failure("目标节点与用户指定的公共牌或手牌不相容。");
          check();
        }
      }
      emit({ type: "progress", text: name });
      const preview = name === "solve.preview" || name === "constraint.preview";
      if (preview || name === "job.cancel") {
        if (card) tickets.reject(card.id);
        card = undefined;
      }
      if(preview){
        if(name==="constraint.preview"){
          const lock=operations[name].parse(input);
          if(local.focus ? lock.studyId!==local.focus.studyId : !q.question.includes(lock.studyId))
            return failure("请先打开需要锁定的原研究并重新预检。");
        }
        const caps=await checkedCall("capabilities.get",{},local,"desktop-preview");
        if(!supportedPreview(caps,name,input))return failure("当前未开放该项计算，请保留只读证据。");
        if(name==="constraint.preview"){
          const {studyId,path,paired}=operations[name].parse(input);
          if(paired){
            const target=await checkedCall("node.inspect",{studyId,path});
            if(!target.ok)return target;
            const verified=z.object({actor:z.literal(paired.actor),actions:z.string().array(),lockReference:z.object({
              paired:z.literal(paired.version),sourcePolicySha256:z.literal(paired.policySha256)
            })}).safeParse(target.data);
            if(!verified.success||!isDeepStrictEqual(verified.data.actions,paired.actions))
              return failure("原档未开放配对实验或行动菜单已变化，请重新核对。");
          }
        }
      }
      if (name === "job.cancel") {
        try {
          activity({ phase: "local", operation: name });
          card = await tickets.cancel(
            operations["job.cancel"].parse(input).jobId,binding,
          );
          check();
          return {
            ok: true,
            data: { pendingUserConfirmation: true, cancelled: false },
          };
        } catch (err) {
          return failure(safe(err));
        }
      }
      // Joining the existing reader's shared in-flight value queue is a
      // bounded subscription, not a new solver job. Timeout detaches only
      // this subscriber; an independent UI waiter continues. No hidden retry.
      const isWait=numericRead&&!useSaved&&name!=="range.lineage";
      const waitKey=hash({studyId:valueInput.studyId,path:valueInput.path,seat:valueInput.seat??local.focus?.seat,metric:partsRead?"contributions":name==="range.equity"?"equity":"ev"});
      if(isWait&&expiredValueWaits.has(waitKey))return {ok:false,code:"POLICY_VALUE_WAIT_EXPIRED",message:"Earlier shared value subscription ended; no duplicate retry in this turn."};
      const deadline=isWait?AbortSignal.timeout(Math.max(1,Math.min(requestedValue || scenario==="workflow"?8000:1800,Math.floor(budget.remainingMs()/3)))):undefined;
      const boundedView=deadline||bothRanges?{...local,signal:deadline?AbortSignal.any([signal,deadline]):signal,compareSeatRanges:bothRanges}:local;
      const readView:LocalView = column ? {...boundedView,displayedEvOnly:true} :
        cloud && scenario==="workflow" && name==="action.response" ? {...boundedView,removalProof:true} : boundedView;
      let result=saved?structuredClone(saved.result):settledRange??await checkedCall(name,valid.data,readView);
      check();
      if(useSaved){
        budget.reused();
        reusedValues.add(hash(valid.data));
      }
      // Validate before collecting visuals or publishing the receipt, including
      // archived values and a strategy-only fallback after a failed evaluation.
      if (result.ok && stored && name === "combo.inspect" && !defense && !suitTargets) {
        const id = evidenceIdentity(result.data, valueInput.seat);
        const node = (result.data as {node?:unknown}).node;
        if (!id || !sameImmutable(stored.identity, id) ||
            (id.archiveKind === "policy-explicit-river-window/1" &&
              (valueInput.includeValues || id.valueAvailability === "fixed-policy-ready") &&
              !verifiedWindowValues(id,node)))
          return {ok:false,code:"EVIDENCE_MISMATCH",message:"The current hand or evaluation receipt changed."};
      }
      if(result.ok && scenario==="defense-line" && name==="combo.inspect"){
        const id=evidenceIdentity(result.data,valueInput.seat);
        if(!inspected || !id || !sameImmutable(inspected,id))
          return {ok:false,code:"EVIDENCE_MISMATCH",message:"The inspected defense decision changed."};
      }
      if(result.ok && name==="combo.inspect" && valueInput.includeValues && numericIdentity && currentPolicy){
        // Supplementary and requested values must identify the same physical
        // policy, actor, hand and evaluator as a direct numeric answer.
        const data=result.data as {node?:typeof origin};
        const proof=numericProof({metric:"ev",identity:numericIdentity,needsActions:numericIdentity.actor===numericIdentity.seat,
          needsEq:false,needsComparison:false,menuMissing:false,boardBlocked:false,target:{kind:"combo",combo:valueInput.combo!},
          request:{name,input:valid.data}},result);
        if(proof.code==="NUMERIC_IDENTITY_UNVERIFIED"||origin?.lockReference?.sourcePolicySha256!==data.node?.lockReference?.sourcePolicySha256||
          hash(origin?.assessment??null)!==hash(data.node?.assessment??null)||origin?.harnessSourceQuality!==data.node?.harnessSourceQuality)
          result={ok:false,code:"EVIDENCE_MISMATCH",message:"The hand, evaluator, quality or strategy basis changed."};
        else if(!requestedValue&&proof.code)
          result={ok:false,code:"POLICY_VALUE_UNAVAILABLE",message:"No compatible mass or verified action value. Use the authenticated frequencies if available."};
        else if(!proof.code&&receiptKey&&sessionKey&&!useSaved&&Buffer.byteLength(JSON.stringify(result))<=128*1024)
          stageValue?.({key:receiptKey,session:sessionKey,expires:Date.now()+180000,result:structuredClone(result)});
      }
      if(result.ok && lane==="ev" && currentPolicy && !requestedValue && name!=="node.compare"){
        const id=evidenceIdentity(result.data);
        if(!id||!numericIdentity||!sameImmutable(numericIdentity,id)||id.valueAvailability!=="fixed-policy-ready")
          result={ok:false,code:"EVIDENCE_MISMATCH",message:"Supplementary value does not match the current strategy."};
      }
      let sheetChart: unknown;
      if (result.ok && name==="combo.contributions" && latestHand) {
        // A policy sheet can be read from a deferred node. Check it against
        // the separately materialized hand before publishing any chart.
        const prior = evidenceIdentity(latestHand);
        const row = latestHand as {combo?:string;strategy?:unknown;ev?:number|null;eq?:number|null;actionEv?:(number|null)[]|null};
        if (prior && prior.studyId===valueInput.studyId && prior.seat===valueInput.seat &&
            hash(prior.path)===hash(valueInput.path) && keyOf(row.combo)===keyOf(valueInput.combo)) {
          const actual = evidenceIdentity(result.data);
          const sheet = (result.data as {result:{nodeEv:number;weights:number[]}}).result;
          if (!actual || !sameImmutable(prior,actual) || !isDeepStrictEqual(row.strategy,sheet.weights) ||
              row.ev!=null && !closeReportEv(row.ev,sheet.nodeEv))
            result={ok:false,code:"EVIDENCE_MISMATCH",message:"The contribution sheet disagrees with the verified hand."};
          else if (row.ev != null && prior.valueAvailability === "fixed-policy-ready" &&
                   actual.valueAvailability === "deferred") {
            // A strategy-only report omits values. Reuse the separately verified
            // same-turn row for display only, leaving both source receipts intact.
            const read = result.data as {combo?:string; eq?:number|null; actionEv?:unknown};
            if (keyOf(read.combo) === keyOf(row.combo))
              sheetChart = { ...read, actionEv: read.actionEv ?? row.actionEv, eq: read.eq ?? row.eq };
          }
        }
      }
      if(deadline?.aborted&&!result.ok){expiredValueWaits.add(waitKey);result={ok:false,code:"POLICY_VALUE_WAIT_EXPIRED",message:"This answer stopped waiting for the shared fixed-policy evaluator; another UI subscriber may continue. No value was returned."};}

      if (result.ok) {
        if (name !== "node.inspect" || q.resultJobId || !q.selection)
          project(name, result.data);
        if (name === "range.preview") {
          if (range) simple = false;
          range = rangeMetrics(result.data);
          const request = operations["range.preview"].parse(valid.data);
          if (
            range &&
            (request.ranges.kind === "threeBetBands" ||
              request.ranges.kind === "threeBet")
          ) {
            basis = [q.question, request, result.data, range];
            range += "\n" + rangeAssumptions(request.ranges, grant, q.uiLocale === "en");
            return {
              ok: true,
              data: {
                ...z.record(z.string(), z.unknown()).parse(result.data),
                verified: range,
                note: "产品将自动呈现以上完整表格。回复只解释假设、可靠性和局限，不抄写数字，不做心算，不添加示例数值。",
              },
            };
          }
        } else if (
          ![
            "capabilities.get",
            "view.current",
            "theory.lookup",
            "theory.search",
          ].includes(name)
        )
          simple = false;
        if (name === "solve.preview")
          range = rangeMetrics(
            z.object({ summary: z.unknown() }).parse(result.data).summary,
          );
        if (name === "combo.contributions") {
          const { result: parts } = z
            .object({ result: z.unknown() })
            .parse(result.data);
          contributions = comboMetrics(result.data, parts);
          project("combo.inspect", sheetChart ?? result.data, parts);
          refs.push(name + " " + text(valid.data));
          return {
            ok: true,
            data: {
              ...z.record(z.string(), z.unknown()).parse(result.data),
              verified: contributions,
              note: "核对栏会直接显示以上数字。showdown 包括摊牌输赢，不能推断胜率。与界面按投入方式分的六类口径不同。请只解释，不重列数字。",
            },
          };
        }
        if (
          name === "node.inspect" ||
          name === "view.show" ||
          name === "combo.inspect"
        ) {
          const at = operations["node.inspect"].strip().parse(input);
          const interpreted = await resolveLine(
            at.studyId,
            at.path,
            async (q) => {
              check();
              return menus.get(menuKey(q)) ?? checkedCall("node.inspect", q);
            },
          );
          if (!interpreted.ok) return interpreted;
          const confirmedLine = interpreted.line;
          if (name === "view.show") {
            const here=displayedCurrent?.revision===local.revision
              ?displayedCurrent!.result:await checkedCall("view.current",{});
            displayedCurrent=undefined;
            if (!here.ok) return here;
            emit({
              type: "progress",
              text: (
                "已展示 · " +
                (confirmedLine.join(" → ") || "根节点") +
                " " +
                (local.focus?.combo ?? "")
              ).slice(0, 100),
            });
            refs.push(
              "已展示 " + text(local.focus) + " " + confirmedLine.join(" "),
            );
            return {
              ok: true,
              data: {
                ...z.record(z.string(), z.unknown()).parse(result.data),
                confirmedLine,
                screen: here.data,
              },
            };
          }
          if (name === "combo.inspect") {
            refs.push(name + " " + text(valid.data));
            valueBasis=undefined;
            latestCombo = comboMetrics(result.data);
            if(latestCombo&&valueInput.includeValues&&currentPolicy){
              const en=q.uiLocale==="en";
              const quality=origin?.assessment as {audited?:boolean;scoreSource?:string;targetMet?:boolean|null}|undefined;
              const note=origin?.harnessSourceQuality==="not-evaluated"
                ? en?"GPU checkpoint has no global evaluation.":"GPU 检查点未做全局评估。"
                : !quality?.audited||quality.scoreSource==="training"||quality.targetMet==null
                  ? en?"Global convergence unverified.":"全局收敛情况未核验。"
                  : quality.targetMet?"":en?"Global target not met.":"全局目标未达标。";
              valueBasis=(en?"Fixed policy. ":"固定策略求值。")+note;
              latestCombo+="\n"+valueBasis;
            }
          }
          return {
            ok: true,
            data: {
              ...z.record(z.string(), z.unknown()).parse(result.data),
              confirmedLine,
              ...(name === "combo.inspect" ? { verified: latestCombo } : {}),
            },
          };
        }
        if (preview) {
          card = tickets.prepare(name, result.data,binding);
          if (card && scenario) card.scenario = scenario;
          const data = z
            .object({ intentId: z.string(), previewId: z.string() })
            .passthrough()
            .parse(result.data);
          const { intentId, previewId, ...rest } = data;
          void intentId;
          void previewId;
          return {
            ok: true,
            data: {
              ...rest,
              pendingUserConfirmation: !!card,
              submitted: false,
            },
          };
        }
        if (name === "job.get" || name === "node.compare")
          refs.push(name + " " + text(valid.data));
      }
      if (result.ok && name === "node.compare")
        return {
          ok: true,
          data: {
            ...z.record(z.string(), z.unknown()).parse(result.data),
            verified: compareMetrics(result.data),
          },
        };
      return result;
    };
    async function execute(
      name: ResearchOperation,
      input: unknown,
      scenario?: string,
      settled?:{started:number;range:ResearchReply},
      column?: "displayed-ev",
    ): Promise<ResearchReply> {
      const started = settled?.started??Date.now();
      // Persist and check the effective input, including on recovery. An
      // omitted compare flag would otherwise bypass the value-read checks.
      if (name === "node.compare") {
        const request = operations[name].safeParse(input);
        if (request.success && request.data.includeValues === undefined)
          input = { ...request.data, includeValues: !q.resultJobId && rules.ev.access==="on-demand" && rules.eq.access==="on-demand" && requestedValue?.metric === "ev" };
      }
      if (
        [
          "node.inspect",
          "combo.inspect",
          "combo.contributions",
          "range.report",
          "range.analyze",
          "range.contrast",
          "chance.report",
          "range.preview",
          "solve.preview",
          "view.show",
        ].includes(name) && !(small && (scenario==="local-coach"||scenario==="code-coach") && name==="range.report")
      )
        projectionAttempted = true;
      const projected: Parameters<typeof charts.collect>[] = [];
      const prior = {
        valueBasis,
        latestCombo,
        contributions,
        range,
        simple,
        basis,
        refs: refs.length,
        card,
      };
      let result = await executeTool(name, input, scenario, (...args) => {
        projected.push(args);
      },settled?.range,column);
      if(result.ok && name==="view.show"){
        stageValue?.(undefined);
        receiptCache=undefined;
        if(card){tickets.reject(card.id);card=undefined;}
        binding.focus=local.focus;
      }
      let references: ReturnType<typeof bindEvidence> = [];
      if (result.ok) {
        try {
          references = bindEvidence(name, input, result.data);
        } catch {
          result = {
            ok: false,
            code: "EVIDENCE_MISMATCH",
            message: "研究回执与请求身份不符",
          };
        }
      }
      if(result.ok && name==="node.inspect" && verifiedDecisions.size<64){
        const node=evidenceIdentity(result.data);
        if(node?.kind==="decision"){
          const key=hash([node.studyId,node.path]);
          verifiedDecisions.set(key,node);
          const pot=(result.data as {potBb?:number}).potBb;
          if(typeof pot==="number" && Number.isFinite(pot) && pot>0)decisionPots.set(key,pot);
          else decisionPots.delete(key);
        }
      }
      if(readOperations.has(name)){
        const key=readCoverageKey(name,input);
        if(result.ok) {
          failedReads.delete(key);
          if(failedReads.size && name==="combo.inspect" && (result.data as {strategy?:unknown}).strategy)
            failedReads.delete(readCoverageKey(name,input,true));
          failedSupplements.delete(key);
        } else {
          if(failedReads.size<32)failedReads.set(key,result.code);
          if(!requestedValue&&input&&valueLane(name,input,currentPolicy))failedSupplements.add(key);
        }
      }
      if (name === "theory.lookup" || name === "theory.search")
        knowledge.collect(result);
      const revision = references.some(
        (r) =>
          r.studyId === local.focus?.studyId &&
          JSON.stringify(r.path) === JSON.stringify(local.focus.path) &&
          (r.seat === undefined || r.seat === local.focus.seat) &&
          (r.combo === undefined ||
            keyOf(r.combo) === keyOf(local.focus.combo)),
      )
        ? local.revision
        : undefined;
      const recorded = trace.record(
        name,
        started,
        result,
        references,
        revision,
      );
      // Never publish a chart for an error or an unrecorded/truncated trace
      // event. Existing valid cards remain untouched.
      if (!recorded) budget.traceOmitted();
      if(recorded&&result.ok&&researchSubject.kind==="resolved"&&(name==="range.analyze"||name==="range.contrast")){
        const claim=subjectEvidence(researchSubject,result.data);
        if(claim.verified){subjectVerified=true;subjectIncomplete=subjectIncomplete||claim.incomplete;}
      }
      if(recorded&&lifecycle){
        lifecycle.setBudget(budget.receipt());
        const ref=lifecycle.track(name,input,result,trace.snapshot().events.at(-1)?.receiptSha256,revision,reusedValues.has(hash(input))?"verified-reuse":"authenticated");
        // A code-coach supplement still needs a quality and row check.
        // Do not flash unchecked values in a transient step.
        if (result.ok && ref && local.focus && scenario !== "code-coach" && scenario !== "workflow") {
          const step=verifiedStep(q.turn,lifecycle.id,local.focus,ref,result.data);
          publishStep(step);
        }
        if(!limitedOutput&&result.ok&&(name==="range.analyze"||name==="range.contrast")){
          const event=coachEvidenceEvent.safeParse({type:"coach-evidence",turn:q.turn,ref,data:result.data});
          if(!event.success){
            lifecycle.markFailure("stale-context");lifecycle.noteMissing("EVIDENCE_MISMATCH");lifecycle.markBlocked();
            return {ok:false,code:"EVIDENCE_MISMATCH",message:"Range presentation evidence could not be bound to its actual receipt."};
          }
          groupChecks.observe(event.data);
          emit(event.data);
        }
        if(!result.ok&&["revoked","stale-context"].includes(failureForTool(result.code)))lifecycle.markBlocked();
        if(card&&(name==="solve.preview"||name==="constraint.preview"||name==="job.cancel"))lifecycle.markSideEffect(randomUUID());
      }
      if (recorded && result.ok) {
        if (name === "range.equity" && !limitedOutput && (cloud ? inlineReadings : !noChart(q.question))) {
          const eq = equityResult.safeParse(result.data).data;
          if (eq?.distribution && eq.query.target.kind === "range") distributionReceipt = result.data;
        }
        if(name==="combo.inspect")latestHand=result.data;
        if(name==="range.equity" && currentValuePlan?.metric==="equity" && !numericProof(currentValuePlan,result).code){
          const r=equityResult.safeParse(result.data);
          if(r.success&&r.data.equity.state==="ready")verifiedEquity=r.data.equity.value;
        }
        const event = trace.snapshot().events.at(-1);
        const previous = new Set(charts.items);
        for (const args of projected) charts.collect(...args);
        const offers = charts.items
          .filter((v) => !previous.has(v))
          .map((v) => registry.bindVisual(v, event))
          .filter(Boolean);
        if (name === "theory.lookup" || name === "theory.search")
          registry.bindKnowledge(result.data, event);
        if (offers.length)
          result = {
            ok: true,
            data: {
              ...z.record(z.string(), z.unknown()).parse(result.data),
              presentationEvidence: offers,
            },
          };
      } else {
        ({ latestCombo, valueBasis, contributions, range, simple, basis } = prior);
        refs.length = prior.refs;
        if (card && card.id !== prior.card?.id) {
          tickets.reject(card.id);
          card = undefined;
        }
      }
      return !recorded && result.ok
        ? {
            ok: false,
            code: "EVIDENCE_LIMIT",
            message: "本轮证据记录已满，请分步研究。",
          }
        : result;
    }
    // Only immutable strategy reads for the exact same node can overlap.
    // Reconstruct targets locally. The engine cannot supply an extra seat,
    // a new position, an EV request, or a synthetic receipt for this path.
    async function readBothRanges():Promise<ResearchReply[]> {
      const targets=bothRangePlan(q,current);
      if(!targets||!lifecycle||lifecycle.recovery||!currentIdentity||
        researchSubject.kind!=="none"||local.revision!==initialRevision)return [];
      const pending=targets.map(target=>{
        const input=operations["range.report"].parse(target);
        return {input,started:Date.now(),result:checkedCall("range.report",input).catch(():ResearchReply=>
          ({ok:false,code:"RESEARCH_FAILED",message:"Range read failed."}))};
      });
      const replies:ResearchReply[]=[];
      // Commit in deterministic OOP/IP order. The mutable trace, projection
      // and checkpoint are never written from concurrent callbacks.
      for(const {input,started,result} of pending){
        let range=await result;
        check();
        const identity=range.ok?evidenceIdentity(range.data,input.seat):undefined;
        if(local.revision!==initialRevision || range.ok &&
           (!identity||!lifecycle.sameImmutable({...currentIdentity,seat:input.seat},identity))){
          lifecycle.markBlocked();lifecycle.markFailure("stale-context");
          range={ok:false,code:"EVIDENCE_MISMATCH",message:"The source node changed."};
        }
        replies.push(await execute("range.report",input,"range-pair",{started,range}));
      }
      return replies;
    }
    // Pre-reads use the same checked service and durable evidence trace, but
    // must not change the visible node, project a speculative chart or create a proposal.
    const comparisonRead: ComparisonRead = async (name, input) => {
      const started = Date.now();
      if (name !== "study.list" && name !== "node.compare")
        return failure("Only read-only comparison operations are allowed");
      const parsed = operations[name].safeParse(input);
      if (!parsed.success) return failure("Invalid comparison pre-read");
      if(name==="node.compare" && valueLane(name,parsed.data,currentPolicy) &&
          (rules.ev.access!=="on-demand"||rules.eq.access!=="on-demand"||requestedValue?.metric!=="ev"))
        return failure("Automatic comparison uses strategy first.");
      const result = await checkedCall(name, parsed.data);
      let refs: ReturnType<typeof bindEvidence> = [];
      if (result.ok) refs = bindEvidence(name, parsed.data, result.data);
      if (!trace.record(name, started, result, refs)) {
        budget.traceOmitted();
        return {
          ok: false,
          code: "EVIDENCE_LIMIT",
          message: "Comparison evidence limit",
        };
      }
      return result;
    };
    try {
      const review = q.resultJobId
        ? await resultReview(q.resultJobId, execute, q.uiLocale === "en")
        : undefined;
      const lesson = !review ? undefined : "experiment" in review
        ? experimentLesson(review.experiment)
        : {
            assumptions: review.assumptions, metricFacts: review.metricFacts,
            valueStatus: review.valueStatus, referenceComparison: review.referenceComparison,
            verified: review.verified,
          };
      endContext();
      const replayed:{name:ResearchOperation,input:unknown,result:ResearchReply}[]=[];
      if(lifecycle?.recovery){
        for(const e of lifecycle.replay){
          check();if(budget.reason())break;
          const name=e.operation as ResearchOperation,ref=lifecycle.priorRef(e);
          if(!ref||!Object.hasOwn(operations,name)||!readOperations.has(name))continue;
          const valid=operations[name].safeParse(e.input);
          if(!valid.success)continue;
          if(withoutHistory)continue;
          if(ref.identity.valueAvailability==="fixed-policy-ready"){
            lifecycle.noteMissing("DEFERRED_VALUE_RECHECK");
            continue;
          }
          if(valueLane(name,valid.data,currentPolicy) &&
            (rules.ev.access!=="on-demand"||rules.eq.access!=="on-demand"))continue;
          const cached=lifecycle.warmRead(e);
          // The initial view was reauthenticated against the current archive.
          // A different node must be re-read, never reuse stale local data.
          const currentIdentity=evidenceIdentity(current,q.focus?.seat);
          const same=currentIdentity&&lifecycle.sameImmutable(currentIdentity,ref.identity);
          const currentSource=(current as {node?:{assessment?:unknown;harnessSourceQuality?:string}}|null)?.node;
          const cachedSource=cached?.ok?((cached.data as {node?:{assessment?:unknown};assessment?:unknown}).node??cached.data):undefined;
          const assessment=(currentSource?.assessment??null) as {audited?:boolean;scoreSource?:string;targetMet?:boolean|null}|null;
          const currentQuality=currentSource?.harnessSourceQuality??(assessment?.audited&&assessment.scoreSource!=="training"&&assessment.targetMet!=null?(assessment.targetMet?"met":"unmet"):"unknown");
          const cachedProof=cached?.ok?(cached.data as {proof?:{sourceQuality?:string}}).proof:undefined;
          const qualityMatches=cachedProof?currentQuality===cachedProof.sourceQuality:hash(currentSource?.assessment??null)===hash((cachedSource as {assessment?:unknown}|undefined)?.assessment??null);
          let result:ResearchReply;
          if(cached?.ok&&same&&qualityMatches&&hash(cached.data)===ref.receiptSha256){
            try{bindEvidence(name,e.input,cached.data);}catch{continue;}
            const raw=cached.data as Record<string,unknown>,proof=raw.proof;
            result=proof&&typeof proof==="object"?
              {ok:true,data:{...raw,proof:{...proof,cache:"verified-reuse",reads:0}}}:cached;
            const recorded=trace.record(name,Date.now(),result,bindEvidence(name,e.input,result.data),local.revision);
            if(!recorded)break;
            lifecycle.setBudget(budget.receipt());
            const rebound=lifecycle.track(name,e.input,result,trace.snapshot().events.at(-1)?.receiptSha256,local.revision,"verified-reuse");
            if(!rebound)continue;
            if(!limitedOutput&&(name==="range.analyze"||name==="range.contrast")){
              const event=coachEvidenceEvent.safeParse({type:"coach-evidence",turn:q.turn,ref:rebound,data:result.data});
              if(!event.success){lifecycle.markBlocked();throw Object.assign(Error("Recovered range evidence mismatch."),{code:"STALE_CONTEXT"});}
              groupChecks.observe(event.data);
              emit(event.data);
            }
            budget.reused();
          }else{
            result=await execute(name,valid.data);
            if(result.ok){
              const identity=evidenceIdentity(result.data,ref.identity.seat);
              if(!identity||!lifecycle.sameImmutable(identity,ref.identity)){
                lifecycle.markBlocked();
                throw Object.assign(Error("Recovered evidence identity changed."),{code:"STALE_CONTEXT"});
              }
            }
          }
          if(result.ok){
            if(researchSubject.kind==="resolved"&&(name==="range.analyze"||name==="range.contrast")){
              const claim=subjectEvidence(researchSubject,result.data);
              if(claim.verified){subjectVerified=true;subjectIncomplete=subjectIncomplete||claim.incomplete;}
            }
            budget.verified(name);replayed.push({name,input:e.input,result});
          }
        }
      }
      if(v2||cloud){
        const services=productWorkflows();
        const context=()=>["提问时 "+text(q.focus),"结束位置 "+text(local.focus)].join("\n");
        if(!first?.ok || !initialRevision || !local.focus || !currentIdentity){
          budget.noteMissing("WORKFLOW_POSITION_UNVERIFIED");
          budget.markIncomplete();
          lifecycle?.markBlocked();
          auditWorkflow({skip:"position"},budget);
          return {answer:clarification("scope",q.uiLocale==="en"),context:context(),trace:snapshot()};
        }
        const session=lifecycle?.scope;
        const prior=session?antecedents.get(session):undefined;
        if(session)antecedents.delete(session);
        const previous=session?anchors.get(session):undefined;
        if(session)anchors.delete(session);
        const host:WorkflowHost={
          q,view:first.data,policy:rules,session,signal,budget,latency,activity,guard:check,
          bindInterpretation:(limits,combos,inline)=>{
            check();
            rules=limits;
            limitedOutput=hiddenValues(rules);
            withoutHistory=noValueHistory(rules);
            inlineReadings=inline;
            if(withoutHistory)receiptCache=undefined;
            if(!q.selection)comparedHands=new Set(combos);
          },
          sameTarget:()=>local.revision===initialRevision && local.focus!==null,
          issued:()=>workflowReceipt,
          incompleteRange:()=>lifecycle?.missing.includes("RANGE_EVIDENCE_INCOMPLETE")??false,
          receipt:(op,ref)=>!!ref && trace.snapshot().events.some(e=>
            e.operation===op && e.status==="ok" && e.receiptSha256===ref),
          recheck:()=>{
            verifyingWorkflow=true;
            return checkedCall("view.current",{});
          },execute:(name,input,scenario,column)=>execute(name,input,scenario,undefined,column),
        };
        const cloudResult=cloud?await runCloud(host,previous):undefined;
        const result=cloud?cloudResult:await runWorkflow(host,services,prior);
        check();
        if(result){
          if(cloudResult?.anchor)stageAnchor?.(cloudResult.anchor);
          if(!limitedOutput)charts.items.push(...initialCharts.items);
          endFinalize=latency.begin("finalize");
          activity({phase:"verifying"});
          if(result.stale){
            lifecycle?.markBlocked();
            lifecycle?.markFailure("stale-context");
            stageValue?.(undefined);
            receiptCache=undefined;
          }
          // A missing observation is not a request-budget failure. In particular,
          // retrying the same immutable archive cannot fill absent legal rows.
          const receipt=budget.receipt();
          if(lifecycle && lifecycle.failure==="none" && receipt.status==="partial" && receipt.stop==="answer"){
            lifecycle.markFailure("tool-failure");
            const missing=receipt.missingEvidence??[];
            if(!lifecycle.missing.length) {
              for(const code of missing)if(code!=="WORKFLOW_EVIDENCE_INCOMPLETE")lifecycle.noteMissing(code);
            }
            if(missing.some(code=>[
              "LEGAL_ROWS_NOT_ARCHIVED","REACHED_EQUITY_UNSUPPORTED","PAIRED_SOLUTION_REQUIRED",
              "NO_EXPLICIT_VALUE_PERMISSION","REACHED_EQUITY_NOT_AUTHORIZED","INFORMATION_RESTRICTED",
              "DIFFERENT_STREET","BOARD_BLOCKED","NO_ARCHIVED_MASS","ZERO_COMBO_REACH","ZERO_REACH",
              "NO_VERIFIED_VALUE_CACHE","NO_VERIFIED_GROUP_CACHE",
              "CHANCE_NODE_REQUIRED","TURN_OR_RIVER_REQUIRED",
            ].includes(code)))lifecycle.markBlocked();
          }
          if(result.antecedent)stageSubject?.(result.antecedent);
          if(!cloud && limitedOutput && result.plan && !result.shown && withheldMetric(result.answer,rules)){
            budget.noteMissing("WORKFLOW_RESTRICTED_PROSE");
            budget.markIncomplete();
            result.answer=visibleStrategy(q,current,rules,latestHand,verifiedEquity,
              result.plan.subjects?.includes("range")) ?? clarification("subject",q.uiLocale==="en");
          }
          const suppress=cloud ? !inlineReadings : noChart(q.question);
          const {visuals,presentation,lesson:cards}=result.lesson && result.visual && (!limitedOutput||cloud) && !suppress
            ?compileLessonPresentation(result.lesson,registry,trace.snapshot(),limitedOutput?[]:charts.items,cloud)
            :{visuals:[],presentation:undefined,lesson:undefined};
          layoutDecision={model:suppress?"suppressed":"absent",selected:presentation||cards?"application":"none"};
          return {answer:result.answer,context:context(),trace:snapshot(),proposal:undefined,
            ...(cards?{lesson:cards}:{}),...(visuals.length?{visuals}:{}),...(presentation?{presentation,explanation:result.answer}:{})};
        }
        cloud=false;
        local.workflowMetadata=false;
        classicRules();
        groupChecks=groupRequirements(q.question,rules);
        ({currentValuePlan,stored,handConflict,direct,directCombo,coachStudy,defense,requestedValue,suitTargets}=classicTargets());
      }
      if (small === "grounded" && process.env.ASKSOLVER_CODE_COACH === "1" &&
          researchSubject.kind === "none" && !lifecycle?.recovery && !review &&
          first?.ok && initialRevision && !budget.reason()) {
        const answer = await codeCoach(q,current,initialRevision,rules,async (name,input)=>{
          if (budget.reason() || !budget.countSemantic()) return;
          const result = await execute(name,input,"code-coach");
          if (!result.ok) {
            budget.noteMissing(result.code);
            budget.markIncomplete();
            return;
          }
          budget.verified(name);
          return result.data;
        },()=>{
          budget.noteMissing("COACH_SUPPLEMENT_UNVERIFIED");
          budget.markIncomplete();
        });
        if (answer) {
          check();
          endFinalize = latency.begin("finalize");
          activity({phase:"verifying"});
          return {answer,context:["提问时 "+text(q.focus),"结束位置 "+text(local.focus)].join("\n"),trace:snapshot()};
        }
      }
      const rawAnswer = await engine(
        q,
        lesson ?? current,
        review
          ? async (name, input) =>
              name === "theory.lookup" || name === "theory.search"
                ? execute(name, input)
                : failure("此次只解释已核验的作业回执。")
          : Object.assign((name:ResearchOperation,input:unknown,scenario?:string)=>execute(name,input,scenario),{readBothRanges}),
        signal,
        undefined,
        budget,
        (operation, started, denied) => {
          if (!trace.record(operation, started, denied, []))
            budget.traceOmitted();
          // Discovery negotiation is recorded as a non-executed call, not a
          // permanent evidence gap. Actual requested proof still gates coverage.
          if(denied.code!=="TOOL_CATALOG_EXPANDED"){lifecycle?.noteMissing(denied.code);if(failedReads.size<32)failedReads.set("denied:"+operation,denied.code);}
        },
        activity,
        // Keep unreviewed figures out of the streaming transcript.
        lesson || limitedOutput ? undefined : (text) =>
          emit({ type: "draft", turn: q.turn, seq: ++activitySeq, text }),
        latency,
        review || grant.read!=="library" ? undefined : comparisonRead,
        traceFactory,
        lifecycle,replayed,async(name,input,result)=>{
          check();
          if(!result.ok)return false;
          const prior=evidenceIdentity(result.data);
          if(!prior||prior.valueAvailability==="fixed-policy-ready")return false;
          const fresh=await checkedCall("node.inspect",{studyId:prior.studyId,path:prior.path});
          check();
          if(!fresh.ok)return false;
          const identity=evidenceIdentity(fresh.data);
          if(!confirmsReadMenu(identity,prior,name,input))return false;
          const data=result.data as {node?:{assessment?:unknown};assessment?:unknown;proof?:{sourceQuality?:string}};
          const latest=fresh.data as {assessment?:unknown;harnessSourceQuality?:string};
          if(!data.proof&&hash(data.node?.assessment??data.assessment??null)!==hash(latest.assessment??null))return false;
          if(data.proof){
            const assessment=latest.assessment as {audited?:boolean;scoreSource?:string;targetMet?:boolean|null}|undefined;
            const quality=latest.harnessSourceQuality??(assessment?.audited&&assessment.scoreSource!=="training"&&assessment.targetMet!=null?(assessment.targetMet?"met":"unmet"):"unknown");
            if(data.proof.sourceQuality!==quality)return false;
          }
          try{bindEvidence(name,input,result.data);return true;}catch{return false;}
        },check,researchSubject,
      );
      check();
      if(researchSubject.kind==="resolved"){
        if(!subjectVerified){
          lifecycle?.noteMissing("GROUP_EVIDENCE_UNAVAILABLE");
          budget.noteMissing("GROUP_EVIDENCE_UNAVAILABLE");
          if(lifecycle?.failure==="none")lifecycle.markFailure("tool-failure");
          budget.markIncomplete();
        }else if(subjectIncomplete){
          lifecycle?.noteMissing("RANGE_EVIDENCE_INCOMPLETE");
          budget.noteMissing("RANGE_EVIDENCE_INCOMPLETE");
          if(lifecycle?.failure==="none")lifecycle.markFailure("tool-failure");
          budget.markIncomplete();
        }
      }
      if(lifecycle&&q.focus){
        // Conservative, explicitly named required evidence. A generic theory
        // question or model answer cannot be scored as a complete research claim.
        const question=q.question;
        const groupComparison=/(?:前门.{0,36}后门|后门.{0,36}前门|front.?door.{0,50}back.?door|back.?door.{0,50}front.?door|两组|两类手牌|同类手牌|two (?:draw )?groups|range groups)/i.test(question)&&/(?:比|差异|区别|为什么|更|compare|why|differ)/i.test(question);
        if(researchSubject.kind==="none"&&groupComparison&&!lifecycle.hasOperation("range.analyze")&&!lifecycle.hasOperation("range.contrast"))lifecycle.noteMissing("GROUP_EVIDENCE_UNAVAILABLE");
        for(const code of groupChecks.missing())lifecycle.noteMissing(code);
        if(requestedValue?.metric==="ev"&&/(?:这里|当前|这手|这个节点|this node|this hand).{0,24}(?:各动作EV|每个动作EV|动作价值|action EV)|(?:展示|查看|读取|给我|show|read).{0,16}(?:EV|期望值)/i.test(question)&&!lifecycle.hasReadyValues())lifecycle.noteMissing("VALUE_UNAVAILABLE");
      }
      if(lifecycle?.missing.length){
        if(lifecycle.failure==="none")lifecycle.markFailure("tool-failure");
        for(const missing of lifecycle.missing)budget.noteMissing(missing);
        budget.markIncomplete();
      }
      endFinalize = latency.begin("finalize");
      activity({ phase: "verifying" });
      if (budget.receipt().status === "partial" && card) {
        tickets.reject(card.id);
        card = undefined;
      }
      const unwrapped = knowledge.withoutCitations(rawAnswer);
      const extracted = extractPresentation(unwrapped);
      const cleaned =
        removeModelCitationLabels(extracted.answer) ||
        "模型未给出文字结论，请核对本机证据。";
      const answer = (
        unwrapped !== rawAnswer ? knowledge.disclose(cleaned,()=>budget.markIncomplete("public-text-limit")) : cleaned
      );
      const context = [
        ...(q.selection ? ["明确选牌 " + text(q.selection)] : []),
        "提问时 " + text(q.focus),
        "最后定位 " + text(local.focus),
        ...(subjectMarker(researchSubject)?[subjectMarker(researchSubject)!]:[]),
        ...refs.slice(-4),
      ]
        .join("\n")
        .slice(0, 3000);
      const missingAction = defense && budget.receipt().missingEvidence?.includes("VALUE_ACTION_UNAVAILABLE");
      if(limitedOutput || missingAction || failedSupplements.size && !requestedValue){
        // For a downstream decision the initial hand is never a substitute.
        // Format only the authenticated target row under restricted output.
        const handId = evidenceIdentity(latestHand);
        let localFacts: string | undefined;
        if (defense && handId && q.focus &&
            verifiedDefense(currentIdentity,verifiedDecisions.get(hash([handId.studyId,handId.path.slice(0,-1)])),handId,defense.bet)) {
          const focus = {...q.focus, path:handId.path, combo:defense.combo};
          localFacts=visibleStrategy({...q,focus},latestHand,rules,latestHand,undefined,defense.range);
        } else if (!defense && local.revision===initialRevision)
          localFacts=visibleStrategy(q,current,rules,latestHand,verifiedEquity);
        if(limitedOutput || localFacts){
          if(card)tickets.reject(card.id);
          const en=q.uiLocale==="en";
          const reply=localFacts??(en?"I could not confirm the requested strategy for this selection.":"当前选择没有可核实的目标策略。");
          // Do not expose unreviewed numerical prose or model-supplied cards.
          const teaching=limitedOutput && !rules.frequencyOnly && localFacts &&
            !/[0-9%‰￥$]|\b(?:ev|eq|equity|value|bb)\b|期望|权益|胜率|价值|收益|亏损|盲注|筹码|底池单位/iu.test(answer) ? "\n"+answer : "";
          const limitation = missingAction
            ? en ? "\nAction EV at the requested decision is unverified." : "\n目标节点的行动 EV 未核实。"
            : limitedOutput ? "" : en ? "\nSupplementary values could not be verified." : "\n补充数值未能核实。";
          return {answer:reply+teaching+limitation,context,trace:snapshot()};
        }
      }
      // A failed value request may still show the original strategy, but only
      // for the same physical selection and unchanged view.
      const target = (currentValuePlan ?? stored)?.target;
      const keepStrategy = target?.kind === "combo" && keyOf(target.combo) === keyOf(q.focus?.combo) &&
        local.revision === initialRevision && budget.receipt().missingEvidence?.some((code) => code.startsWith("NUMERIC_"));
      if (
        !charts.items.length &&
        (!projectionAttempted || keepStrategy ||
          (local.revision === initialRevision && directCombo && stored?.accepts("view.current", current))) &&
        current &&
        !review &&
        !card &&
        !chanceIntent(q.question)
      )
        charts.items.push(...initialCharts.items);
      // Keep the original hand only when explicitly compared with a second
      // verified hand in the very same current-turn study/node/seat.
      if (
        !review &&
        !card &&
        budget.receipt().status === "complete" &&
        local.revision === initialRevision &&
        charts.items.length < 6
      ) {
        const t = trace.snapshot();
        for (const v of initialCharts.items) {
          if (
            !charts.items.includes(v) &&
            charts.items.some((other) =>
              retainInitialComparison(q.question, v, other, t),
            )
          )
            charts.items.unshift(v);
        }
      }
      const presentation = extracted.answer
        ? registry.compose(
            extracted.plan,
            trace.snapshot(),
            charts.items,
            q.question,
            // Keep the transcript at the question, but present a verified
            // navigation at its destination, where the decision is visible.
            local.revision !== initialRevision && local.focus && !card && !review
              ? local.focus : q.focus,
          )
        : undefined;
      layoutDecision = {
        model: noChart(q.question)
          ? "suppressed"
          : extracted.plan
            ? registry.compile(extracted.plan, trace.snapshot(), charts.items)
              ? "accepted"
              : "rejected-reference"
            : /^\x60\x60\x60asksolver-ui[ \t]*$/m.test(unwrapped)
              ? "invalid-schema"
              : "absent",
        selected: presentation
          ? presentation.origin === "application"
            ? "application"
            : "model"
          : "none",
      };
      const represented = new Set(presentation?.knowledge.map((k) => k.id));
      const currentKnowledge = trace
        .snapshot()
        .events.flatMap((e) =>
          e.status === "ok" ? (e.knowledgeRefs ?? []) : [],
        );
      const presentedText = (
        presentation?.knowledge.length &&
        currentKnowledge.every((k) => represented.has(k.id))
          ? knowledge.withoutCitations(answer)
          : answer);
      // A terminal non-answer can still show the already checked initial combo
      // if it is the unchanged focus; never reuse an earlier hand after a switch.
      const initialFallback =
        budget.receipt().status === "partial" &&
        !projectionAttempted &&
        local.revision === initialRevision;
      const verified =
        review?.verified ??
        contributions ??
        latestCombo ??
        (initialFallback && initialVerified
          ? "提问时已核验的工作台焦点（不是未取得目标的结果）\n" +
            initialVerified
          : undefined);
      const evidence = [
        verified ? (review && q.uiLocale === "en" ? "Solver check\n" : "Solver 核对\n") + verified : "",
        range ? "本机范围预览\n" + range : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      if (lesson && hasLessonFigures(cleaned)) {
        const en = q.uiLocale === "en";
        const notice = en
          ? "The model included unchecked figures. Only the local report is shown here. The original is available for this turn."
          : "模型讲解含未核对的数值，仅保留本机报告。原文仅本轮可展开。";
        return {
          answer: boundPublicAnswer(evidence + "\n\n" + notice, en).text,
          unverified: answer.slice(0, 16000),
          context,
          trace: snapshot(),
        };
      }
      if (
        !card &&
        simple &&
        basis &&
        extraFigures(knowledge.withoutCitations(answer), basis)
      ) {
        return {
          answer:
            evidence +
            (q.uiLocale === "en"
              ? "\n\nThe model added unverified figures. Use the local preview above. The original is available only for this turn."
              : "\n\n模型补充了预览与本题之外的数字，请以本机结果为准。原文仅本轮可展开，不写入历史。"),
          unverified: answer,
          context,
          trace: snapshot(),
        };
      }
      const combined=boundPublicAnswer(evidence
        ? evidence+(budget.receipt().status==="partial"
            ? (review && q.uiLocale === "en" ? "\n\nPartial local notes\n" : "\n\n本机阶段性说明\n")
            : (review && q.uiLocale === "en" ? "\n\nModel commentary\n" : "\n\n模型讲解\n"))+answer
        :answer,q.uiLocale==="en");
      if(combined.truncated){
        budget.markIncomplete("public-text-limit");
        if(card){tickets.reject(card.id);card=undefined;}
      }
      const distribution = distributionReceipt && first?.ok && initialRevision &&
        local.revision === initialRevision && !review && !card && !withoutHistory
        ? await equitySnapshot({
            question: q.question, locale: q.uiLocale ?? "zh-CN", scopeKey: q.turn,
            view: first.data, ask: q, policy: rules, signal,
            isCurrent: async () => authorized() && local.revision === initialRevision,
          }, distributionReceipt, trace.snapshot())
        : undefined;
      check();
      return {
        answer: combined.text,
        ...(distribution ? { lesson: distribution } : {}),
        context,
        trace: snapshot(),
        ...(charts.items.length
          ? {
              visuals: charts.items,
              ...((!review || presentation) && evidence
                ? { explanation: presentedText.slice(0, 16000) }
                : {}),
            }
          : {}),
        proposal: card,
        ...(presentation
          ? { presentation, explanation: presentedText.slice(0, 16000) }
          : {}),
      };
    } catch (e) {
      if (card) tickets.reject(card.id);
      lifecycle?.setBudget(budget.receipt());
      throw e;
    }
  }
  async function serve(raw: unknown, res: ServerResponse,readTeaching?:ReadTeaching,platform?:import("../desktop-platform.ts").DesktopPlatform) {
    const envelope=recoveryEnvelope.safeParse(raw);
    const request=askAgent.safeParse(envelope.success?envelope.data.request:raw);
    res.writeHead(200, {
      "Content-Type": request.success
        ? "application/x-ndjson; charset=utf-8"
        : "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (!request.success) {
      try {res.end(JSON.stringify({ok:true,data:await control(raw,readTeaching,res)}));}
      catch(error){res.end(JSON.stringify({ok:false,message:safe(error),
        ...(error instanceof MetricIssue?{issue:error.issue,valueLimitDetail:error.valueLimitDetail}:publicLockDetail(error))}));}
      return;
    }
    const q=scopedQuestion(request.data);
    function emit(data:unknown){if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(data)+"\n");}
    if(live.has(q.turn)||live.size>=4){emit({type:"error",message:"已有对话正在处理，请稍后重试"});res.end();return;}
    let lifecycle:RecoveryTracker|undefined;
    const controller=new AbortController(),conversation=envelope.success?envelope.data.conversation:undefined;
    if(envelope.success&&authorized()){
      const e=envelope.data;
      const parent=e.action==="continue-turn"?recovery.consume(e.conversation,e.parentAttempt,q):undefined;
      if(e.action==="continue-turn"&&!parent){
        emit({type:"error",turn:q.turn,message:"Recovery unavailable: the original question, selection, authorization or checkpoint changed."});res.end();return;
      }
      const history=e.action==="temporary-turn"?recoveryStore(undefined):recovery;
      lifecycle=history.create(e.conversation,q,parent);
      for(const active of live.values()){
        if(active.conversation===e.conversation){
          active.explicit=true;
          active.controller.abort();
        }
      }
      lineReads.get(e.conversation)?.abort();
      tickets.supersede(e.conversation);
    }else if(envelope.success){
      emit({type:"error",turn:q.turn,message:"Research permission is disabled."});res.end();return;
    }
    const binding=approvalScope.parse({turn:q.turn,focus:q.focus,
      ...(lifecycle ? {conversation,attempt:lifecycle.id} : {})});
    const entry={controller,conversation,attempt:lifecycle?.id,explicit:false};
    res.once("close",()=>controller.abort());
    live.set(q.turn,entry);
    const latency=turnLatency();
    if(lifecycle)emit({type:"attempt",attempt:lifecycle.attempt("running","none","none")});
    let terminalSent=false;
    function terminal(state:TurnAttempt["state"],failure:TurnAttempt["failure"]){
      if(!lifecycle||terminalSent)return;
      terminalSent=true;
      const attempt=lifecycle.finish(state,failure);
      emit({type:"attempt",attempt});
      return attempt;
    }
    try{
      const attachment=envelope.success&&envelope.data.action!=="continue-turn"?envelope.data.attachment:undefined;
      let candidate:SavedValue|undefined,subject:Antecedent|undefined,anchor:Anchor|undefined;
      const save=envelope.success&&envelope.data.action==="start-turn"&&!attachment
        ?(value:SavedValue|undefined)=>{candidate=value;}:undefined;
      const turn=(signal:AbortSignal)=>ask(q,signal,emit,latency,binding,lifecycle,attachment,readTeaching,save,
        save?v=>{subject=v;}:undefined,save?v=>{anchor=v;}:undefined);
      const result=platform ? await platform.run<Awaited<ReturnType<typeof turn>>>({
        kind:"research",priority:"normal",signal:controller.signal,interruptible:true,
        outcome:answer=>({status:answer.trace?.budget?.status==="partial"?"failed":"succeeded"}),
      },async signal=>{
        const answer=await turn(signal);
        signal.throwIfAborted();
        return answer;
      }) : await turn(controller.signal);
      const b=result.trace?.budget;
      if(b)lifecycle?.setBudget(b);
      if(controller.signal.aborted)terminal(entry.explicit?"cancelled":"interrupted",entry.explicit?"cancelled":"interrupted");
      else{
        const partial=b?.status==="partial"||lifecycle?.failure!=="none"&&!!lifecycle;
        const f=lifecycle?.failure;
        const failure=partial?(f&&f!=="none"?f:b?.stop==="no-progress"?"no-progress":b?.stop==="provider-error"?"provider-network-unknown-spend":b?.stop==="provider-incomplete"?"provider-incomplete":"budget"):"none";
        const end=terminal(partial?"partial":"complete",failure);
        if(candidate&&!partial&&end?.state==="complete"&&authorized()&&!res.destroyed&&!res.writableEnded)
          receiptCache=candidate;
        if(subject && lifecycle && !partial && end?.state==="complete" && authorized() && !res.destroyed && !res.writableEnded){
          if(antecedents.size>=32)antecedents.delete(antecedents.keys().next().value!);
          antecedents.set(lifecycle.scope,subject);
        }
        if(save && lifecycle)anchors.delete(lifecycle.scope);
        // A missing explanation after every requested measurement has
        // been rechecked is not a failed read. Retain only the fact anchor,
        // never the unfinished assistant answer, a job ticket or a cache.
        const lessonOnly=b?.missingEvidence?.includes("WORKFLOW_LESSON_UNVERIFIED") &&
          b.missingEvidence.every(code=>code==="WORKFLOW_LESSON_UNVERIFIED") &&
          !lifecycle?.missing.some(code=>code!=="WORKFLOW_LESSON_UNVERIFIED");
        const measuredOnly=anchor?.interruptedLesson && end?.state==="partial" && lessonOnly && (
          (end.failure==="provider-incomplete" || end.failure==="provider-network-unknown-spend") &&
          (b?.stop==="provider-incomplete" || b?.stop==="provider-error") ||
          end.failure==="tool-failure" && b?.stop==="answer"
        );
        if(anchor && lifecycle && ((!partial && end?.state==="complete") || measuredOnly) && authorized() && !res.destroyed && !res.writableEnded){
          if(anchors.size>=32)anchors.delete(anchors.keys().next().value!);
          anchors.set(lifecycle.scope,anchor);
        }
        if("proposal" in result && result.proposal){
          if(!authorized() || partial || (end && end.state!=="complete") || res.destroyed || res.writableEnded){
            tickets.reject(result.proposal.id);
            result.proposal=undefined;
          }else tickets.activate(result.proposal.id,binding);
        }
        // The model only saw the provisional preview. The desktop may have
        // withdrawn it during verification. Rich replies prefer explanation.
        if ((partial || end?.state==="partial") && result.trace?.events.some(e =>
          e.status==="ok" && ["constraint.preview","solve.preview","job.cancel"].includes(e.operation)
        )) {
          result.answer=q.uiLocale==="en"
            ? "Verification was incomplete. No confirmation card is available and no action was submitted. Review the failed checks and request a new preview."
            : "本轮核验未完成，未生成可操作的确认卡，也未提交操作。请查看未通过的检查，核对后重新发起预检。";
          if ("explanation" in result) result.explanation=undefined;
          if ("unverified" in result) result.unverified=undefined;
        }
      }
      if(!res.destroyed&&!res.writableEnded&&!controller.signal.aborted){
        const started=performance.now(),serialized=JSON.stringify(result),serializationMs=Math.max(0,Math.round(performance.now()-started));
        res.write(`{"type":"done","result":${serialized},"serializationMs":${serializationMs}}\n`);
      }
    }catch(error){
      if(error instanceof Error&&error.name==="AbortError"&&!controller.signal.aborted&&platform){
        entry.explicit=true;
        controller.abort();
      }
      const aborted=controller.signal.aborted;
      const code=String((error as {code?:unknown})?.code??"");
      const f=lifecycle?.failure;
      const failure=aborted?(entry.explicit?"cancelled":"interrupted"):code==="INFORMATION_RESTRICTED"?"revoked":code==="STALE_CONTEXT"?"stale-context":f&&f!=="none"?f:"tool-failure";
      terminal(aborted?(entry.explicit?"cancelled":"interrupted"):"failed",failure);
      if(!aborted)emit({type:"error",turn:q.turn,message:safe(error),latency:latency.snapshot("error")});
    }finally{live.delete(q.turn);res.end();}
  }
  return {
    serve,
    close() {
      antecedents.clear(); anchors.clear();
      receiptCache=undefined;
      for (const c of live.values()) c.controller.abort();
      for (const c of localReads) c.abort();
      for (const c of lineReads.values()) c.abort();
      tickets.clear();
    },
  };
}
