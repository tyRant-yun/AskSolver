import {
  knowledgeMatches,
  knowledgeReference,
} from "../../contracts/research-knowledge.ts";
import {
  validPresentation,
  type ResearchTrace,
  type Visual,
} from "../../contracts/research-agent.ts";
import {
  presentationPlan,
  researchPresentation,
  type KnowledgeBinding,
  type PresentationPlan,
  type VisualBinding,
} from "../../contracts/research-presentation.ts";

type Event = ResearchTrace["events"][number];
const source = (e: Event | undefined) =>
  e?.status === "ok" && e.receiptSha256
    ? { seq: e.seq, receiptSha256: e.receiptSha256 }
    : undefined;

// Optional, final-answer-only declaration; model prose remains a normal
// Markdown answer. Never interpret model-supplied values or HTML as UI.
export function extractPresentation(answer: string): {
  answer: string;
  plan?: PresentationPlan;
} {
  const fence = /^```asksolver-ui[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm;
  const blocks = [...answer.matchAll(fence)];
  const remainder = answer.replace(fence, "");
  const unfinished = remainder.search(/^```asksolver-ui[ 	]*$/m);
  const cleaned = (
    unfinished >= 0 ? remainder.slice(0, unfinished) : remainder
  ).trim();
  if (unfinished >= 0 || blocks.length !== 1 || blocks[0][1].length > 4096)
    return { answer: cleaned };
  try {
    const plan = presentationPlan.parse(JSON.parse(blocks[0][1]));
    return { answer: cleaned, plan };
  } catch {
    return { answer: cleaned };
  }
}

// Human explanation is not a receipt. Remove model-authored local catalogue
// citation labels; only the host may append the verified current-turn footer.
export function removeModelCitationLabels(answer: string) {
  return answer
    .replace(/^\s*本机教学参考（非本档求解实测）：[^\n]*$/gm, "")
    .replace(
      /(?:\[[^\]\n]{1,160}\]\(https:\/\/[^)\s]+\)\s*)?[（(]?[a-z][a-z0-9-]{0,63}@asksolver-theory\/\d+[）)]?/gi,
      "（本机来源以核验区为准）",
    )
    .trim();
}

export function presentationRegistry() {
  const bindings = new WeakMap<Visual, Omit<VisualBinding, "visualIndex">>();
  const knowledge = new Map<string, KnowledgeBinding>();
  function bindVisual(v: Visual, event: Event | undefined) {
    const receipt = source(event);
    if (!receipt) return;
    const id = "e" + receipt.seq;
    bindings.set(v, { id, ...receipt });
    return {
      ref: id,
      kind: v.kind,
      ...(v.kind === "strategy"
        ? {
            views:
              v.combo && v.actionEv?.some((x) => x != null)
                ? ["full", "frequency", "ev"]
                : ["full", "frequency"],
          }
        : { views: ["full"] }),
    };
  }
  function bindKnowledge(data: unknown, event: Event | undefined) {
    const receipt = source(event);
    if (!receipt) return;
    const one = knowledgeReference.safeParse(data);
    const many = knowledgeMatches.safeParse(data);
    const items = one.success
      ? [one.data]
      : many.success
        ? many.data.results
        : [];
    for (const item of items) {
      if (
        !event?.knowledgeRefs?.some(
          (r) =>
            r.id === item.id &&
            r.catalogVersion === item.catalogVersion &&
            r.entrySha256 === item.entrySha256 &&
            r.sourceVersion === item.source.version,
        )
      )
        continue;
      knowledge.set(item.id, {
        id: item.id,
        ...receipt,
        catalogVersion: item.catalogVersion,
        sourceVersion: item.source.version,
        entrySha256: item.entrySha256,
        title: item.title,
        url: item.source.url,
      });
    }
  }
  function offer(v: Visual) {
    const binding = bindings.get(v);
    return (
      binding && {
        ref: binding.id,
        kind: v.kind,
        ...(v.kind === "strategy"
          ? {
              views:
                v.combo && v.actionEv?.some((x) => x != null)
                  ? ["full", "frequency", "ev"]
                  : ["full", "frequency"],
            }
          : { views: ["full"] }),
      }
    );
  }
  function compile(
    plan: PresentationPlan | undefined,
    trace: ResearchTrace,
    visuals: Visual[],
  ) {
    if (!plan) return;
    const requested = new Set(
      plan.blocks.flatMap((b) =>
        b.kind === "evidence" ? [b.ref] : b.kind === "parallel" ? b.refs : [],
      ),
    );
    const ids = new Set(
      plan.blocks.flatMap((b) => (b.kind === "knowledge" ? b.ids : [])),
    );
    const checked = researchPresentation.safeParse({
      turn: trace.turn,
      plan,
      visuals: visuals.flatMap((v, i) => {
        const b = bindings.get(v);
        return b && requested.has(b.id) ? [{ ...b, visualIndex: i }] : [];
      }),
      knowledge: ids.size ? [...knowledge.values()] : [],
    });
    return checked.success && validPresentation(checked.data, trace, visuals)
      ? checked.data
      : undefined;
  }
  return { bindVisual, bindKnowledge, offer, compile };
}

// Kept separate from provider configuration and research budget. It can be
// included in the final synthesis prompt after the transport is ready.
export const presentationInstructions = [
  "可选智能排版：先用一句扑克判断和简短原理直接回答，不在正文罗列内部字段或整张数据表；普通 Markdown 完整可独立阅读。若图表真能帮用户理解，第一块选最能支持关键判断的证据，其余查证数据和理论引用按需排列。简单问题可以不用图。",
  "只有当前成功回执给出 presentationEvidence.ref 才可用该证据。不要引用前轮或未取得的编号。",
  "如可帮助理解，可在回答末尾附一个 asksolver-ui 围栏 JSON（无解释代码、URL、数据、任意文本或计算），例如：",
  '{"version":1,"blocks":[{"kind":"evidence","ref":"e2","view":"frequency"},{"kind":"evidence","ref":"e2","view":"ev"},{"kind":"knowledge","ids":["mixing"]}]}',
  "围栏首行必须是三个反引号加 asksolver-ui，末行三个反引号。",
  "以上编号仅为格式示例，必须用本轮真实可用 ref。evidence.view 仅 full/frequency/ev（以回执提供的 views 为准）；parallel.refs 为两个同底池同菜单已读策略的并列，仅表示读数而非因果对照；knowledge.ids 仅本轮成功教学条目 id，非模型自造来源。missing.code 只能用本轮真实失败回执 code。最多6块，简单数值不必生成排版。不得用布局请求执行求解、切换或改范围。",
].join("\n");
