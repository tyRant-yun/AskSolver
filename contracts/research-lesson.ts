import { z } from "zod";
import { studyCombo } from "./solver/offline-study.ts";
import { researchFocus, type ResearchFocus } from "./research.ts";
import type { ResearchTrace } from "./research-agent.ts";

// A historical observation only. It cannot convey permissions, an executable
// target, markup, a future prompt or an action to the workbench.
// Keep the lookup key, physical cards and board order unchanged. This is
// only the player-facing order for a pair of hole cards in a reading.
export function readingCombo(combo: string) {
  if (!/^(?:[2-9TJQKA][cdhs]){2}$/.test(combo)) return combo;
  const rank = "AKQJT98765432";
  return rank.indexOf(combo[0]) > rank.indexOf(combo[2]) ? combo.slice(2)+combo.slice(0,2) : combo;
}
export function decimal(v: number, places = 3) {
  if (v !== 0 && Math.abs(v) < 10 ** -places) return v.toExponential(2);
  return String(Number(v.toFixed(places)));
}
export function percent(v: number) {
  if (v > 0 && v < 0.00001) return "<0.001%";
  if (v < 1 && v > 0.99999) return ">99.999%";
  return decimal(100 * v) + "%";
}
const index = z.int().min(1).max(160);
// A detail belongs to the same authenticated sheet as its scalar. A
// likelihood and its weighted contribution always travel together. The
// renderer never extracts an outcome, seat or denominator from a label.
const percentShare=z.number().finite().min(0).max(100);
const madeShares=z.strictObject({worse:percentShare,tie:percentShare,better:percentShare})
  .refine(x=>Math.abs(x.worse+x.tie+x.better-100)<=1e-5);
const detail = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("payoff"),
    subject:z.union([studyCombo,z.literal("range")]),
    result:z.enum(["fold","opponentFold","showdown"]),
    percent:z.number().finite().min(0).max(100),
  }),
  z.strictObject({
    kind:z.literal("response"),
    subject:z.union([studyCombo,z.literal("range")]),
    mass:z.number().finite().positive(),
    compatible:z.number().int().positive().max(1326).optional(),
    made:madeShares.optional(),
    showMade:z.literal(true).optional(),
  }),
]);
export type LessonDetail=z.infer<typeof detail>;

const row = z
  .strictObject({
    reference: index,
    operation: z.enum([
      "view.current",
      "node.inspect",
      "combo.inspect",
      "combo.contributions",
      "range.analyze",
      "range.contrast",
      "range.report",
      "range.lineage",
      "action.response",
      "range.equity",
      "chance.report",
    ]),
    receipt: z.string().regex(/^[0-9a-f]{64}$/),
    label: z
      .string()
      .min(1)
      .max(220)
      .regex(/^[^<>\r\n]+$/u),
    raw: z.number().finite(),
    unit: z.enum(["bb", "pct", "fraction"]),
    percentile: z.int().min(0).max(100).optional(),
    detail: detail.optional(),
  })
  .refine((r) => {
    if(!r.detail) return true;
    if(r.percentile!==undefined) return false;
    if(r.detail.kind==="response")return r.operation==="action.response" && r.unit==="pct" && Number.isFinite((r.raw/100)*r.detail.mass) &&
      (r.detail.subject!=="range"||(!r.detail.made&&!r.detail.compatible)) && (!r.detail.made||r.raw>0) && (!r.detail.showMade||!!r.detail.made);
    return r.unit==="bb" && (r.detail.subject==="range" ? r.operation==="range.report" : r.operation==="combo.contributions") && (r.detail.percent>0 || Math.abs(r.raw)<1e-8);
  })
  .refine((r) =>
    r.unit === "bb"
      ? r.percentile === undefined
      : r.raw >= 0 &&
        r.raw <= (r.unit === "pct" ? 100 : 1) &&
        (r.percentile === undefined || r.operation === "range.equity"),
  );
export const researchLesson = z.strictObject({
  turn: z.uuid(),
  // Only the host can reorder the validated evidence. No action is implied.
  layout: z.literal("guided").optional(),
  revision: z.uuid(),
  focus: researchFocus,
  board: z
    .array(z.string().regex(/^[2-9TJQKA][cdhs]$/))
    .min(3)
    .max(5),
  rows: row.array().min(1).max(160),
  cards: z
    .strictObject({
      kind: z.enum(["action-ev", "frequency", "equity", "range", "chance", "contributions", "line", "response"]),
      references: index.array().min(1).max(64),
    })
    .array()
    .min(1)
    .max(8),
});
export type ResearchLesson = z.infer<typeof researchLesson>;

const samePath = (a: ResearchFocus["path"], b: ResearchFocus["path"]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const key = (s?: string) => s?.match(/../g)?.sort().join("");
export function sameLessonPosition(a: ResearchFocus, b: ResearchFocus | null) {
  return (
    !!b &&
    a.studyId === b.studyId &&
    samePath(a.path, b.path) &&
    a.seat === b.seat &&
    key(a.combo) === key(b.combo) &&
    a.hand === b.hand
  );
}
export function validLesson(v: ResearchLesson, trace?: ResearchTrace) {
  if (!trace || trace.turn !== v.turn || !researchLesson.safeParse(v).success) return false;
  const { focus: f } = v;
  const visible = [...v.board, ...(f.combo?.match(/../g) ?? [])];
  if (new Set(visible).size !== visible.length) return false;
  const matches = (event: ResearchTrace["events"][number]) =>
    event.status === "ok" &&
    (!event.revision || event.revision === v.revision) &&
    event.references.some(
      (r) =>
        r.studyId === f.studyId && samePath(r.path, f.path) && (r.seat === undefined || r.seat === f.seat),
    );
  if (
    !trace.events.some(
      (e) =>
        e.operation === "view.current" &&
        e.revision === v.revision &&
        matches(e) &&
        e.references.some((r) => r.seat === f.seat && key(r.combo) === key(f.combo)),
    )
  )
    return false;
  const byRef = new Map(v.rows.map((r) => [r.reference, r]));
  if (
    byRef.size !== v.rows.length ||
    !v.rows.every((r) =>
      trace.events.some((e) => e.operation === r.operation && e.receiptSha256 === r.receipt && matches(e)),
    )
  )
    return false;
  const used = new Set<number>();
  for (const c of v.cards) {
    if (new Set(c.references).size !== c.references.length) return false;
    for (const ref of c.references) {
      const r = byRef.get(ref);
      if (
        !r ||
        (r.percentile !== undefined && c.kind !== "equity") ||
        (r.detail?.kind==="payoff" && c.kind!=="contributions") ||
        (r.detail?.kind==="response" && c.kind!=="response") ||
        (r.detail && r.detail.subject!=="range" && [r.detail.subject.slice(0,2),r.detail.subject.slice(2)].some(card=>v.board.includes(card))) ||
        (r.unit === "bb" && !["action-ev", "contributions", "chance"].includes(c.kind))
      )
        return false;
      if ((r.operation==="action.response")!==(c.kind==="response") ||
          (c.kind==="line" && r.operation!=="range.lineage")) return false;
      used.add(ref);
    }
  }
  return used.size === byRef.size;
}

// Derive scale and presentation from the stored units, never from model text.
export function lessonProjection(v: ResearchLesson) {
  const references = v.rows.map((r) => {
    const value = r.unit === "pct" ? r.raw / 100 : r.raw;
    return { ...r, value, display: r.unit === "bb" ? decimal(value, 5) + " bb" : percent(value) };
  });
  const byRef = new Map(references.map((r) => [r.reference, r]));
  return {
    ...v.focus,
    ...(v.layout ? {layout:v.layout} : {}),
    board: v.board,
    references,
    cards: v.cards.map((c) => ({
      kind: c.kind,
      canOpen: false,
      rows: c.references.map((i) => byRef.get(i)!),
    })),
  };
}
