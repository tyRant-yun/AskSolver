import { randomUUID } from "node:crypto";
import { z } from "zod";
import { operations, type ResearchReply } from "../../contracts/research.ts";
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
      estimatedBytes: z.number().optional(),
      blocked: z.array(z.string()).optional(),
    })
    .passthrough(),
});
type Submit = (
  op: "job.get" | "job.cancel" | "solve.submit" | "experiment.submit",
  input: unknown,
) => Promise<ResearchReply>;
function state(reply: ResearchReply, expectedJobId?: string): TaskState {
  if (!reply.ok) throw Error(reply.message);
  const j = job.parse(reply.data);
  if (expectedJobId !== undefined && j.jobId !== expectedJobId)
    throw Error("作业回执编号不符，请重新读取作业。");
  return {
    jobId: j.jobId,
    status: j.status,
    detail: j.message ?? j.progress?.stage ?? "",
    studyId: j.result?.studyId,
  };
}
function bytes(n: number | undefined) {
  return n == null ? "" : " · 预计 " + (n / 1048576).toFixed(1) + " MiB";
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
    }
  >();
  function save(
    data: Omit<Proposal, "id" | "expires">,
    commit: () => Promise<TaskState>,
  ) {
    for (const [id, e] of entries)
      if (e.proposal.expires <= now() || entries.size >= 64) entries.delete(id);
    const proposal = { ...data, id: randomUUID(), expires: now() + 600000 };
    entries.set(proposal.id, { proposal, commit });
    return structuredClone(proposal);
  }
  function prepare(op: "solve.preview" | "constraint.preview", raw: unknown) {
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
        (q.targetIntent?.profile==="policy-lossless-1"?"完整策略（EV/EQ 按需恢复）":q.mode) +
          " · " +
          q.bits +
          " 位 · " +
          (p.cost.nodes ?? "未知") +
          " 节点" +
          bytes(p.cost.ram),
      ].join(" · ");
      return save(
        { kind: "solve", description, plan: q, cost: p.cost, decoded: false },
        async () => state(await submit("solve.submit", payload)),
      );
    }
    const payload = operations["experiment.submit"].parse(input);
    const q = payload.plan,
      r = q.rule;
    const desc =
      r.kind === "manual"
        ? "锁定 " + Object.keys(r.rows).length + " 组合"
        : (r.kind === "ev" ? "按 EV 调整 " : "整体调整 ") +
          r.action +
          " " +
          (r.deltaPp >= 0 ? "+" : "") +
          r.deltaPp +
          " 个百分点";
    return save(
      {
        kind: "lock",
        description:
          q.studyId.slice(0, 10) +
          " · 根 " +
          JSON.stringify(q.root) +
          " → " +
          JSON.stringify(q.path) +
          " · " +
          desc +
          " · " +
          (q.mode === "response" ? "最佳响应" : "受限均衡") +
          " · " +
          q.rounds +
          " 轮" +
          bytes(p.cost.estimatedBytes),
        plan: q,
        cost: p.cost,
        decoded: q.referencePolicy === "decoded",
      },
      async () => state(await submit("experiment.submit", payload)),
    );
  }
  async function status(jobId: string) {
    return state(await submit("job.get", { jobId }), jobId);
  }
  async function cancel(jobId: string) {
    const s = await status(jobId);
    if (!["queued", "running"].includes(s.status))
      throw Error("作业已结束或正在取消");
    return save(
      {
        kind: "cancel",
        description: "取消作业 " + jobId,
        plan: { jobId },
        cost: null,
        decoded: false,
      },
      async () => state(await submit("job.cancel", { jobId }), jobId),
    );
  }
  function reject(id: string) {
    if (!entries.get(id)?.pending) entries.delete(id);
  }
  async function confirm(id: string, decoded: boolean) {
    const item = entries.get(id);
    if (!item || item.proposal.expires <= now())
      throw Error("确认已失效，请重新预览。");
    if (item.proposal.decoded && !decoded)
      throw Error("请明确接受解码后的量化策略。");
    // Join double clicks and transport retries, even for cancellation. Job
    // persistence separately deduplicates the original preview intent.
    item.pending ??= item.commit().catch((error) => {
      item.pending = undefined;
      throw error;
    });
    return item.pending;
  }
  return {
    prepare,
    status,
    cancel,
    confirm,
    reject,
    clear: () => entries.clear(),
  };
}
