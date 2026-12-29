import { z } from "zod";
import { lockPlan, operations, researchOperations, type ResearchOperation } from "../../../../contracts/research";
import { lockLimitDetail, lockLimitText } from "../../../../contracts/solver/lock-budget";
import { getProductLocale } from "../../../i18n/product-locale";
import { connectAnalysis } from "../client";

const pair = z.tuple([z.number().nullable(), z.number().nullable()]);
// Older exact jobs have no reference annotations. Decoded previews and
// results must carry both fields and match the selected source encoding.
const referenceFields = {
  referencePolicy: z.enum(["exact", "decoded"]).optional(),
  referenceEncoding: z.string().min(1).optional(),
  referenceStudyId:lockPlan.shape.studyId.optional(),
  referencePath:lockPlan.shape.path.optional(),
  referencePolicySha256:lockPlan.shape.studyId.optional(),
};
const node = z.object({
  studyId: lockPlan.shape.studyId,
  path: lockPlan.shape.path,
  board: z.array(z.string()),
  actor: z.union([z.literal(0), z.literal(1)]).nullable(),
  potBb: z.number(),
  actions: z.array(z.string()),
  frequencies: z.array(z.number()).nullable(),
  ev: pair,
  eq: pair,
});
export const comparison = z.object({
  relation: z.literal("direct-derivation"),
  weighting: z.literal("each-policy-own-reach"),
  before: node,
  after: node,
  delta: z.object({ ev: pair, eq: pair, frequencyPp: z.array(z.number()).nullable() }),
});
export const preview = z.object({
  ...referenceFields,
  plan: lockPlan,
  previewId: z.string(),
  intentId: z.string().uuid(),
  affectedCombos: z.number(),
  affectedMass: z.number(),
  frequencies: z.array(z.number()),
  target: z.number().nullable(),
  frozenAncestors: z.array(lockPlan.shape.root),
  cost: z.object({
    nodes: z.number(),
    pairCells: z.number(),
    estimatedBytes: z.number(),
    estimatedReaderBytes: z.number().optional(),
  }),
});
const audit = z.object({ halfNashConvPctPot: z.number() });
const solution = z.object({
  rounds: z.number(),
  restricted: audit,
  unlocked: audit,
  targets: z.array(z.object({
    action: z.string(),
    target: z.number(),
    onReference: z.number().nullable(),
    achieved: z.number().nullable(),
  })),
  responseComparison: z.object({
    seat: z.number(),
    beforeBb: z.number(),
    afterBb: z.number(),
    deltaBb: z.number(),
  }).optional(),
});
const result = z.object({
  ...referenceFields,
  studyId: lockPlan.shape.studyId,
  quality: z.object({ solution }),
});
export const statuses = {
  queued: "等待计算", running: "正在求解", cancelling: "正在取消",
  cancelled: "已取消", succeeded: "求解完成", failed: "求解失败", interrupted: "计算中断",
};
export const job = z.object({
  jobId: z.string().uuid(),
  status: z.enum(["queued", "running", "cancelling", "cancelled", "succeeded", "failed", "interrupted"]),
  message: z.string().nullish(),
  limitDetail: lockLimitDetail.optional(),
  result: result.nullish(),
});
export const record = z.object({
  submission: operations["experiment.submit"],
  jobId: z.string().uuid().optional(),
});
export type Preview = z.infer<typeof preview>;
export type Job = z.infer<typeof job>;
export type Result = z.infer<typeof result>;
export type Attempt = z.infer<typeof record>;

const envelope = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), message: z.string(), code: z.string(), limitDetail: lockLimitDetail.optional() }),
]);

export async function research<K extends ResearchOperation, T>(
  tool: K,
  input: z.input<(typeof researchOperations)[K]>,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  const { token } = await connectAnalysis();
  // A queued preview belongs to the mounted editor. The worker enforces
  // an inactivity deadline. User cancellation aborts the queued request.
  const timeout = tool === "constraint.preview" && signal ? signal : AbortSignal.timeout(60_000);
  const response = await fetch("/api/research", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-riverline-session": token },
    body: JSON.stringify({ tool, input }),
    signal: signal && timeout !== signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  const reply = envelope.safeParse(await response.json());
  if (!reply.success) throw Error("未收到研究服务的有效回执。");
  if (!reply.data.ok) throw Error(reply.data.limitDetail
    ? lockLimitText(reply.data.limitDetail,getProductLocale()==="en") : reply.data.message || reply.data.code);
  const parsed = schema.safeParse(reply.data.data);
  if (!parsed.success) throw Error("回执字段与工作台不一致，请检查研究服务版本。");
  const data = parsed.data;
  if (data && typeof data==="object" && "status" in data && data.status==="failed" && "limitDetail" in data && data.limitDetail) {
    const detail = lockLimitDetail.parse(data.limitDetail);
    return { ...data, message: lockLimitText(detail,getProductLocale()==="en") };
  }
  return data;
}

export function message(error: unknown) {
  return error instanceof TypeError || error instanceof DOMException
    ? "研究服务暂时无法连接，请重试。"
    : error instanceof Error ? error.message : "研究请求失败，请重试。";
}
