import { productLocales, replyLanguageInstruction } from "../../contracts/product-locale.ts";
import { z } from "zod";
import { researchFocus } from "../../contracts/research.ts";
import { domainModelInstructions } from "./domain-assumptions.ts";
import { knowledgeContext, type KnowledgeCall } from "./knowledge-context.ts";
import { localInstance } from "./local-harness.ts";

import type { tutorReply } from "../../contracts/research-tutor.ts";
type Facts = Extract<z.infer<typeof tutorReply>, { ok: true }>["facts"];

const providers = {
  openai: "https://api.openai.com/v1/chat/completions",
  deepseek: "https://api.deepseek.com/chat/completions",
};
const request = z.union([
  z.strictObject({ focus: researchFocus }),
  z.strictObject({
    focus: researchFocus,
    question: z.string().trim().min(1).max(2000),
    uiLocale: z.enum(productLocales).optional(),
    provider: z.enum(["openai", "deepseek"]),
    key: z
      .string()
      .trim()
      .regex(/^[!-~]{1,1024}$/),
    model: z.string().trim().min(1).max(128),
  }),
]);
const reply = z.object({
  choices: z
    .array(
      z.object({ message: z.object({ content: z.string().trim().min(1) }) }),
    )
    .min(1),
});
const instructions =
  "你是 AskSolver 扑克教练。简短回答当前问题，首句直接给关键判断或缺证据结论，不以行动预告开头。先说牌面、行动线、行动席，区分查看席及手牌格和具体组合。0 是 OOP，1 是 IP。只按提供的 Solver 数据讲解，先说明结论和同节点数字，再标明可能原因和局限。actions 金额为 cbb（100 cbb = 1 bb），ev 和 actionEv 为 bb，频率与 EQ 是小数。frequencies 是行动席全范围；combo.strategy 是查看席该花色，hand.frequencies 是牌类。查看席不是行动席时不替它建议行动。被阻断、无到达、发牌或终局不建议动作。缺失、null 不能当零。小 EV 差不证明严格优劣，不宣称收敛，不能凭单点推断因果。不编造其他节点、对手范围、计算或模型执行。";
export function tutor(
  evidence: (focus: z.infer<typeof researchFocus>) => Promise<{ facts: Facts }>,
  allowed: () => boolean,
  send = fetch,
  lookup?: KnowledgeCall,
) {
  return async (raw: unknown, signal: AbortSignal) => {
    const fail = (message: string) => ({ ok: false, message });
    const parsed = request.safeParse(raw);
    if (!parsed.success) return fail("请核对当前视图、问题和模型设置。");
    const q = parsed.data;
    if ("question" in q && localInstance())
      return fail("隔离实例不允许远端教学请求。");
    try {
      const { facts } = await evidence(q.focus);
      if (!allowed() || signal.aborted) return fail("已退出研究。");
      if (!("question" in q)) return { ok: true, facts };
      const { seat, panel, combo, hand } = q.focus;
      const knowledge = knowledgeContext(q.question, q);
      if (knowledge.clarification)
        return { ok: true, facts, answer: knowledge.clarification };
      if (lookup) await knowledge.prefetch(lookup);
      if (!allowed() || signal.aborted) return fail("已退出研究。");
      if (knowledge.blocked())
        return { ok: true, facts, answer: knowledge.disclose("") };
      try {
        const response = await send(providers[q.provider], {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + q.key,
          },
          body: JSON.stringify({
            model: q.model,
            messages: [
              {
                role: "system",
                content: instructions + "\n\n" + domainModelInstructions + "\n\n" + replyLanguageInstruction(q.uiLocale),
              },
              {
                role: "user",
                content: JSON.stringify({
                  question: q.question,
                  seat,
                  panel,
                  combo,
                  hand,
                  facts,
                  localTheory: knowledge.payload(),
                  ...(knowledge.optedOut
                    ? { knowledgePreference: knowledge.preference }
                    : {}),
                }),
              },
            ],
          }),
        });
        if (!response.ok) {
          await response.body?.cancel();
          return fail(
            "模型服务返回 " +
              response.status +
              "，请检查 API Key、模型名和额度。",
          );
        }
        const data = reply.parse(await response.json());
        if (allowed() && !signal.aborted)
          return {
            ok: true,
            facts,
            answer: knowledge.disclose(data.choices[0].message.content),
          };
        return fail("已退出研究。");
      } catch {
        return fail("模型超时、连接失败或没有返回文本。请核对网络和模型支持。");
      }
    } catch {
      return fail("当前选择没有可读取的研究数据，请检查路径和手牌。");
    }
  };
}
