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

import {
  fallbackView,
  comparisonIntent,
  readingComparison,
  asksBothCombos,
  chanceIntent,
  organizeComparison,
  noChart,
  crossResearchIntent,
} from "../../contracts/research-composition.ts";
import type { ResearchFocus } from "../../contracts/research.ts";

type Event = ResearchTrace["events"][number];
const qRoot = (q: string) => /根节点|首注|root/i.test(q);
const source = (e: Event | undefined) =>
  e?.status === "ok" && e.receiptSha256
    ? { seq: e.seq, receiptSha256: e.receiptSha256 }
    : undefined;

// Some providers emit the layout as a regular JSON code sample, without
// the reserved fence. A stray declaration is neither prose nor consent to
// render it. Keep arbitrary example JSON and other Markdown intact.
function withoutStrayLayout(answer:string) {
  function stray(body:string){
    if(!/"blocks"\s*:/.test(body)||!/"version"\s*:/.test(body))return false;
    try{
      const v:unknown=JSON.parse(body.trim());
      if(typeof v!=="object"||!v||!("version" in v)||!("blocks" in v))return false;
      return v.version===1 && Array.isArray(v.blocks) &&
        v.blocks.some(b=>typeof b==="object"&&b!==null&&["evidence","knowledge"].includes(b.kind));
    }catch{return false}
  }
  const unwrapped=answer.replace(
    /^[ \t]*\x60{3}(?:json)?[ \t]*\r?\n([\s\S]*?)^[ \t]*\x60{3}[ \t]*\r?$/gim,
    (code,body)=>stray(body)?"":code
  );
  return unwrapped.replace(/^[ \t]*(?:\x60)?(\{[^\n]*\})(?:\x60)?[ \t]*\r?$/gm,
    (line,body)=>stray(body)?"":line);
}

// Optional, final-answer-only declaration; model prose remains a normal
// Markdown answer. Never interpret model-supplied values or HTML as UI.
export function extractPresentation(answer: string): {
  answer: string;
  plan?: PresentationPlan;
} {
  const fence = /^```asksolver-ui[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm;
  const blocks = [...answer.matchAll(fence)];
  const remainder = withoutStrayLayout(answer.replace(fence, ""));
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
    .replace(/^\s*Local teaching references \(separate from this study[’']s solver results\) · [^\n]*$/gim, "")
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
  function compose(
    plan: PresentationPlan | undefined,
    trace: ResearchTrace,
    visuals: Visual[],
    question: string,
    focus?: ResearchFocus | null,
  ) {
    if (noChart(question)) return;
    const valid = compile(plan, trace, visuals);
    if (valid) return organizeComparison(valid, trace, visuals, question);
    // Application fallback is derived from the same live bound receipts as model layout.
    const rows = visuals.flatMap((v) => {
      const binding = bindings.get(v);
      return binding ? [{ v, ref: binding.id }] : [];
    });
    let blocks: PresentationPlan["blocks"] = [];
    if (chanceIntent(question) && focus) {
      const chance = rows.filter(
        ({ v }) =>
          v.kind === "chance" &&
          v.studyId === focus.studyId &&
          JSON.stringify(v.path.slice(0, focus.path.length)) ===
            JSON.stringify(focus.path),
      );
      if (chance.length === 1)
        blocks = [{ kind: "evidence", ref: chance[0].ref, view: "full" }];
    }
    if (!blocks.length && comparisonIntent(question)) {
      const candidates = rows.flatMap((a, i) =>
        rows.slice(i + 1).flatMap((b) => {
          if (a.v.kind !== "strategy" || b.v.kind !== "strategy") return [];
          const kind = readingComparison(a.v, b.v, trace);
          if (
            !kind ||
            (kind === "combos" && !asksBothCombos(question, a.v, b.v)) ||
            (kind === "observed" && !crossResearchIntent(question))
          )
            return [];
          return [
            {
              refs: [a.ref, b.ref],
              path: a.v.path,
              studies: [a.v.studyId, b.v.studyId],
              kind,
            },
          ];
        }),
      );
      const distinctStudies = new Set(candidates.flatMap((x) => x.studies));
      const pairs = candidates.filter(
        (x) =>
          x.kind === "combos" || x.kind === "checked" || x.kind === "observed",
      );
      if (pairs.length === 1)
        blocks = [{ kind: "parallel", refs: pairs[0].refs }];
      // The common two-study window can expose root + one corresponding target node.
      // Do not select from ambiguous additional studies or several possible descendants.
      else if (
        crossResearchIntent(question) &&
        focus &&
        pairs.length === 2 &&
        pairs.every(
          (x) => x.kind !== "combos" && x.studies.includes(focus.studyId),
        ) &&
        distinctStudies.size === 2 &&
        qRoot(question) &&
        pairs.filter(
          (x) => JSON.stringify(x.path) === JSON.stringify(focus.path),
        ).length === 1
      ) {
        pairs.sort((a, b) => a.path.length - b.path.length);
        blocks = pairs.map((pair) => ({ kind: "parallel", refs: pair.refs }));
      }
    }
    if (!blocks.length) {
      const matching = rows.flatMap(({ v, ref }) => {
        const view = fallbackView(question, focus, v);
        return view ? [{ kind: "evidence" as const, ref, view }] : [];
      });
      if (matching.length === 1) blocks = matching;
    }
    if (
      !blocks.length &&
      comparisonIntent(question) &&
      crossResearchIntent(question)
    ) {
      const failures = trace.events.filter(
        (e) => e.operation === "node.compare" && e.status !== "ok" && e.code,
      );
      if (failures.length === 1 && failures[0].code)
        blocks = [{ kind: "missing", code: failures[0].code }];
    }
    if (!blocks.length) return;
    const built = compile({ version: 1, blocks }, trace, visuals);
    return built && { ...built, origin: "application" as const };
  }
  return { bindVisual, bindKnowledge, offer, compile, compose };
}

// Kept separate from provider configuration and research budget. It can be
// included in the final synthesis prompt after the transport is ready.
export const presentationInstructions = [
  "用生成式界面帮助玩家读懂这手牌。解释具体行动、范围分工、混合或盈亏时，有匹配回执就主动在文末编排 asksolver-ui。第一块放本轮目标手牌 full（对比范围频率和动作 EV）或明确对照，原理用相关知识块。正文完整推导，指出图里要对照哪两项，不照抄表格。纯查数、只要文字或无匹配证据可省略。",
  "从当前成功回执的 presentationEvidence 数组取 ref（包括 line_read 的 hand.presentationEvidence），证据必须对应本次讨论的手牌和节点。不要引用前轮或未取得的编号。",
  "讲解时选择实际工作台：决策/频率/权益看策略与手牌，转牌河牌EV构成看ev面板，发牌报告看report；先查证身份，说明该画面中哪项证据与扑克概念有关。若用户未要求切换且当前画面已经正确，留在原处，讲清看哪一列即可；未知目标或不支持的视图不要伪称已展示。明确要求调出仍须取得工作台实际展示回执。",
  "如可帮助理解，可在回答末尾附一个 asksolver-ui 围栏 JSON（无解释代码、URL、数据、任意文本或计算），例如：",
  '{"version":1,"blocks":[{"kind":"evidence","ref":"e2","view":"frequency"},{"kind":"evidence","ref":"e2","view":"ev"},{"kind":"knowledge","ids":["mixing"]}]}',
  "围栏首行必须是三个反引号加 asksolver-ui，末行三个反引号。",
  "以上编号仅为格式示例，必须用本轮真实可用 ref。evidence.view 仅 full/frequency/ev（以回执提供的 views 为准）；parallel.refs 为两个同底池同菜单已读策略的并列，仅表示读数而非因果对照；knowledge.ids 仅本轮成功教学条目 id，非模型自造来源。missing.code 只能用本轮真实失败回执 code。最多6块，简单数值不必生成排版。不得用布局请求执行求解、切换或改范围。",
].join("\n");
