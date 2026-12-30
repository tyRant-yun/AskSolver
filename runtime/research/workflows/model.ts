import type { presentationPanel } from "../../../contracts/research-harness.ts";
import type { ResearchActivity } from "../../../contracts/research-progress.ts";
import { localHarness } from "../local-harness.ts";
import { AgentError, providerEndpoint, providerRequest, readProvider } from "../provider-transport.ts";
import type { TurnBudget } from "../turn-budget.ts";
import type { TurnLatency } from "../turn-latency.ts";
import { secretText } from "../turn-recovery.ts";
import { parseChoice, planningRequest, type PlanningContext } from "./planner.ts";
import type { Intent } from "./protocol.ts";

export type HostModel = {
  budget: TurnBudget;
  latency: TurnLatency;
  signal: AbortSignal;
  guard: () => void;
  activity: (a: ResearchActivity) => void;
  send?: typeof fetch;
};
type Skip = "recovery" | "source" | "job" | "position" | "unbound" | "unavailable";
export type Fallback =
  | "protocol"
  | "scope"
  | "stale"
  | "clarify"
  | "read"
  | "budget"
  | "provider"
  | "lesson"
  | "cancelled";
export class WorkflowError extends Error {
  constructor(readonly reason: Fallback) {
    super("Workflow stopped");
  }
}
export type Audit = {
  skip?: Skip;
  intent?: Intent;
  fallback?: Fallback;
  bytes?: number;
  facts?: number;
  gaps?: number;
  repaired?: boolean;
  handLinks?: number;
  citedLead?: boolean;
  panel?: (typeof presentationPanel.options)[number];
  displayIssue?: "access" | "unbound" | "target" | "grant" | "identity" | "budget" | "execution" | "report" | "lesson";
  serviceFailure?: "timeout" | "connection" | "rate" | "auth" | "billing" | "server" | "limit" | "other";
  responseIssue?: "json" | "missing" | "tool" | "limit" | "private";
  planIssue?: "format" | "reference" | "subject" | "position" | "scope" | "action" | "street" | "previous";
  planFields?: string[];
  stage?: "planning" | "reading" | "explaining" | "presenting" | "handoff" | "clarified";
  supplement?: "none" | "invalid" | "budget" | "duplicate" | "read" | "unavailable";
  display?: "skipped" | "shown" | "unconfirmed";
};
// No free-form fields. Never serialize provider payloads, text, node identifiers,
// raw provider stop reasons, error messages, account data or trace objects.
export function auditWorkflow(a: Audit, budget: TurnBudget, version = 2) {
  if (process.env.ASKSOLVER_CODE_COACH_AUDIT !== "1") return;
  const r = budget.receipt();
  console.info(
    JSON.stringify({
      event: "coach.workflow",
      version,
      ...a,
      requests: r.providerRequests,
      rounds: r.toolRounds,
      tools: r.semanticCalls,
      local: r.localReads,
      reused: r.reusedReads,
      input: r.inputTokens,
      output: r.completionTokens,
      elapsedMs: r.elapsedMs,
      finishes: r.providerFinishes,
      stop: r.stop,
      status: r.status,
    }),
  );
}
export function privateMaterial(s: string) {
  return (
    secretText(s) ||
    /(?:[a-f0-9]{64}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|[A-Z]:[\\/]|(?:api[_-]?key|authorization|password|profileId|studyId|contextId|gameId|scopeKey)["']?\s*[:=])/iu.test(
      s,
    )
  );
}

// The local compatible server can constrain both stages. Keep the fallback
// parser in teaching.ts authoritative for servers that ignore response_format.
function lessonFormat(material: string) {
  let data;
  try {
    data = JSON.parse(material);
  } catch {
    return;
  }
  if (!Array.isArray(data?.claims) || !Array.isArray(data?.cards) || !Array.isArray(data?.gaps)) return;
  const ids = (rows: { id: string }[], pattern: RegExp) =>
    rows.map((r) => r.id).filter((id) => pattern.test(id));
  const clauses = ids(data.claims, /^s[1-9]\d?$/).map((id) => "【" + id + "】。");
  if (!clauses.length) return;
  const cards = ids(data.cards, /^d[1-8]$/),
    gaps = ids(data.gaps, /^g[1-9]$/);
  return {
    type: "json_schema",
    json_schema: {
      name: "coach_lesson",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["lines", "cards", "need"],
        properties: {
          lines: {
            type: "array",
            minItems: 1,
            maxItems: Math.min(4, clauses.length),
            items: { type: "string", enum: clauses },
          },
          cards: {
            type: "array",
            maxItems: Math.min(4, cards.length),
            items: cards.length ? { type: "string", enum: cards } : { type: "string" },
          },
          need: gaps.length
            ? { anyOf: [{ type: "null" }, { type: "string", enum: gaps }] }
            : { type: "null" },
        },
      },
    },
  };
}
export function workflowModel(host: HostModel, audit: Audit) {
  const { guard, budget } = host;
  const config = budget.config;
  async function request(messages: { role: string; content: string }[], format: unknown, final = false) {
    guard();
    if (localHarness(config) !== "grounded" || process.env.ASKSOLVER_CODE_COACH !== "2")
      throw new WorkflowError("scope");
    const endpoint = providerEndpoint(config);
    if (endpoint !== config.endpoint || messages.some((m) => privateMaterial(m.content)))
      throw new WorkflowError("scope");
    const allowance = budget.begin(final, final ? 1280 : 448);
    if (!allowance) throw new WorkflowError("budget");
    let body: string;
    try {
      body = JSON.stringify({
        ...providerRequest(config, messages, undefined, false, {
          outputTokens: allowance.outputTokens,
          final,
          stream: !!config.compatibleStream,
        }),
        temperature: 0,
        ...(format ? { response_format: format } : {}),
      });
      if (Buffer.byteLength(body) > 16384) throw new WorkflowError("budget");
    } catch {
      budget.discardPending();
      budget.markIncomplete("input-limit");
      throw new WorkflowError("budget");
    }
    return transmit(host,audit,endpoint,body,final,allowance.timeoutMs);
  }
  return {
    async select(ctx: PlanningContext) {
      const req = planningRequest(ctx);
      return parseChoice(await request(req.messages, req.format), ctx);
    },
    async generate(instructions: string, material: string) {
      const message = await request(
        [
          { role: "system", content: instructions },
          { role: "user", content: material },
        ],
        lessonFormat(material),
        true,
      );
      if (
        message.tool_calls?.length ||
        !message.content?.trim() ||
        Buffer.byteLength(message.content) > 12288 ||
        privateMaterial(message.content) ||
        /<\s*\/?\s*(?:think|tool_call|analysis)\b/iu.test(message.content) ||
        (message.reasoning_content?.trim() && message.content.includes(message.reasoning_content.trim()))
      ) {
        if (message.tool_calls?.length) budget.rejectedAttempt();
        budget.markIncomplete("provider-incomplete");
        audit.fallback = "protocol";
        throw new WorkflowError("protocol");
      }
      return message.content;
    },
  };
}

// Cloud turns and the local study share accounting and streaming only. A
// compatible endpoint, an unresolved profile, or any pinned local process
// cannot enter this transport. The model never controls the destination.
export async function cloudJSON(
  host: HostModel, audit: Audit, instructions: string, packet: unknown, final: boolean,
): Promise<unknown> {
  host.guard();
  const { budget }=host, config=budget.config;
  if(config.researchMode!=="verified" || config.provider==="compatible" || config.endpoint ||
    config.profileId || !config.key || localHarness(config)!==undefined) throw new WorkflowError("scope");
  const endpoint=providerEndpoint(config);
  const content=JSON.stringify(packet);
  if (privateMaterial(content) || secretText(content,config.key)) throw new WorkflowError("scope");
  const allowance=budget.begin(final,undefined,audit.stage==="explaining");
  if(!allowance)throw new WorkflowError("budget");
  let body: string;
  try{
    const request=providerRequest(config,[{role:"system",content:instructions},{role:"user",content}],undefined,false,
      {outputTokens:allowance.outputTokens,final,stream:true});
    const format={type:"json_object"};
    body=JSON.stringify({...request,...("input" in request?{text:{format}}:{response_format:format})});
    if(Buffer.byteLength(body)>48000)throw new WorkflowError("budget");
  }catch{
    budget.discardPending();
    budget.markIncomplete("input-limit");
    throw new WorkflowError("budget");
  }
  const result=await transmit(host,audit,endpoint,body,final,allowance.timeoutMs,config.key);
  const text=result.content;
  const issue = !text ? "missing" : result.tool_calls?.length ? "tool" : Buffer.byteLength(text)>24000 ?
    "limit" : secretText(text,config.key) || privateMaterial(text) ? "private" : undefined;
  if (issue || !text) {
    audit.responseIssue = issue ?? "missing";
    throw new WorkflowError("protocol");
  }
  try {
    return JSON.parse(text);
  } catch {
    audit.responseIssue = "json";
    // Only a completed JSON-object response can use the single bounded
    // contract repair. Never replay a refusal, transport error or tool.
    if (!final && ["completed","stop"].includes(result.providerStop ?? "") && text.trimStart().startsWith("{"))
      return undefined;
    throw new WorkflowError("protocol");
  }
}

async function transmit(host:HostModel,audit:Audit,endpoint:string,body:string,final:boolean,timeoutMs:number,key?:string){
  const { guard, budget, signal, latency, activity } = host;
  const config=budget.config;
  const pending = latency.beginProvider(final);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const phase = final ? "synthesis" : "model";
  const request = budget.requests;
  try {
    activity({ phase, progress: "waiting", request });
    audit.bytes = (audit.bytes ?? 0) + Buffer.byteLength(body);
    const res = await (host.send ?? fetch)(endpoint, {
      method: "POST",
      body,
      signal: deadline,
      redirect: "error",
      headers: { "Content-Type": "application/json", ...(key ? {Authorization:"Bearer "+key} : {}) },
    });
    pending.mark("headersMs");
    pending.transport(res.headers.get("content-type")?.includes("text/event-stream") ? "sse" : "json");
    let first = true;
    const message = await readProvider(res, config, undefined, () => {
      if (!first) return;
      first = false;
      pending.mark("firstFrameMs");
      activity({ phase, progress: "receiving", request });
    });
    deadline.throwIfAborted();
    guard();
    budget.finish(message.usage);
    budget.providerFinish(
      message.tool_calls?.length
        ? "tool_calls"
        : !message.content?.trim()
          ? "empty"
          : message.providerStop === "stop" || message.providerStop === "completed"
            ? "stop"
            : "other",
      message.providerStop,
    );
    pending.finish("ok", message.usage);
    return message;
  } catch (error) {
    const e = error instanceof AgentError ? error : undefined;
    const kind = e?.failure;
    budget.finish(e?.usage);
    budget.providerFinish(
      signal.aborted
        ? "cancelled"
        : deadline.aborted || kind === "provider-network-unknown-spend"
          ? "network"
          : kind === "provider-rate-limit"
            ? "rate-limit"
            : kind === "provider-auth"
              ? "auth"
              : kind === "provider-server"
                ? "server"
                : kind === "provider-length"
                  ? "length"
                  : e?.incomplete
                    ? "incomplete"
                    : error instanceof TypeError
                      ? "network"
                      : "protocol",
      e?.providerStop,
    );
    pending.finish(signal.aborted ? "cancelled" : "error", e?.usage);
    guard();
    audit.serviceFailure = deadline.aborted && !signal.aborted ? "timeout"
      : e?.httpStatus===402 ? "billing"
      : kind === "provider-rate-limit" ? "rate"
      : kind === "provider-auth" ? "auth"
      : kind === "provider-server" ? "server"
      : kind === "provider-length" ? "limit"
      : kind === "provider-network-unknown-spend" || error instanceof TypeError ? "connection" : "other";
    budget.markIncomplete(e?.incomplete ? "provider-incomplete" : "provider-error");
    audit.fallback = "provider";
    throw new WorkflowError("provider");
  }
}
