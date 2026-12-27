import type { ComparisonRead } from "./comparison-prefetch.ts";
import { sourceInput,sourceCaps,type AttachedSource } from "../../src/modules/analysis/coach-source.ts";
import { readSource,explainSource,type ReadTeaching } from "./agent-sources.ts";
import { turnLatency } from "./turn-latency.ts";
import { inspectClass, classQuery, checkClass } from "../../src/modules/analysis/coach-class.ts";
import { physicalBoard } from "../../contracts/research-harness.ts";
import { bindEvidence, evidenceTrace } from "./evidence.ts";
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
import { secretText } from "./turn-recovery.ts";
import { approvals } from "./agent-approval.ts";
import { runAgent } from "./agent-engine.ts";
import { coachReadIntent } from "./coach-wire-catalog.ts";
import {currentNumericPlan,requestedNumeric,storedValueCheck} from "./numeric-coach.ts";
import {boundPublicAnswer} from "./final-answer.ts";
import { turnBudget } from "./turn-budget.ts";
import { localFactAnswer, unboundCurrentNode } from "./local-fact.ts";
import { verifiedStep } from "./agent-steps.ts";
import type { AgentTraceFactory } from "./dev-trace.ts";
import {recoveryStore,recoveryEnvelope,recoverableTurns,recoverableConversations,cancelTurn, type RecoveryTracker, evidenceIdentity,failureForTool,confirmsReadMenu} from "./turn-recovery.ts";
import {harnessVersion,presentationAck,presentationTarget,type PresentationAck,type TurnAttempt} from "../../contracts/research-harness.ts";
import {coachEvidenceEvent} from "../../contracts/research-coach.ts";
import {hash} from "../store.ts";
import {resolveResearchSubject,subjectMarker,subjectEvidence,clarifySubject} from "./research-subject.ts";

export type LocalView = {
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
  inspectClass,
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
  z.strictObject({ action: z.literal("reject"), id: z.uuid() }),
  z.strictObject({ action: z.literal("status"), jobId: z.uuid() }),
]);
const failure = (message: string): ResearchReply => ({
  ok: false,
  code: "INFORMATION_RESTRICTED",
  message,
});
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
  function authorized(){
    if(allowed())return true;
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
  async function control(raw: unknown,readTeaching?:ReadTeaching) {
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
      case "inspect-class": {
        const input=classQuery(q);
        const result=await call("range.analyze",input,false);
        if(!authorized())throw Error("研究权限已关闭。");
        if(!result.ok)throw Error(q.values?"无法读取此档的行动价值，请保留已核验的范围。":"无法读取原档组合，请核对来源和路径。");
        bindEvidence("range.analyze",input,result.data);
        return checkClass(q,result.data);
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
              combo: target.combo,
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
  ) {
    function check() {
      signal.throwIfAborted();
      if (!authorized()) throw Object.assign(Error("研究权限已关闭"),{code:"INFORMATION_RESTRICTED"});
    }
    check();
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
    const knowledgeRequest={...q,verifiedSolver:false};
    const knowledge = knowledgeContext(q.question, knowledgeRequest);
    const charts = evidenceCards();
    const registry = presentationRegistry();
    if (q.config.profileId) {
      if (!resolveProfile) throw Error("本机不支持保存的凭据。");
      const endProfile = latency.begin("profile");
      try {
        q = { ...q, config: await resolveProfile(q.config) };
        check();
        endProfile();
      } catch (error) {
        endProfile(signal.aborted ? "cancelled" : "error");
        throw error;
      }
    }
    lifecycle?.resolved(q.config);
    const budget = turnBudget(
      q.config,
      q.question,
      () => performance.now(),
      (text) => emit({ type: "progress", text }),
      q.fixedReasoning,
    );
    lifecycle?.setBudget(budget.receipt());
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
    let range: string | undefined;
    let simple = true;
    let basis: unknown[] | undefined;
    let contributions: string | undefined;
    let displayedCurrent:{revision:string;result:ResearchReply}|undefined;
    const local: LocalView = {
      focus: q.focus,
      guardRead: check,
      signal,
      admitRead: () => budget.localRead(),
      authorizationScopeSha256:lifecycle?.scope,
      revision: randomUUID(),
      show: async (target, path) => {
        check();
        const id = randomUUID();
        const parsed=target.proofTarget?presentationTarget.safeParse(target.proofTarget):undefined;
        if(parsed&&!parsed.success)throw problem("EVIDENCE_MISMATCH","Invalid authenticated display target.");
        const proof=parsed?.data;
        if(proof&&(proof.identity.studyId!==target.study.slice(6)||JSON.stringify(proof.identity.path)!==JSON.stringify(path)||
          proof.identity.actor!==target.seat||proof.identity.seat!==target.seat||proof.panel!==target.panel||
          keyOf(proof.combo)!==keyOf(target.combo)||proof.querySha256!==undefined))
          throw problem("EVIDENCE_MISMATCH","Display command identity mismatch.");
        const endAck = latency.begin("displayAck", undefined, undefined, id);
        type DisplayResult={status:"accepted";focus:ResearchFocus;actual:z.infer<typeof presentationTarget>|null}|{status:"unavailable"|"stale"|"cancelled"};
        let published=false;
        function publish(status:PresentationAck["status"],actual:PresentationAck["actual"]=null){
          if(!proof||published)return;
          const ack=presentationAck.parse({version:harnessVersion,turn:q.turn,requestId:id,viewRevision:local.revision!,target:proof,status,actual});
          published=true;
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
              checkedCall("view.current",{},{...local,focus:result.focus,revision:nextRevision,signal:verification,guardRead:verifyGuard}),
              cancelled,
            ]);
            verifyGuard();
            const i=fresh.ok?evidenceIdentity(fresh.data,proof.identity.seat):undefined;
            const actual=presentationTarget.safeParse({identity:i,panel:result.actual?.panel, ...(result.actual?.combo?{combo:result.actual.combo}:{})});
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
          combo: target.combo,
        };
      },
    };
    // Bind the raw service receipt before using any data for an answer, chart,
    // preview, or follow-up query. The final enriched reply is checked again.
    async function checkedCallImpl(
      name: ResearchOperation,
      input: unknown,
      view:LocalView=local,
    ): Promise<ResearchReply> {
      view.guardRead?.();
      if (!budget.localRead())
        return {
          ok: false,
          code: "RESEARCH_BUDGET_EXHAUSTED",
          message: "本机读取或时间预算已到，请依据已获得的回执完成结论。",
        };
      activity({ phase: "local", operation: name });
      const result = await call(name, input, true, view);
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
        if (
          z.object({ truncated: z.literal(true) }).safeParse(result.data)
            .success
        )
          return invalid();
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
          const paired=pairedJobBrief(result.data);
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

    async function checkedCall(name: ResearchOperation, input: unknown, view:LocalView=local) {
      const end = latency.begin("local", name);
      try {
        const result = await checkedCallImpl(name, input,view);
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
    if (lifecycle && local.focus && initialRef) {
      const step = verifiedStep(q.turn,lifecycle.id,local.focus,initialRef,current);
      if(step) emit(step);
    }
    knowledgeRequest.verifiedSolver=!!(first?.ok&&evidenceIdentity(current));
    const researchSubject=resolveResearchSubject(q,current);
    let subjectVerified=false,subjectIncomplete=false;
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
      first?.ok && current && initialRevision && !budget.reason()
        ? localFactAnswer(q, current, initialRevision)
        : undefined;
    const missingAnswer = unboundCurrentNode(q);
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
    const initialCharts = evidenceCards();
    let initialVerified: string | undefined;
    if (current && first?.ok) {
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
    const coachStudy=coachReadIntent(q,current)?q.focus?.studyId:undefined;
    const currentIdentity = evidenceIdentity(current);
    const currentPolicy=currentIdentity?.archiveKind==="policy-lossless-1";
    const requestedValue=requestedNumeric(q.question);
    const currentValuePlan=currentNumericPlan(q,current);
    const stored = storedValueCheck(q, current);
    const expiredValueWaits=new Set<string>();
    const executeTool = async (
      name: ResearchOperation,
      input: unknown,
      scenario?: string,
      project: typeof charts.collect = () => undefined,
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
      if(coachStudy){
        const scope=valid.data as {studyId?:string;otherStudyId?:string};
        if(["study.list","range.preview","solve.preview","constraint.preview","job.get","job.list","job.cancel"].includes(name)||
          local.focus?.studyId!==coachStudy||[scope.studyId,scope.otherStudyId].some(id=>id!==undefined&&id!==coachStudy))
          return failure("This current-node coaching request permits read-only evidence in the authenticated study; ask separately to change research scope.");
      }
      const valueInput=valid.data as {studyId?:string;path?:unknown;seat?:0|1;includeValues?:boolean};
      if (currentIdentity?.valueAvailability === "stored-deferred" && valueInput.includeValues && !requestedValue)
        return failure("This strategy-only question did not request stored values.");
      if (stored && valueInput.includeValues && name === "combo.inspect") {
        const { studyId, path, seat, combo } = operations["combo.inspect"].parse(valid.data);
        if (studyId !== stored.identity.studyId || hash(path) !== hash(stored.identity.path) ||
            seat !== stored.identity.seat || (stored.target.kind === "combo" && keyOf(combo) !== keyOf(stored.target.combo)))
          return failure("Read the requested archived hand at this node and seat.");
      }
      const numericRead=currentPolicy&&(valueInput.includeValues===true||name==="range.equity");
      if(numericRead){
        if(!requestedValue)return failure("This strategy-only question did not request fixed-policy values.");
        if(name!=="range.lineage"){
          if(currentValuePlan?.boardBlocked||currentValuePlan?.menuMissing)return failure("The specified physical target or action comparison is impossible in the recorded current node; no value calculation is relevant.");
          if(requestedValue.metric==="equity"&&name!=="range.equity")return failure("An equity-only question must use the separate reached-equity capability, not EV replay.");
          if(local.focus?.studyId!==valueInput.studyId||hash(local.focus?.path)!==hash(valueInput.path)||(valueInput.seat!==undefined&&valueInput.seat!==local.focus?.seat))return failure("Numeric evidence is scoped to the authenticated current node and seat.");
        }
      }
      if(name==="range.equity"&&q.selection){const eq=operations["range.equity"].parse(valid.data);if(eq.seat!==q.selection.seat||q.selection.combo&&(eq.target.kind!=="combo"||keyOf(eq.target.combo)!==keyOf(q.selection.combo)))return failure("Reached equity must use the explicitly selected physical target.");}
      if(name==="action.response"){
        const qAction=operations["action.response"].parse(valid.data);
        if(!local.focus||qAction.studyId!==local.focus.studyId||hash(qAction.path)!==hash(local.focus.path))return failure("Action-response evidence is restricted to the authenticated current parent.");
        if(q.selection&&qAction.seat!==q.selection.seat)return failure("Action-response must use the explicitly selected seat.");
        if(q.selection?.combo&&(qAction.target.kind!=="combo"||keyOf(qAction.target.combo)!==keyOf(q.selection.combo)||qAction.seat!==q.selection.seat))return failure("Action-response must use the explicitly selected physical hand and seat.");
      }
      if((String(name)==="range.analyze"||String(name)==="range.contrast")&&local.focus&&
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
          if(q.selection.combo&&!/(群|范围|所有|哪些|同类|对比|比较|前门|后门|range|group|compare|frontdoor|backdoor)/i.test(q.question))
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
            operations["node.inspect"].strip().parse(valid.data),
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
        const caps=await checkedCall("capabilities.get",{});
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
      const isWait=numericRead&&name!=="range.lineage";
      const waitKey=hash({studyId:valueInput.studyId,path:valueInput.path,seat:valueInput.seat??local.focus?.seat,metric:name==="range.equity"?"equity":"ev"});
      if(isWait&&expiredValueWaits.has(waitKey))return {ok:false,code:"POLICY_VALUE_WAIT_EXPIRED",message:"Earlier shared value subscription ended; no duplicate retry in this turn."};
      const deadline=isWait?AbortSignal.timeout(Math.max(1,Math.min(8000,Math.floor(budget.remainingMs()/3)))):undefined;
      const boundedView=deadline?{...local,signal:AbortSignal.any([signal,deadline])}:local;
      let result=await checkedCall(name,valid.data,boundedView);
      check();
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
          const row = await checkedCall("combo.inspect", valid.data);
          if (!row.ok) return row;
          const { result: parts } = z
            .object({ result: z.unknown() })
            .parse(result.data);
          contributions = comboMetrics(row.data, parts);
          project("combo.inspect", row.data, parts);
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
            latestCombo = comboMetrics(result.data);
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
    ): Promise<ResearchReply> {
      const started = Date.now();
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
        ].includes(name)
      )
        projectionAttempted = true;
      const projected: Parameters<typeof charts.collect>[] = [];
      const prior = {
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
      });
      if(result.ok && name==="view.show"){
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
      if(readOperations.has(name)){const key=name+hash(input);if(result.ok)failedReads.delete(key);else if(failedReads.size<32)failedReads.set(key,result.code);}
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
        const ref=lifecycle.track(name,input,result,trace.snapshot().events.at(-1)?.receiptSha256,revision);
        if (result.ok && ref && local.focus) {
          const step=verifiedStep(q.turn,lifecycle.id,local.focus,ref,result.data);
          if(step) emit(step);
        }
        if(result.ok&&(name==="range.analyze"||name==="range.contrast")){
          const event=coachEvidenceEvent.safeParse({type:"coach-evidence",turn:q.turn,ref,data:result.data});
          if(!event.success){
            lifecycle.markFailure("stale-context");lifecycle.noteMissing("EVIDENCE_MISMATCH");lifecycle.markBlocked();
            return {ok:false,code:"EVIDENCE_MISMATCH",message:"Range presentation evidence could not be bound to its actual receipt."};
          }
          emit(event.data);
        }
        if(!result.ok&&["revoked","stale-context"].includes(failureForTool(result.code)))lifecycle.markBlocked();
        if(card&&(name==="solve.preview"||name==="constraint.preview"||name==="job.cancel"))lifecycle.markSideEffect(randomUUID());
      }
      if (recorded && result.ok) {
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
        ({ latestCombo, contributions, range, simple, basis } = prior);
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
    // Pre-reads use the same checked service and durable evidence trace, but
    // must not change the visible node, project a speculative chart or create a proposal.
    const comparisonRead: ComparisonRead = async (name, input) => {
      const started = Date.now();
      if (name !== "study.list" && name !== "node.compare")
        return failure("Only read-only comparison operations are allowed");
      const parsed = operations[name].safeParse(input);
      if (!parsed.success) return failure("Invalid comparison pre-read");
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
        ? await resultReview(q.resultJobId, execute)
        : undefined;
      endContext();
      const replayed:{name:ResearchOperation,input:unknown,result:ResearchReply}[]=[];
      if(lifecycle?.recovery){
        for(const e of lifecycle.replay){
          check();if(budget.reason())break;
          const name=e.operation as ResearchOperation,ref=lifecycle.priorRef(e);
          if(!ref||!Object.hasOwn(operations,name)||!readOperations.has(name))continue;
          const valid=operations[name].safeParse(e.input);
          if(!valid.success)continue;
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
          if(cached?.ok&&same&&qualityMatches&&ref.identity.valueAvailability!=="fixed-policy-ready"&&hash(cached.data)===ref.receiptSha256){
            try{bindEvidence(name,e.input,cached.data);}catch{continue;}
            const raw=cached.data as Record<string,unknown>,proof=raw.proof;
            result=proof&&typeof proof==="object"?
              {ok:true,data:{...raw,proof:{...proof,cache:"verified-reuse",reads:0}}}:cached;
            const recorded=trace.record(name,Date.now(),result,bindEvidence(name,e.input,result.data),local.revision);
            if(!recorded)break;
            lifecycle.setBudget(budget.receipt());
            const rebound=lifecycle.track(name,e.input,result,trace.snapshot().events.at(-1)?.receiptSha256,local.revision,"verified-reuse");
            if(!rebound)continue;
            if(name==="range.analyze"||name==="range.contrast"){
              const event=coachEvidenceEvent.safeParse({type:"coach-evidence",turn:q.turn,ref:rebound,data:result.data});
              if(!event.success){lifecycle.markBlocked();throw Object.assign(Error("Recovered range evidence mismatch."),{code:"STALE_CONTEXT"});}
              emit(event.data);
            }
            budget.reused();
          }else{
            if(ref.identity.valueAvailability==="fixed-policy-ready"){
              // Restart cannot safely reuse an absent in-memory evaluation:
              // don't repeat expensive EV compute automatically.
              lifecycle.noteMissing("DEFERRED_VALUE_RECHECK");
              continue;
            }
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
      const rawAnswer = await engine(
        q,
        review ?? current,
        review
          ? async (name, input) =>
              name === "theory.lookup" || name === "theory.search"
                ? execute(name, input)
                : failure("此次只解释已核验的作业回执。")
          : execute,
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
        (text) =>
          emit({ type: "draft", turn: q.turn, seq: ++activitySeq, text }),
        latency,
        review ? undefined : comparisonRead,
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
        if(/(?:这里|当前|这手|这个节点|this node|this hand).{0,24}(?:各动作EV|每个动作EV|动作价值|action EV)|(?:展示|查看|读取|给我|show|read).{0,16}(?:EV|期望值)/i.test(question)&&!lifecycle.hasReadyValues())lifecycle.noteMissing("VALUE_UNAVAILABLE");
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
      const answer =
        unwrapped !== rawAnswer ? knowledge.disclose(cleaned,()=>budget.markIncomplete("public-text-limit")) : cleaned;
      const context = [
        ...(q.selection ? ["明确选牌 " + text(q.selection)] : []),
        "提问时 " + text(q.focus),
        "最后定位 " + text(local.focus),
        ...(subjectMarker(researchSubject)?[subjectMarker(researchSubject)!]:[]),
        ...refs.slice(-4),
      ]
        .join("\n")
        .slice(0, 3000);
      // A failed value request may still show the original strategy, but only
      // for the same physical selection and unchanged view.
      const target = (currentValuePlan ?? stored)?.target;
      const keepStrategy = target?.kind === "combo" && keyOf(target.combo) === keyOf(q.focus?.combo) &&
        local.revision === initialRevision && budget.receipt().missingEvidence?.some((code) => code.startsWith("NUMERIC_"));
      if (
        !charts.items.length &&
        (!projectionAttempted || keepStrategy) &&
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
            q.focus,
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
      const presentedText =
        presentation?.knowledge.length &&
        currentKnowledge.every((k) => represented.has(k.id))
          ? knowledge.withoutCitations(answer)
          : answer;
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
        verified ? "Solver 核对\n" + verified : "",
        range ? "本机范围预览\n" + range : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      if (
        !card &&
        simple &&
        basis &&
        extraFigures(knowledge.withoutCitations(answer), basis)
      ) {
        return {
          answer:
            evidence +
            "\n\n模型补充了预览与本题之外的数字，请以本机结果为准。原文仅本轮可展开，不写入历史。",
          unverified: answer,
          context,
          trace: snapshot(),
        };
      }
      const combined=boundPublicAnswer(evidence
        ? evidence+(budget.receipt().status==="partial"?"\n\n本机阶段性说明\n":"\n\n模型讲解\n")+answer
        :answer,q.uiLocale==="en");
      if(combined.truncated){
        budget.markIncomplete("public-text-limit");
        if(card){tickets.reject(card.id);card=undefined;}
      }
      return {
        answer: combined.text,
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
      try {res.end(JSON.stringify({ok:true,data:await control(raw,readTeaching)}));}
      catch(error){res.end(JSON.stringify({ok:false,message:safe(error)}));}
      return;
    }
    const q=request.data;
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
      const turn=(signal:AbortSignal)=>ask(q,signal,emit,latency,binding,lifecycle,attachment,readTeaching);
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
        if("proposal" in result && result.proposal){
          if(!authorized() || partial || (end && end.state!=="complete") || res.destroyed || res.writableEnded){
            tickets.reject(result.proposal.id);
            result.proposal=undefined;
          }else tickets.activate(result.proposal.id,binding);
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
      for (const c of live.values()) c.controller.abort();
      tickets.clear();
    },
  };
}
