import {coachLimit,coachLimitText} from "./coach-limit-text";
import {responseRequest,checkResponse,type ResponseRequest} from "../../../contracts/research-response-sheet";
import {lineStudy,readLine,previewLine,pairedLinePlan,twoStreetPlan,type LineRequest,type LinePreview,type LineStudy} from "./coach-underbluff";
import {EVReportRequest,verifyRequestedSheet} from "../../../contracts/research-contributions";
import {lockPlan} from "../../../contracts/research";
import {sourceCaps,sourceInput,sourcePreview,sameSource, type SourceInput} from "./coach-source";
import {verifySourceReply} from "./coach-source-context";
import { turnAttempt,presentationAck } from "../../../contracts/research-harness";
import { inspectClass,checkClass,type ClassSelection } from "./coach-class";
import { coachTask } from "./coach-paired";
import type { ApprovalScope } from "./coach-authorization";
import { coachStepEvent,stepAtFocus } from "./coach-steps";
import { coachEvidenceEvent } from "../../../contracts/research-coach";
import { recoverableTurn, sameFocus, acceptAttempt, acceptPresentationAck,type PendingPresentation, type RecoveryRequest } from "./agent-recovery";
import { aiUi } from "../../i18n/ai-messages";
import {
  researchLatency,
  type ClientLatency,
  type ResearchLatency,
} from "../../../contracts/research-latency";
import { getProductLocale } from "../../i18n/product-locale";
import { z } from "zod";
import {
  researchActivityEvent,
  researchDraftEvent,
  type ResearchActivity,
} from "../../../contracts/research-progress";
import {
  agentConfig,
  proposal,
  type CardSelection,
  outcome,
  type AgentConfig,
  type Exchange,
  type Outcome,
} from "../../../contracts/research-agent";
import { connectAnalysis } from "./client";
import { target,matchesProofFocus,type ActualPresentation, type PresentationCommand } from "./presentation";
import type { Focus } from "./research-focus";
import { operations } from "../../../contracts/research";
import { matchesLocatedFocus } from "./evidence-target";

export type Display = {
  current: () => Focus | null;
  detached?: () => boolean;
  manualRevision?: () => number;
  /** Returned only by mounted real workbench after actual rendered-source check. */
  renderedProof?: (requestId:string)=>ActualPresentation|null;
  show: (
    command: PresentationCommand,
    signal: AbortSignal,
    expectedPath?: Focus["path"],
  ) => Promise<Focus | null>;
};
const event = z.discriminatedUnion("type", [
  researchActivityEvent,
  researchDraftEvent,
  z.object({type:z.literal("attempt"),attempt:turnAttempt}),
  coachEvidenceEvent,
  coachStepEvent,
  z.strictObject({type:z.literal("presentation-ack"),ack:presentationAck}),
  z.object({ type: z.literal("display"), command: target }),
  z.object({ type: z.literal("progress"), text: z.string() }),
  z.object({
    type: z.literal("error"),
    message: z.string(),
    turn: z.uuid().optional(),
    latency: researchLatency.optional(),
  }),
  z.object({
    type: z.literal("done"),
    result: outcome,
    serializationMs: z.number().int().nonnegative().optional(),
  }),
]);
export class AgentResponseError extends Error {
  constructor(
    message: string,
    readonly latency?: ResearchLatency,
  ) {
    super(message);
  }
}
async function post(input: unknown, signal: AbortSignal) {
  const { token } = await connectAnalysis();
  const r = await fetch("/api/research/agent", {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      "x-riverline-session": token,
    },
    body: JSON.stringify(input),
  });
  if (!r.ok) throw Error(aiUi("当前桌面无法使用研究助手，请检查会话。"));
  return r;
}
export class LocalMetricError extends Error {}
async function control(input: unknown,signal?:AbortSignal,ms=20000) {
  const timeout=AbortSignal.timeout(ms);
  const r = await post(input, signal?AbortSignal.any([timeout,signal]):timeout);
  const data = z
    .discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), data: z.unknown() }),
      coachLimit,
    ])
    .parse(await r.json());
  if (!data.ok) {
    const message=coachLimitText(data,getProductLocale()==="en");
    if(data.issue)throw new LocalMetricError(message);
    throw Error(message);
  }
  return data.data;
}
export async function readUnderbluff(input:LineRequest,signal:AbortSignal){
  const q=readLine.parse(input);
  const line=lineStudy.parse(await control(q,signal));
  signal.throwIfAborted();
  if(!sameFocus(q.scope.focus,line.focus)||JSON.stringify(q.options)!==JSON.stringify(line.options))throw Error("研究路径或选项已变化，请重新读取。");
  return line;
}
export async function previewUnderbluff(line:LineStudy,input:LinePreview,signal:AbortSignal){
  const q=previewLine.parse(input),expected=q.contrast?twoStreetPlan(line,q):pairedLinePlan(line,q);
  const p=proposal.parse(await control(q,signal,37000));
  const received=q.contrast?p.plan:lockPlan.safeParse(p.plan).data;
  if(signal.aborted||p.kind!=="lock"||p.decoded||!received||JSON.stringify(received)!==JSON.stringify(expected)){
    void rejectAgent(p.id).catch(()=>{});
    throw Error("预检已停止或方案不一致，请核对后再试。");
  }
  return p;
}
export async function recoverableAgent(conversation:string,config:AgentConfig){
  return recoverableTurn.array().max(32).parse(await control({action:"recoverable-turns",conversation,config}));
}
export async function recoverableConversations(config:AgentConfig){
  return recoverableTurn.array().max(32).parse(await control({action:"recoverable-conversations",config}));
}
export async function cancelAgentAttempt(conversation:string,turn:string,attempt:string){
  return z.object({cancelled:z.literal(true)}).parse(
    await control({action:"cancel-turn",conversation,turn,attempt}),
  );
}
export async function replan(id: string, plan: unknown, scope: ApprovalScope) {
  return proposal.parse(await control({ action: "replan", id, plan, scope }));
}
export async function sourceCapabilities(signal:AbortSignal){
  return sourceCaps.parse(await control({action:"source-capabilities"},signal));
}
export async function previewSource(input:SourceInput,signal:AbortSignal){
  const source=sourceInput.parse(input);
  const preview=sourcePreview.parse(await control({action:"source-read",source},signal));
  signal.throwIfAborted();
  if(!sameSource(source,preview)) throw Error("AGENT_SOURCE_MISMATCH");
  return preview;
}
export async function readContribution(input:EVReportRequest,signal:AbortSignal){
  const q=EVReportRequest.parse(input);
  const raw=await control(q,signal);
  signal.throwIfAborted();
  return verifyRequestedSheet(q,raw);
}
export async function classRows(selection:ClassSelection,signal:AbortSignal){
  const q=inspectClass.parse(selection);
  const raw=await control(q,signal);
  signal.throwIfAborted();
  return checkClass(q,raw);
}
export async function locate(
  targetNode: unknown,
  display: Display,
  signal: AbortSignal,
  board?:string[],
) {
  const request = operations["view.show"].parse(targetNode);
  const before = display.current();
  const command = target.parse(
    await control({ action: "locate", target: request, board },signal),
  );
  signal.throwIfAborted();
  if (
    command.study !== "study-" + request.studyId ||
    command.panel !== request.panel ||
    (request.seat !== undefined && command.seat !== request.seat) ||
    command.hand !== request.hand ||
    (!!command.combo !== !!request.combo) ||
    (request.combo &&
      command.combo?.match(/../g)?.sort().join("") !==
        request.combo.match(/../g)?.sort().join(""))
  )
    throw Error(aiUi("返回的研究画面与请求不符。"));
  if (JSON.stringify(before) !== JSON.stringify(display.current()))
    throw Error(aiUi("画面已切换，请重新定位。"));
  const shown = await display.show(command, signal, request.path);
  if (!matchesLocatedFocus(shown, command, request.path))
    throw Error(aiUi("未确认目标画面，请重试。"));
  return shown;
}
export async function confirmAgent(id: string, acceptDecoded: boolean, scope: ApprovalScope) {
  return coachTask.parse(
    await control({ action: "confirm", id, acceptDecoded, scope }),
  );
}
export async function readResponses(input:ResponseRequest, signal:AbortSignal){
  const q=responseRequest.parse(input);
  return checkResponse(q,await control(q,signal));
}
export async function jobState(jobId: string, signal?:AbortSignal) {
  const task=coachTask.parse(await control({action:"status",jobId},signal));
  if(task.jobId!==jobId) throw Error("AGENT_JOB_MISMATCH");
  return task;
}
export async function revokeAgentAccess(conversation:string) {
  z.strictObject({revoked:z.literal(true)}).parse(await control({action:"revoke-access", conversation}));
}
export async function rejectAgent(id: string) {
  await control({ action: "reject", id });
}
const operationLabels = (): Record<string, string> => ({
  "theory.lookup": aiUi("查阅本地扑克理论"),
  "theory.search": aiUi("检索本地教学参考"),
  "view.show": aiUi("正在展示研究节点"),
  "node.inspect": aiUi("读取节点"),
  "study.list": aiUi("查找研究档案"),
  "view.current": aiUi("核对当前选择"),
  "combo.inspect": aiUi("查询具体手牌"),
  "range.report": aiUi("读取到达范围"),
  "chance.report": aiUi("分析公共牌"),
  "range.preview": aiUi("预览范围"),
  "combo.contributions": aiUi("核对 EV 构成"),
  "constraint.preview": aiUi("预览 Node Lock"),
  "solve.preview": aiUi("预检求解成本"),
  "node.compare": aiUi("对照研究"),
  "job.get": aiUi("核对作业"),
  "job.list": aiUi("读取作业"),
  "job.cancel": aiUi("准备取消确认"),
});
export function activityLabel(activity: ResearchActivity) {
  switch (activity.phase) {
    case "preparing":
      return aiUi("正在准备研究");
    case "local":
      return operationLabels()[activity.operation] ?? aiUi("正在读取本机研究");
    case "model":
    case "synthesis": {
      const label=activity.progress==="public-text"?aiUi("正在接收回答正文"):
        activity.progress==="receiving"?aiUi("服务商已响应，等待可见回答"):
        activity.phase==="synthesis"?aiUi("模型正在综合已核实证据"):aiUi("模型正在分析与生成回答");
      return activity.request===undefined?label:`${label} · ${aiUi("模型请求")} ${activity.request}`;
    }
    case "verifying":
      return aiUi("正在核对并整理结果");
  }
}
export async function askAgent(
  input: {
    config: AgentConfig;
    fixedReasoning?: true;
    selection?: CardSelection;
    focus: Focus | null;
    question: string;
    resultJobId?: string;
    history: Exchange[];
    memory?: string;
    digest?: string;
  },
  signal: AbortSignal,
  progress: (text: string) => void,
  display: Display,
  activity: (value: ResearchActivity) => void = () => undefined,
  draft: (text: string) => void = () => undefined,
  startedAt = performance.now(),
  recovery?: RecoveryRequest,
): Promise<Outcome> {
  if (!agentConfig.safeParse(input.config).success)
    throw Error(aiUi("请检查模型设置和接口地址"));
  const elapsed = () => Math.max(0, Math.round(performance.now() - startedAt));
  let firstDraftReceivedMs: number | undefined;
  const displays: NonNullable<ClientLatency["displays"]> = [];
  const turn = crypto.randomUUID();
  const attached = recovery?.attachment;
  if(attached && (recovery?.parentAttempt || input.selection || input.focus || input.resultJobId ||
    input.memory || input.digest || input.history.length)) throw Error("AGENT_SOURCE_MISMATCH");
  const chatOnly = input.config.grant?.read === "dialogue";
  let expected = attached || chatOnly ? display.current() : input.focus;
  // The turn keeps its original evidence scope. Losing foreground ownership
  // once also covers A → B → A, even if no stream event arrived in B.
  let detached = false;
  const foreground = () => {
    detached ||= !!display.detached?.() || !sameFocus(expected, display.current());
    return !detached;
  };
  // A visible candidate only becomes an evidence source after its typed ACK.
  let evidenceFocus = expected;
  const seenCommands = new Map<string,string>();
  let lastActivity = 0;
  let currentAttempt: z.infer<typeof turnAttempt>|undefined;
  const presentations=new Map<string,PendingPresentation>();
  const renderedRevisions=new Set<string>();
  const request={ ...input, uiLocale: getProductLocale(), turn };
  const envelope=recovery ? (recovery.parentAttempt ? {action:"continue-turn",conversation:recovery.conversation,parentAttempt:recovery.parentAttempt,request} : {action:recovery.temporary?"temporary-turn":"start-turn",conversation:recovery.conversation,attachment:attached,request}) : request;
  const response = await post(envelope, signal);
  const headersMs = elapsed();
  if (
    !response.body ||
    !response.headers.get("content-type")?.includes("ndjson")
  )
    throw Error(aiUi("请检查问题长度与模型设置。"));
  const stream = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const next = await stream.read();
      if (next.done) throw Error(aiUi("研究连接中断，请检查网络后重试。"));
      buffer += next.value;
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        signal.throwIfAborted();
        const record = event.safeParse(JSON.parse(buffer.slice(0, end)));
        buffer = buffer.slice(end + 1);
        if (!record.success) throw Error(aiUi("桌面返回未知消息。"));
        const e = record.data;
        if(attached && !["attempt","activity","error","done"].includes(e.type))
          throw Error("AGENT_SOURCE_MISMATCH");
        if(e.type==="attempt"){
          if(!recovery)throw Error("AGENT_ATTEMPT_MISMATCH");
          currentAttempt=acceptAttempt(currentAttempt,e.attempt,turn,recovery);
          recovery.attempt?.(currentAttempt);
          if(currentAttempt.state==="cancelled")throw Error(getProductLocale()==="en"?"Turn cancelled.":"已取消本轮。");
          continue;
        }
        if(e.type==="coach-step"){
          if(!recovery || e.turn!==turn || currentAttempt?.state!=="running" ||
             currentAttempt.attempt!==e.attempt || !stepAtFocus(e,evidenceFocus)) throw Error("AGENT_EVIDENCE_MISMATCH");
          signal.throwIfAborted();
          recovery.step?.(e);
          continue;
        }
        if(e.type==="coach-evidence"){
          if(!recovery||e.turn!==turn||currentAttempt?.state!=="running")throw Error("AGENT_EVIDENCE_MISMATCH");
          recovery.coachEvidence?.(e); continue;
        }
        if(e.type==="presentation-ack"){
          if(!recovery||currentAttempt?.state!=="running")throw Error("AGENT_PRESENTATION_ACK_MISMATCH");
          const checked=acceptPresentationAck(e.ack,turn,presentations.get(e.ack.requestId),renderedRevisions);
          presentations.delete(e.ack.requestId);
          if(checked.status==="rendered") {
            renderedRevisions.add(checked.viewRevision);
            evidenceFocus = expected;
          }
          recovery.presentationAck?.(checked);continue;
        }
        if (e.type === "error")
          throw new AgentResponseError(
            e.message,
            e.turn === turn ? e.latency : undefined,
          );
        if (e.type === "done") {
          if(recovery&&(!currentAttempt||currentAttempt.state==="running"))throw Error("AGENT_ATTEMPT_MISMATCH");
          if(presentations.size)throw Error("AGENT_PRESENTATION_ACK_MISSING");
          if (e.result.trace && e.result.trace.turn !== turn)
            throw Error(aiUi("研究回执与本轮请求不符。"));
          // Keep the verified answer as history, never an actionable stale plan.
          if (e.result.proposal && (!foreground() || currentAttempt && currentAttempt.state!=="complete")) {
            void rejectAgent(e.result.proposal.id).catch(() => console.warn("Stale preview will expire."));
            if (currentAttempt && currentAttempt.state!=="complete") throw Error("AGENT_ATTEMPT_MISMATCH");
            delete e.result.proposal;
          }
          if (attached) verifySourceReply(attached, e.result);
          if (e.result.trace?.latency) {
            e.result.trace.latency.client = {
              headersMs,
              ...(firstDraftReceivedMs !== undefined
                ? { firstDraftReceivedMs }
                : {}),
              doneReceivedMs: elapsed(),
              ...(displays.length ? { displays } : {}),
              ...(e.serializationMs !== undefined
                ? { serverSerializationMs: e.serializationMs }
                : {}),
            };
          }
          return e.result;
        }
        if (e.type === "draft") {
          if (!foreground()) continue;
          if (e.turn !== turn || e.seq <= lastActivity) continue;
          lastActivity = e.seq;
          if (!signal.aborted) {
            firstDraftReceivedMs ??= elapsed();
            draft(e.text);
          }
          continue;
        }
        if (e.type === "activity") {
          if (e.turn !== turn || e.seq <= lastActivity) continue;
          lastActivity = e.seq;
          if (!signal.aborted) activity(e.activity);
          continue;
        }
        if (e.type === "progress") {
          if (!signal.aborted && foreground())
            progress(operationLabels()[e.text] ?? e.text);
          continue;
        }
        if(chatOnly)throw Error("AGENT_EVIDENCE_MISMATCH");
        // A late model command must not take over a different user-selected node.
        const receivedMs = elapsed();
        const signature = JSON.stringify(e.command);
        if (seenCommands.has(e.command.id)) {
          if (seenCommands.get(e.command.id)!==signature) throw Error("AGENT_PRESENTATION_ACK_MISMATCH");
          continue;
        }
        if (e.command.proofTarget && (!recovery || currentAttempt?.state!=="running" || presentations.size>=24))
          throw Error("AGENT_PRESENTATION_ACK_MISMATCH");
        seenCommands.set(e.command.id,signature);
        let focus =
          foreground()
            ? await display.show(e.command, signal)
            : null;
        signal.throwIfAborted();
        let actual:ActualPresentation|null=null;
        if(e.command.proofTarget){
          const rendered=display.renderedProof?.(e.command.id);
          if(rendered&&matchesProofFocus(focus,rendered)&&JSON.stringify(rendered)===JSON.stringify(e.command.proofTarget))actual=rendered;
          else focus=null;
          presentations.set(e.command.id,{target:e.command.proofTarget,actual});
        }
        if (focus) {
          expected = focus;
          if (!e.command.proofTarget) evidenceFocus = focus;
        }
        const confirmedMs = elapsed();
        await control({ action: "ack", turn, id: e.command.id, focus,...(e.command.proofTarget?{actual}:{} ) });
        if (displays.length < 24)
          displays.push({
            id: e.command.id,
            receivedMs,
            confirmedMs,
            ackCompletedMs: elapsed(),
            shown: !!focus,
          });
      }
    }
  } finally {
    await stream.cancel().catch(() => undefined);
  }
}
