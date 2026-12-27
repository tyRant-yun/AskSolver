import { z } from "zod";
import { lineNote, type LineNote } from "./research-study-note.ts";
import { action, card, digest, hand, path, seat } from "./research-paired.ts";

const run = z.strictObject({
  jobId: z.uuid(),
  evidence: digest.optional(),
  note: lineNote,
});
export function samePicks(a: string[], b: string[]) {
  return a.length === b.length && a.every((v) => b.includes(v));
}
// A notebook entry is only a hint for finding a comparable job. The reader
// separately checks the completed plans and all their original weights.
export function comparableNotes(a: LineNote, b: LineNote) {
  return (
    a.focus.studyId === b.focus.studyId &&
    !a.contrast &&
    !b.contrast &&
    a.fromStudyRoot === b.fromStudyRoot &&
    a.receipt === b.receipt &&
    a.options.opponent === b.options.opponent &&
    a.reduction !== b.reduction &&
    samePicks(a.choice.turn, b.choice.turn) &&
    samePicks(a.choice.river, b.choice.river)
  );
}
export const responseRequest = z
  .strictObject({
    action: z.literal("response-sheet"),
    studyId: digest,
    street: z.enum(["turn", "river"]),
    move: action,
    runs: run.array().min(1).max(2),
  })
  .refine(
    (q) =>
      q.runs.every((v) => v.note.focus.studyId === q.studyId) &&
      (q.runs.length === 1 ||
        (q.runs[0].jobId !== q.runs[1].jobId &&
          comparableNotes(q.runs[0].note, q.runs[1].note))),
  );
export type ResponseRequest = z.infer<typeof responseRequest>;

const prob = z
  .number()
  .min(0)
  .max(1 + 1e-8);
const row = z.strictObject({
  combo: hand,
  mass: z.number().positive(),
  frequency: prob,
  evBb: z.number().nullable(),
});
const side = z
  .strictObject({
    reach: prob,
    frequency: prob.nullable(),
    rows: row.array().max(1326),
  })
  .refine((s) => {
    if (!s.reach) return s.frequency === null && !s.rows.length;
    if (s.frequency === null || !s.rows.length) return false;
    const unique = new Set(
      s.rows.map((r) =>
        [r.combo.slice(0, 2), r.combo.slice(2)].sort().join(""),
      ),
    );
    if (unique.size !== s.rows.length) return false;
    let total = 0,
      used = 0;
    for (const r of s.rows) {
      total += r.mass;
      used += r.mass * r.frequency;
    }
    return Math.abs(used / total - s.frequency) < 1e-8;
  });
const compared = z.strictObject({
  jobId: z.uuid(),
  evidence: digest,
  reduction: lineNote.shape.reduction,
  locked: side,
  evBb: z.number(),
  fixedBb: z.number(),
  deltaBb: z.number(),
  adaptationBb: z.number(),
});
export const responseSheet = z
  .strictObject({
    version: z.literal("coach-response/1"),
    studyId: digest,
    root: path,
    engineCommit: z.string().regex(/^[a-f0-9]{40}$/),
    policy: digest,
    board: card.array().min(4).max(5),
    path,
    seat,
    potCbb: z.number().int().positive(),
    callCbb: z.number().int().positive(),
    menu: action.array().min(2).max(256),
    move: action,
    source: side,
    baseline: side,
    baseBb: z.number(),
    runs: compared.array().min(1).max(2),
  })
  .refine(
    (s) =>
      s.menu.includes(s.move) &&
      new Set(s.menu).size === s.menu.length &&
      s.runs.every(
        (r) =>
          Math.abs(r.evBb - s.baseBb - r.deltaBb) < 1e-8 &&
          Math.abs(r.evBb - r.fixedBb - r.adaptationBb) < 1e-8,
      ) &&
      [s.source, s.baseline, ...s.runs.map((r) => r.locked)].every((v) =>
        v.rows.every(
          (r) =>
            new Set([...s.board, r.combo.slice(0, 2), r.combo.slice(2)])
              .size ===
            s.board.length + 2,
        ),
      ),
  );
export type ResponseSheet = z.infer<typeof responseSheet>;
export type ResponseSide = ResponseSheet["source"];
export function checkResponse(q: ResponseRequest, raw: unknown) {
  const s = responseSheet.parse(raw);
  if (
    s.studyId !== q.studyId ||
    s.move !== q.move ||
    s.board.length !== (q.street === "turn" ? 4 : 5) ||
    s.runs.length !== q.runs.length ||
    !q.runs.every(
      ({ jobId, evidence, note }, i) =>
        s.runs[i].jobId === jobId &&
        (!evidence || evidence === s.runs[i].evidence) &&
        !note.contrast &&
        (note.fromStudyRoot
          ? !s.root.length
          : q.street !== "turn" ||
            JSON.stringify(s.root) === JSON.stringify(s.path.slice(0, -1))) &&
        s.seat !== note.options.opponent &&
        note.reduction === s.runs[i].reduction &&
        (!note.options.turn || s.board[3] === note.options.turn) &&
        (q.street !== "river" ||
          !note.options.river ||
          s.board[4] === note.options.river),
    )
  )
    throw Error("RESPONSE_MISMATCH");
  return s;
}
