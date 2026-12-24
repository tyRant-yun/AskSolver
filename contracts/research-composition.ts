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
  /不要.*(?:图|表)|只(?:要|读|给).*数字|no chart|just (?:the )?number/i.test(q);
export const crossResearchIntent = (q: string) =>
  /两(?:份|个)?(?:档|研究)|不同(?:档|研究)|控制档|派生档|对照档|原档|two (?:studies|archives)|different (?:studies|archives)/i.test(
    q,
  );
export const comparisonIntent = (q: string) =>
  /比较|对比|对照|差值|变化了多少|compare|versus|\bvs\b/i.test(q);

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
    crossResearchIntent(q) ||
    noChart(q)
  )
    return;
  const ev = /\bEV\b|期望(?:值|收益)|亏(?:很?多|多少)|价值差/i.test(q);
  const frequency = /频率|概率|frequency|probability/i.test(q);
  if (ev === frequency) return;
  if (ev && v.combo && v.actionEv?.some((x) => x != null)) return "ev" as const;
  if (frequency) return "frequency" as const;
}
