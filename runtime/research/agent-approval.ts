import { randomUUID } from "node:crypto";
import { solvedHero } from "./solve-hero.ts";
import { isDeepStrictEqual } from "node:util";
import {
  approvalScope,
  type ApprovalScope,
} from "../../src/modules/analysis/coach-authorization.ts";
import { z } from "zod";
import { operations, type ResearchReply } from "../../contracts/research.ts";
import { isCpuResourceMessage } from "./cpu-resources.ts";
import {sensitivityJob,describeSensitivity} from "./agent-sensitivity.ts";
import type {TwoStreetPlan} from "../../src/modules/analysis/coach-underbluff.ts";
import {pairedDescription,pairedJobBrief} from "./agent-paired.ts";
import type {CoachTask} from "../../src/modules/analysis/coach-paired.ts";
import type { Proposal, TaskState } from "../../contracts/research-agent.ts";

const job = z.object({
  jobId: z.uuid(),
  status: z.string(),
  message: z.string().optional(),
  progress: z.object({ stage: z.string().optional() }).nullish(),
  result: z.object({ studyId: z.string().regex(/^[a-f0-9]{64}$/) }).optional(),
});
const preview = z.object({
  plan: z.unknown(),
  previewId: z.string(),
  intentId: z.uuid(),
  cost: z
    .object({
      nodes: z.number().optional(),
      ram: z.number().optional(),
      estimate: z.number().optional(),
      estimatedBytes: z.number().nonnegative().optional(),
      estimatedReaderBytes: z.number().nonnegative().optional(),
      estimatedArchiveBytes: z.number().nonnegative().optional(),
      blocked: z.array(z.string()).optional(),
    })
    .passthrough(),
});
type Submit = (
  op: "job.get" | "job.cancel" | "solve.submit" | "experiment.submit",
  input: unknown,
) => Promise<ResearchReply>;
function state(reply: ResearchReply, expectedJobId?: string): CoachTask {
  if (!reply.ok) throw Object.assign(Error(reply.message),{code:reply.code,limitDetail:reply.limitDetail});
  const sensitivity=sensitivityJob(reply.data);
  if(sensitivity){
    if(expectedJobId&&sensitivity.jobId!==expectedJobId)throw Error("作业回执编号不符，请重新读取作业。");
    return {jobId:sensitivity.jobId,status:"succeeded",detail:"两档假设已核对",sensitivity};
  }
  const paired=pairedJobBrief(reply.data);
  if(paired){
    if(expectedJobId && paired.jobId!==expectedJobId)throw Error("作业回执编号不符，请重新读取作业。");
    return {jobId:paired.jobId,status:"succeeded",detail:"配对实验已完成",paired};
  }
  const j = job.parse(reply.data);
  if (expectedJobId !== undefined && j.jobId !== expectedJobId)
    throw Error("作业回执编号不符，请重新读取作业。");
  return {
    jobId: j.jobId,
    status: j.status,
    detail: j.message ?? j.progress?.stage ?? "",
    studyId: j.result?.studyId,
    hero: solvedHero(reply.data),
  };
}
function bytes(n: number | undefined, en=false, archive=false) {
  if(n==null)return "";
  const amount=n>0&&n<0.05*1048576?"<0.1":(n/1048576).toFixed(1);
  return " · "+(archive?(en?"Archive ":"存档 "):(en?"Estimated RAM ":"预计内存 "))+amount+" MiB";
}
function headroom({ ram, room }: { ram?: number; room?: unknown }, en = false) {
  if (ram == null || !Number.isSafeInteger(ram) || ram <= 0 ||
      typeof room !== "number" || !Number.isSafeInteger(room) || room < ram) return "";
  const margin = (room - ram) / 1048576;
  const amount = margin > 0 && margin < 0.1 ? "<0.1" : margin.toFixed(1);
  return en
    ? ` · Preflight headroom: ${amount} MiB. Memory is checked again at launch. Free memory first if the margin is small.`
    : ` · 预检内存余量 ${amount} MiB。启动时会重新检查，余量较少时建议先释放内存。`;
}
export function approvals(submit: Submit, now = Date.now) {
  // Only this desktop endpoint holds the exact validated submission and the
  // random ticket. Neither its ticket nor a write-capable tool reaches the model.
  const entries = new Map<
    string,
    {
      proposal: Proposal;
      commit: () => Promise<TaskState>;
      pending?: Promise<TaskState>;
      scope?: ApprovalScope;
      active: boolean;
      revising?: boolean;
    }
  >();
  function save(
    data: Omit<Proposal, "id" | "expires">,
    commit: () => Promise<TaskState>,
    scope?: ApprovalScope,
  ) {
    for (const [id, e] of entries)
      if (e.proposal.expires <= now() || entries.size >= 64) entries.delete(id);
    const proposal = { ...data, id: randomUUID(), expires: now() + 600000 };
    entries.set(proposal.id, {
      proposal,
      commit,
      active: !scope,
      scope: scope && approvalScope.parse(scope),
    });
    return structuredClone(proposal);
  }
  function prepare(
    op: "solve.preview" | "constraint.preview",
    raw: unknown,
    scope?: ApprovalScope,
  ) {
    const p = preview.parse(structuredClone(raw));
    if (p.cost.blocked?.length) return;
    const input = {
      plan: p.plan,
      previewId: p.previewId,
      intentId: p.intentId,
      requestId: p.intentId,
    };
    if (op === "solve.preview") {
      const payload = operations["solve.submit"].parse(input);
      const q = payload.plan;
      const description = [
        q.name,
        q.board.join(" "),
        "底池 " + q.potBb + " bb，后手 " + q.stackBb + " bb",
        q.rounds +
          " 轮上限，训练最多 " +
          q.maxSeconds +
          " 秒，" +
          q.threads +
          " 线程",
        (q.targetIntent?.profile === "policy-lossless-1"
          ? "完整策略（EV/EQ 按需恢复）"
          : q.mode) +
          " · " +
          q.bits +
          " 位 · " +
          (p.cost.nodes ?? "未知") +
          " 节点" +
          bytes(p.cost.ram) + headroom(p.cost),
      ].join(" · ");
      return save(
        { kind: "solve", description,
          descriptionEn:[
            q.name,q.board.join(" "),
            "Pot "+q.potBb+" bb, stack "+q.stackBb+" bb",
            "Up to "+q.rounds+" rounds, "+q.maxSeconds+" s training, "+q.threads+(q.threads===1?" thread":" threads"),
            (q.targetIntent?.profile==="policy-lossless-1"?"Complete strategy (EV and EQ on demand)":q.mode)+
              " · "+q.bits+" bits · "+(p.cost.nodes??"Unknown")+" nodes"+bytes(p.cost.ram,true) + headroom(p.cost, true),
          ].join(" · "),plan:q,cost:p.cost,decoded:false
        },
        async () => state(await submit("solve.submit", payload)),
        scope,
      );
    }
    const payload = operations["experiment.submit"].parse(input);
    const q = payload.plan,
      r = q.rule;
    const describe=(en:boolean)=>{
      const t=(cn:string,us:string)=>en?us:cn;
      const count=r.kind==="manual"?Object.keys(r.rows).length:0;
      const desc=r.kind==="manual" ? t("锁定 ","Lock ")+count+t(" 组合",count===1?" hand":" hands") :
        (r.kind==="ev"?t("按 EV 调整 ","Adjust by EV "):t("整体调整 ","Adjust overall "))+r.action+" "+
        (r.deltaPp>=0?"+":"")+r.deltaPp+t(" 个百分点"," percentage points");
      const rounds=q.mode==="response"?1:q.rounds;
      return q.studyId.slice(0,10)+t(" · 根 "," · Root ")+JSON.stringify(q.root)+" → "+JSON.stringify(q.path)+
       " · "+desc+" · "+(q.mode==="response"?t("最佳响应","Best response"):t("受限均衡","Constrained equilibrium"))+
       " · "+rounds+t(" 轮",rounds===1?" round":" rounds")+
       bytes(p.cost.estimatedBytes==null?undefined:p.cost.estimatedBytes+(p.cost.estimatedReaderBytes??0),en)+
       (p.cost.estimatedArchiveBytes!=null?bytes(p.cost.estimatedArchiveBytes,en,true):"");
    };
    return save(
      {
        kind: "lock",
        ...(q.paired ? pairedDescription(raw,q) : {description:describe(false),descriptionEn:describe(true)}),
        plan: q,
        cost: p.cost,
        decoded: q.referencePolicy === "decoded",
      },
      async () => state(await submit("experiment.submit", payload)),
      scope,
    );
  }
  // Only the guided, physical two-street workflow can request this ticket.
  // Keep the model-facing lock schema unchanged.
  function prepareSensitivity(raw:unknown,expected:TwoStreetPlan,scope:ApprovalScope){
    const p=preview.parse(structuredClone(raw));
    if(p.cost.blocked?.length||scope.focus?.studyId!==expected.studyId)return;
    const descriptions=describeSensitivity(raw,expected);
    const input={plan:p.plan,previewId:p.previewId,intentId:p.intentId,requestId:p.intentId};
    return save({kind:"lock",...descriptions,plan:p.plan,cost:p.cost,decoded:false},
      async()=>state(await submit("experiment.submit",input)),scope);
  }
  async function status(jobId: string) {
    return state(await submit("job.get", { jobId }), jobId);
  }
  async function cancel(jobId: string, scope?: ApprovalScope) {
    const s = await status(jobId);
    if (!["queued", "running"].includes(s.status))
      throw Error("作业已结束或正在取消");
    return save(
      {
        kind: "cancel",
        description: "取消作业 " + jobId,
        descriptionEn: "Cancel job " + jobId,
        plan: { jobId },
        cost: null,
        decoded: false,
      },
      async () => state(await submit("job.cancel", { jobId }), jobId),
      scope,
    );
  }
  function reject(id: string) {
    // A computation already accepted by the job service is not cancelled by
    // discarding its card. Losing the transport reply never unlocks a retry.
    entries.delete(id);
  }
  function supersede(conversation: string) {
    for (const [id, entry] of entries)
      if (entry.scope?.conversation === conversation) entries.delete(id);
  }
  function current(id: string, scope?: ApprovalScope) {
    const item = entries.get(id);
    if (
      !item ||
      item.proposal.expires <= now() ||
      !isDeepStrictEqual(item.scope, scope)
    )
      throw Error("确认已失效，请重新预览。");
    return item;
  }
  function activate(id: string, scope: ApprovalScope) {
    current(id, scope).active = true;
  }
  async function replan(
    id: string,
    rawPlan: unknown,
    scope: ApprovalScope,
    previewPlan: (
      plan: z.infer<(typeof operations)["solve.preview"]>,
    ) => Promise<ResearchReply>,
  ) {
    const item = current(id, scope);
    if (
      !item.active ||
      item.proposal.kind !== "solve" ||
      item.revising ||
      item.pending
    )
      throw Error("此预览已失效或正在处理。");
    const before = operations["solve.preview"].parse(item.proposal.plan);
    const plan = operations["solve.preview"].parse(rawPlan);
    if (!isDeepStrictEqual({ ...before, streets: plan.streets }, plan))
      throw Error("调整行动树不能改变范围、牌面或计算预算。");
    item.revising = true;
    try {
      const result = await previewPlan(plan);
      if (current(id, scope) !== item) throw Error("原方案已失效。");
      if (!result.ok) {
        if (result.code === "RESOURCE_LIMIT" && isCpuResourceMessage(result.message))
          throw Object.assign(Error(result.message), { code: result.code });
        throw Error("预检未通过，请检查参数或可用资源。");
      }
      const received = preview.parse(result.data);
      if (
        !isDeepStrictEqual(received.plan, plan) ||
        !isDeepStrictEqual(
          z
            .object({ summary: z.object({ board: z.string().array() }) })
            .parse(result.data).summary.board,
          plan.board,
        )
      )
        throw Error("预检与请求不一致。");
      const updated = prepare("solve.preview", received, scope);
      if (!updated) throw Error("预检超出资源限制，请减少尺度或调整预算。");
      reject(id);
      activate(updated.id, scope);
      return updated;
    } finally {
      item.revising = false;
    }
  }
  async function confirm(id: string, decoded: boolean, scope?: ApprovalScope) {
    const item = current(id, scope);
    if (!item.active || item.revising) throw Error("预检尚未完成。");
    if (item.proposal.decoded && !decoded)
      throw Error("请明确接受解码后的量化策略。");
    // Join double clicks and transport retries, even for cancellation. Job
    // persistence separately deduplicates the original preview intent.
    item.pending ??= item.commit().catch((error) => {
      entries.delete(id);
      throw error;
    });
    return item.pending;
  }
  return {
    prepare,
    prepareSensitivity,
    activate,
    supersede,
    replan,
    status,
    cancel,
    confirm,
    reject,
    clear: () => entries.clear(),
  };
}
