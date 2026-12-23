import { z } from "zod";
import { researchFocus } from "./research.ts";
export const agentConfig = z
  .strictObject({
    provider: z.enum(["openai", "deepseek", "compatible"]),
    model: z.string().trim().min(1).max(128),
    key: z
      .string()
      .trim()
      .regex(/^[!-~]{0,1024}$/),
    endpoint: z.string().trim().max(512).optional(),
  })
  .refine((c) => {
    if (c.provider !== "compatible") return !!c.key && !c.endpoint;
    try {
      const u = new URL(c.endpoint ?? "");
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
      return (
        !u.username &&
        !u.password &&
        !u.hash &&
        !u.search &&
        u.pathname.endsWith("/chat/completions") &&
        (u.protocol === "https:" ||
          (local && u.protocol === "http:" && !!u.port)) &&
        (!!c.key || local)
      );
    } catch {
      return false;
    }
  });
export function agentEndpoint(config: AgentConfig) {
  const q = agentConfig.parse(config);
  if (q.provider === "compatible" && q.endpoint) return q.endpoint;
  return q.provider === "deepseek"
    ? "https://api.deepseek.com/chat/completions"
    : "https://api.openai.com/v1/chat/completions";
}
export type AgentConfig = z.infer<typeof agentConfig>;
export const exchange = z.strictObject({
  question: z.string().max(2000),
  answer: z.string().max(16000),
  context: z.string().max(3000),
});
export type Exchange = z.infer<typeof exchange>;
export const askAgent = z.strictObject({
  config: agentConfig,
  focus: researchFocus.nullable(),
  question: z.string().trim().min(1).max(2000),
  resultJobId: z.uuid().optional(),
  history: z.array(exchange).max(8),
  memory: z.string().max(3000).optional(),
  digest: z.string().max(5500).optional(),
  turn: z.uuid(),
});
export const proposal = z.object({
  id: z.uuid(),
  kind: z.enum(["solve", "lock", "cancel"]),
  description: z.string(),
  plan: z.unknown(),
  cost: z.unknown(),
  decoded: z.boolean(),
  expires: z.number(),
});
export type Proposal = z.infer<typeof proposal>;
export const outcome = z.object({
  answer: z.string(),
  context: z.string(),
  proposal: proposal.optional(),
  unverified: z.string().max(16000).optional(),
});
export type Outcome = z.infer<typeof outcome>;
export const taskState = z.object({
  jobId: z.string(),
  status: z.string(),
  detail: z.string(),
  studyId: z.string().optional(),
});
export type TaskState = z.infer<typeof taskState>;
