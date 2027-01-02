import {
  validPresentation,
  type ResearchTrace,
  type Visual,
} from "./research-agent";
import type { ResearchPresentation } from "./research-presentation";
import type { ResearchFocus } from "./research";

type Strategy = Extract<Visual, { kind: "strategy" }>;
const key = (x: unknown) => JSON.stringify(x);
const sameNode = (
  a: { studyId: string; path: unknown },
  b: { studyId: string; path: unknown },
) => a.studyId === b.studyId && key(a.path) === key(b.path);
const pair = (x?: string) => x?.match(/../g)?.sort().join("");
// A compare receipt confirms alignment, not the cause of any differences.
export function alignedComparison(
  a: Strategy,
  b: Strategy,
  trace: ResearchTrace,
) {
  if (
    a.studyId === b.studyId ||
    a.seat !== b.seat ||
    pair(a.combo) !== pair(b.combo) ||
    key(a.path) !== key(b.path) ||
    key(a.board) !== key(b.board) ||
    key(a.actions) !== key(b.actions) ||
    a.potBb !== b.potBb
  )
    return false;
  return trace.events.some(
    (e) =>
      e.operation === "node.compare" &&
      e.status === "ok" &&
      !!e.receiptSha256 &&
      e.references.some((r) => sameNode(r, a)) &&
      e.references.some((r) => sameNode(r, b)),
  );
}
export const noChart = (q: string) =>
  /(?:不要|不用|(?<![区分性特个识差级])别|无需|禁止)[^。！？\n]*(?:图|表)|(?:只|仅)(?:要|读|给|看|用|报|显示)[^。！？\n]{0,12}(?:数字|文字|文本|数值)|no charts?|(?:text|numbers?) only|just (?:the )?number/i.test(q);
export const crossResearchIntent = (q: string) =>
  /两(?:份|个)?(?:档|研究)|不同(?:档|研究)|控制档|派生档|对照档|原档|two (?:studies|archives)|different (?:studies|archives)/i.test(
    q,
  );
export const comparisonIntent = (q: string) =>
  /比较|对比|对照|区别|区分|差值|变化了多少|compare|versus|\bvs\b/i.test(q);

// Same context in the compact receipt, not a guess from a study title or board.
const sameShape = (a: Strategy, b: Strategy) =>
  a.seat === b.seat &&
  key(a.path) === key(b.path) &&
  key(a.board) === key(b.board) &&
  a.potBb === b.potBb &&
  key(a.actions) === key(b.actions);
const currentRead = (v: Strategy, trace: ResearchTrace, ops: string[]) =>
  trace.events.some(
    (e) =>
      e.status === "ok" &&
      !!e.receiptSha256 &&
      ops.includes(e.operation) &&
      e.references.some(
        (r) =>
          sameNode(r, v) &&
          (r.seat === undefined || r.seat === v.seat) &&
          pair(r.combo) === pair(v.combo),
      ),
  );
export function readingComparison(
  a: Strategy,
  b: Strategy,
  trace: ResearchTrace,
) {
  if (!sameShape(a, b)) return;
  if (alignedComparison(a, b, trace)) return "checked" as const;
  if (
    a.studyId === b.studyId &&
    a.combo &&
    b.combo &&
    pair(a.combo) !== pair(b.combo) &&
    currentRead(a, trace, [
      "view.current",
      "combo.inspect",
      "combo.contributions",
    ]) &&
    currentRead(b, trace, [
      "view.current",
      "combo.inspect",
      "combo.contributions",
    ])
  )
    return "combos" as const;
  if (
    a.studyId !== b.studyId &&
    !a.combo &&
    !b.combo &&
    a.comparisonWindow &&
    a.comparisonWindow === b.comparisonWindow &&
    currentRead(a, trace, ["node.inspect"]) &&
    currentRead(b, trace, ["node.inspect"]) &&
    !trace.events.some(
      (e) => e.operation === "node.compare" && e.status !== "ok",
    )
  )
    return "observed" as const;
}
export function asksBothCombos(q: string, a: Strategy, b: Strategy) {
  if (!a.combo || !b.combo || !comparisonIntent(q) || noChart(q)) return false;
  const combos = [...q.matchAll(/[2-9TJQKA][cdhs][2-9TJQKA][cdhs]/gi)].map(
    (m) =>
      pair(
        m[0].replace(
          /([2-9tjqka])([cdhs])/gi,
          (_, r, s) => r.toUpperCase() + s.toLowerCase(),
        ),
      ),
  );
  return combos.includes(pair(a.combo)) && combos.includes(pair(b.combo));
}
export function retainInitialComparison(
  q: string,
  a: Visual,
  b: Visual,
  trace: ResearchTrace,
) {
  return (
    a.kind === "strategy" &&
    b.kind === "strategy" &&
    asksBothCombos(q, a, b) &&
    readingComparison(a, b, trace) === "combos"
  );
}
export const chanceIntent = (q: string) =>
  /公共牌报告|发牌概率|出张概率|转牌出张|河牌出张|chance report|runout probability/i.test(
    q,
  );

// Recompose only an already verified model plan, never interpret its prose as a receipt.
export function organizeComparison(
  p: ResearchPresentation,
  trace: ResearchTrace,
  visuals: Visual[],
  question: string,
): ResearchPresentation {
  if (
    noChart(question) ||
    !comparisonIntent(question) ||
    !validPresentation(p, trace, visuals)
  )
    return p;
  const selected = p.plan.blocks.flatMap((b, i) =>
    b.kind === "evidence" && b.view === "frequency" ? [{ b, i }] : [],
  );
  if (selected.length !== 2) return p;
  const [x, y] = selected;
  const get = (ref: string) =>
    visuals[p.visuals.find((v) => v.id === ref)?.visualIndex ?? -1];
  const a = get(x.b.ref),
    b = get(y.b.ref);
  if (
    a?.kind !== "strategy" ||
    b?.kind !== "strategy" ||
    !alignedComparison(a, b, trace)
  )
    return p;
  const result: ResearchPresentation = {
    ...p,
    origin: "application",
    plan: {
      version: 1,
      blocks: p.plan.blocks.flatMap((block, i) =>
        i === x.i
          ? [{ kind: "parallel", refs: [x.b.ref, y.b.ref] }]
          : i === y.i
            ? []
            : [block],
      ),
    },
  };
  return validPresentation(result, trace, visuals) ? result : p;
}

// Narrow no-plan fallback: exactly one matching current-turn bound receipt.
// An ambiguous comparison or unspecified target must not choose a chart on our behalf.
export function fallbackView(
  q: string,
  focus: ResearchFocus | null | undefined,
  v: Visual,
) {
  if (
    !focus ||
    v.kind !== "strategy" ||
    !sameNode(v, focus) ||
    v.seat !== focus.seat ||
    pair(v.combo) !== pair(focus.combo) ||
    (comparisonIntent(q) &&
      crossResearchIntent(q) &&
      !/当前|这手|本手|current/i.test(q)) ||
    noChart(q)
  )
    return;
  const ev = /\bEV\b|期望(?:值|收益)|亏(?:很?多|多少)|价值差/i.test(q);
  const frequency =
    /频率|概率|实际策略|行动策略|策略(?:及|和|与)|frequency|probability|strategy/i.test(
      q,
    ) && !/不是频率|非频率|not frequency/i.test(q);
  if (chanceIntent(q)) return;
  if (!ev && !frequency && v.combo && v.strategy?.length === v.actions.length &&
      /为什么|为何|为啥|怎么|舍得|点开|调出|换成|赔率|权益|胜率|亏|赚钱|跟注|满池|过牌|弃牌|下注|[能该要]接|\b(?:why|should|equity|odds|bluff|call|fold|check|bet)\b/i.test(q))
    return v.actionEv?.some(x=>x!=null) ? "full" as const : "frequency" as const;
  if (ev && frequency && v.combo && v.actionEv?.some((x) => x != null))
    return "full" as const;
  if (ev && v.combo && v.actionEv?.some((x) => x != null)) return "ev" as const;
  if (frequency) return "frequency" as const;
}
