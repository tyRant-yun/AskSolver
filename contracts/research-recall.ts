import { z } from "zod";
import { coachReading } from "./research-steps.ts";
import { coachGroupReading } from "./research-coach.ts";
import {
  answerCoverage,
  sha,
  harnessDenominators,
} from "./research-harness.ts";

// Keep local numbers and units separate from the small hints in model history.
// No attempt ID, authorization, prompt, private reasoning or live UI state.
export const archiveByteLimit = 24576;
export const readingArchive = z
  .strictObject({
    version: z.literal("coach-sources/1"),
    units: harnessDenominators,
    missing: answerCoverage.shape.missing,
    facts: coachReading.array().max(6),
    groups: coachGroupReading.array().max(6),
    omitted: z.number().int().min(0).max(12),
  })
  .refine((r) => {
    const rows = [...r.facts, ...r.groups];
    return (
      new Set(rows.map((x) => x.ref.receiptSha256)).size === rows.length &&
      (rows.length + r.omitted > 0 || r.missing.length > 0) &&
      new TextEncoder().encode(JSON.stringify(r)).byteLength <= archiveByteLimit
    );
  });
export type ReadingArchive = z.infer<typeof readingArchive>;
export const recheckHint = z.strictObject({
  receipts: sha.array().max(3),
  pending: answerCoverage.shape.missing.max(4),
});
export type RecheckHint = z.infer<typeof recheckHint>;
