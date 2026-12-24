import {
  knowledgeMatches,
  knowledgeReference,
  type TheoryTopic,
} from "../../contracts/research-knowledge.ts";
import type { ResearchReply } from "../../contracts/research.ts";
import type { z } from "zod";

export type KnowledgeCall = (
  name: "theory.lookup" | "theory.search",
  input: unknown,
) => Promise<ResearchReply>;
type Ref = z.infer<typeof knowledgeReference>;

// This routes only explicit local-reference requests, not all theory questions.
// It checks retrieval behavior, not the semantic truth of a model's answer.
const explicit =
  /本地.{0,8}(?:知识|理论|教学)|知识库|理论依据|理论参考|local knowledge|local theory|teaching reference/i;
const negative =
  /(?:不要|不用|不需要|不必|无需|别).{0,8}(?:查|检索|读|用).{0,12}(?:知识库|本地知识|本地教学|理论依据|理论参考)/;
const themes: [TheoryTopic, RegExp][] = [
  ["mixing", /混合|无差异|纯策略|mixing|indifference/i],
  ["node-lock", /锁定|node.?lock|受限均衡/i],
  ["ev", /误差界|显著性|置信区间|NashConv|期望价值|收敛|\bEV\b/i],
  ["pot-odds", /底池赔率|pot odds/i],
  ["defense", /最低防守|MDF|防守频率/i],
  ["blockers", /阻断|阻挡|blocker/i],
  ["realization", /权益实现|EQR|realization/i],
  ["sizing", /尺度|下注大小|抽象|sizing/i],
  ["reach", /到达|权重|reach/i],
];

export function knowledgeContext(question: string) {
  const requested = explicit.test(question) && !negative.test(question);
  const refs = new Map<string, Ref>();
  let unavailable = false;
  function collect(reply: ResearchReply) {
    if (!reply.ok) {
      if (reply.code === "KNOWLEDGE_UNAVAILABLE") unavailable = true;
      return;
    }
    const exact = knowledgeReference.safeParse(reply.data);
    const search = knowledgeMatches.safeParse(reply.data);
    const rows = exact.success
      ? [exact.data]
      : search.success
        ? search.data.results
        : [];
    for (const r of rows)
      if (refs.size < 6 || refs.has(r.id)) refs.set(r.id, r);
  }
  async function prefetch(call: KnowledgeCall) {
    if (!requested) return;
    const primary = themes.find(([, pattern]) => pattern.test(question));
    // Preserve exact-topic lookup compatibility while also retrieving indexed
    // related records. At most three local calls, no additional model round.
    if (primary) {
      collect(await call("theory.lookup", { topic: primary[0] }));
      collect(await call("theory.search", { topic: primary[0], limit: 3 }));
      if (
        primary[0] !== "ev" &&
        themes.find(([topic]) => topic === "ev")![1].test(question)
      )
        collect(await call("theory.search", { topic: "ev", limit: 3 }));
    } else {
      collect(
        await call("theory.search", {
          query: question.trim().slice(0, 100),
          limit: 3,
        }),
      );
    }
  }
  function payload() {
    if (!requested && !refs.size) return undefined;
    return {
      status: refs.size
        ? "retrieved"
        : unavailable
          ? "unavailable"
          : "not-found",
      kind: "teaching-reference-only",
      references: [...refs.values()],
      note: "教学依据不是当前研究的Solver实测；仅引用实际返回的条目和适用边界。缺失就说明未查到。",
    };
  }
  function citationSuffix() {
    if (!refs.size) return "";
    return (
      "\n\n本机教学参考（非本档求解实测）：" +
      [...refs.values()]
        .map(
          (r) => `[${r.title}](${r.source.url})（${r.id}@${r.catalogVersion}）`,
        )
        .join("；")
    );
  }
  function disclose(answer: string) {
    if (!requested && !refs.size) return answer;
    if (requested && !refs.size)
      return "本轮未取得本机教学参考，无法按要求提供经本地知识库核实的解释。可改用更具体的检索主题，或明确只需要通用理论解释。";
    const suffix = citationSuffix();
    return answer.slice(0, 16000 - suffix.length) + suffix;
  }
  function withoutCitations(answer: string) {
    const suffix = citationSuffix();
    return suffix && answer.endsWith(suffix)
      ? answer.slice(0, -suffix.length)
      : answer;
  }
  return {
    requested,
    collect,
    prefetch,
    payload,
    disclose,
    withoutCitations,
    blocked: () => requested && unavailable && !refs.size,
  };
}
