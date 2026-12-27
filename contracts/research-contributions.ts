import { z } from "zod";
import { researchFocus } from "./research.ts";
import { physicalBoard, actionId } from "./research-harness.ts";

export const EVReportRequest = z
  .strictObject({
    action: z.literal("read-contributions"),
    focus: researchFocus,
    board: physicalBoard,
    subject: z.enum(["combo", "range"]),
  })
  .refine(
    (r) => r.board.length >= 4 && (r.subject === "range" || !!r.focus.combo),
  );
export type EVReportRequest = z.infer<typeof EVReportRequest>;

const part = z.strictObject({
  action: z.int().min(0).max(31),
  outcome: z.enum(["fold", "opponentFold", "showdown"]),
  probability: z.number().min(0).max(1.0000001),
  ev: z.number(),
});
export const partsSchema = part.array().min(1).max(96);
const weight = z.number().min(0).max(1.0000001);
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
// Same limits as the source reader. These are arithmetic consistency
// checks, never a convergence certificate or a player grading threshold.
export const closeReportEv = (a: number, b: number) =>
  Math.abs(a - b) <= 0.001 + Math.abs(b) * 1e-5;
export const contributionSheet = z
  .strictObject({
    version: z.literal("coach-contributions/1"),
    key: z.string().regex(/^study-[a-f0-9]{64}$/),
    path: z
      .string()
      .max(384)
      .regex(/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2}))*$|^$/),
    physicalPath: researchFocus.shape.path,
    board: physicalBoard,
    seat: researchFocus.shape.seat,
    combo: z
      .string()
      .regex(/^(?:[2-9TJQKA][cdhs]){2}$/)
      .nullable(),
    actions: actionId.array().min(1).max(32),
    weights: weight.array().min(1).max(32),
    fixed: z.boolean(),
    parts: partsSchema,
    nodeEv: z.number(),
    totalEv: z.number(),
  })
  .refine((s) => {
    const deals = s.physicalPath.filter((v) => typeof v === "string");
    if (
      deals.length > 2 ||
      !deals.every((v, i) => s.board[s.board.length - deals.length + i] === v)
    )
      return false;
    const indices = s.path ? s.path.split(".").map(Number) : [];
    if (
      s.board.length < 4 ||
      indices.length !== s.physicalPath.length ||
      s.physicalPath.some((v, i) =>
        typeof v === "number" ? indices[i] !== v : !s.board.includes(v),
      ) ||
      s.actions.length !== s.weights.length ||
      new Set(s.actions).size !== s.actions.length
    )
      return false;
    if (
      s.combo &&
      new Set([...s.board, s.combo.slice(0, 2), s.combo.slice(2)]).size !==
        s.board.length + 2
    )
      return false;
    const buckets = new Set<string>(),
      mass = s.actions.map(() => 0);
    for (const p of s.parts) {
      const id = p.action + ":" + p.outcome;
      if (
        p.action >= mass.length ||
        buckets.has(id) ||
        (!p.probability && p.ev !== 0)
      )
        return false;
      buckets.add(id);
      mass[p.action] += p.probability;
    }
    return (
      Math.abs(sum(mass) - 1) <= 1e-7 &&
      mass.every((v, i) => Math.abs(v - s.weights[i]) <= 1e-7) &&
      closeReportEv(sum(s.parts.map((p) => p.ev)), s.totalEv) &&
      closeReportEv(s.totalEv, s.nodeEv)
    );
  });
export type ContributionSheet = z.infer<typeof contributionSheet>;
const comboKey = (s: string | null | undefined) =>
  s?.match(/../g)?.sort().join("") ?? null;
export function matchesSheet(
  s: ContributionSheet,
  q: {
    studyId: string;
    path: (number | string)[];
    seat: 0 | 1;
    combo?: string | null;
  },
  board: string[],
) {
  return (
    s.key === "study-" + q.studyId &&
    JSON.stringify(s.physicalPath) === JSON.stringify(q.path) &&
    s.seat === q.seat &&
    comboKey(s.combo) === comboKey(q.combo) &&
    JSON.stringify(board) === JSON.stringify(s.board)
  );
}
export function verifyRequestedSheet(q: EVReportRequest, raw: unknown) {
  const report = contributionSheet.parse(raw);
  if (
    !matchesSheet(
      report,
      { ...q.focus, combo: q.subject === "combo" ? q.focus.combo : null },
      q.board,
    )
  )
    throw Error("EV_REPORT_MISMATCH");
  return report;
}
