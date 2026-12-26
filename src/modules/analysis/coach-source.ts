import { z } from "zod";
import {
  physicalBoard,
  sha,
  mass,
} from "../../../contracts/research-harness.ts";
import { practiceTeachingSchema } from "../play/practice-evidence.ts";
import { tableSchema, seatSchema } from "./preflop-table-context.ts";
import { actionSchema, lineSchema } from "./studio-scenario.ts";

export const teachingTarget = z.strictObject({
  handId: z.uuid(),
  decision: z.int().min(0).max(299),
});
export const sourceInput = z.discriminatedUnion("kind", [
  teachingTarget.extend({ kind: z.literal("practice") }),
  z.strictObject({
    kind: z.literal("range"),
    json: z
      .string()
      .min(2)
      .max(512 * 1024),
    board: physicalBoard,
  }),
]);
export const sourceCaps = z.strictObject({
  version: z.literal("coach-source/1"),
  practice: z.boolean(),
  range: z.literal("asksolver.range-snapshot/1"),
});
export const attachedSource = z.strictObject({
  source: sourceInput,
  receipt: sha,
});
const count = z.int().min(1).max(1326);
const side = z.strictObject({
  inputCount: count,
  effectiveCount: count,
  inputWeight: mass,
  effectiveWeight: mass,
});
const rangePacket = z.strictObject({
  kind: z.literal("range"),
  snapshotId: sha,
  board: physicalBoard,
  table: tableSchema,
  line: lineSchema,
  seats: z.strictObject({ oop: seatSchema, ip: seatSchema }),
  history: actionSchema.array().max(12),
  source: z.enum(["manual", "heuristic", "imported"]),
  potCbb: z.int().positive(),
  stackCbb: z.int().positive(),
  anteCbb: z.literal(0),
  rake: z.literal("none"),
  oop: side,
  ip: side,
  compatiblePairs: z
    .int()
    .positive()
    .max(1326 * 1326),
  jointMass: z.number().positive(),
});
export const sourcePreview = z.strictObject({
  receipt: sha,
  packet: z.discriminatedUnion("kind", [
    rangePacket,
    z.strictObject({
      kind: z.literal("practice"),
      review: practiceTeachingSchema,
    }),
  ]),
});
export type SourceInput = z.infer<typeof sourceInput>;
export type SourcePreview = z.infer<typeof sourcePreview>;
export type AttachedSource = z.infer<typeof attachedSource>;
export type TeachingTarget = z.infer<typeof teachingTarget>;

// A clicked reference is the only cross-page input. Never accept a score,
// a private hand or a target workspace from the route.
export function teachingFromRoute(raw: unknown) {
  return z.object({ coachTeaching: teachingTarget }).safeParse(raw).data
    ?.coachTeaching;
}

export function sameSource(source: SourceInput, preview: SourcePreview) {
  const p = preview.packet;
  return source.kind === "practice"
    ? p.kind === "practice" &&
        p.review.handId === source.handId &&
        p.review.decision === source.decision
    : p.kind === "range" &&
        JSON.stringify(p.board) === JSON.stringify(source.board);
}
