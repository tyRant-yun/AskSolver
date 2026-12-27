import { z } from "zod";
import { handByCombo, type RangeWeights } from "../study/domain.ts";
import { seatSchema, tableSchema } from "./preflop-table-context.ts";
import {
  effectiveRange,
  rangeText,
  requireCompatibleRanges,
  studyBoard,
} from "./range-text.ts";
import { newStudyDraft } from "./study-draft.ts";
import {
  actionSchema,
  lineSchema,
  spotTableContext,
  verifySpot,
} from "./studio-scenario.ts";

const cbb = z.int().positive().max(1_000_000);
const combo = z.string().refine((c) => Object.hasOwn(handByCombo, c));
const weights = z.record(combo, z.number().min(0).max(10000));
const changed = z
  .array(combo)
  .max(1326)
  .refine((keys) => new Set(keys).size === keys.length);
const snapshotSchema = z.strictObject({
  format: z.literal("asksolver.range-snapshot/1"),
  table: tableSchema,
  line: lineSchema,
  seats: z.strictObject({ oop: seatSchema, ip: seatSchema }),
  startStackCbb: cbb.nullable(),
  potCbb: cbb,
  stackCbb: cbb,
  anteCbb: z.literal(0),
  rake: z.literal("none"),
  history: z.array(actionSchema).max(12),
  oop: weights,
  ip: weights,
  source: z.strictObject({
    kind: z.enum(["manual", "heuristic", "imported"]),
    label: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[^\r\n]+$/),
  }),
  overrides: z.strictObject({ oop: changed, ip: changed }),
});

export type RangeSnapshot = z.infer<typeof snapshotSchema>;

function livePair({ oop, ip }: RangeSnapshot, board: readonly string[]) {
  const left = effectiveRange(oop, board),
    right = effectiveRange(ip, board);
  requireCompatibleRanges([left, right]);
  return { oop: left.weights, ip: right.weights };
}

/** A validated research input, never evidence of policy quality or origin.
 * Weights already include every upstream action by the same player. */
export function parseRangeSnapshot(input: unknown): RangeSnapshot {
  if (typeof input === "string" && input.length > 512 * 1024)
    throw Error("range-snapshot-size");
  const value = snapshotSchema.safeParse(
    typeof input === "string" ? JSON.parse(input) : input,
  );
  if (!value.success) throw Error("range-snapshot-invalid");
  verifySpot(value.data);
  livePair(value.data, []);
  return value.data;
}

export function effectiveSnapshotRanges(
  input: unknown,
  board: readonly string[],
): { oop: RangeWeights; ip: RangeWeights } {
  if (
    !Array.isArray(board) ||
    board.some(
      (card) => typeof card !== "string" || !/^[2-9TJQKA][cdhs]$/.test(card),
    )
  )
    throw Error("range-snapshot-board");
  studyBoard(board.join(" "));
  return livePair(parseRangeSnapshot(input), board);
}

export function snapshotDraft(input: unknown) {
  const s = parseRangeSnapshot(input);
  const actions = s.history
    .map((x) => x.seat + " " + x.action + " " + x.toCbb / 100)
    .join(" → ");
  const title =
    s.table +
    " " +
    s.seats.oop +
    " vs " +
    s.seats.ip +
    " · " +
    s.line.toUpperCase();
  return {
    ...newStudyDraft,
    name: title,
    pot: String(s.potCbb / 100),
    stack: String(s.stackCbb / 100),
    oop: rangeText(s.oop),
    ip: rangeText(s.ip),
    preflopTableContext: JSON.stringify(spotTableContext(s)),
    preflopSource: [
      "Range Studio",
      title,
      s.source.kind,
      s.source.label,
      actions,
      "0 ante · 0 rake",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

// The identity covers the unblocked input and its provenance. This is for
// equality checks, not a signature or a product solution ID.
export async function rangeSnapshotId(input: unknown) {
  const snapshot = parseRangeSnapshot(input);
  for (const side of ["oop", "ip"] as const) {
    snapshot[side] = Object.fromEntries(
      Object.keys(snapshot[side])
        .sort()
        .map((key) => [key, snapshot[side][key]]),
    );
    snapshot.overrides[side].sort();
  }
  return inputFingerprint(snapshot);
}

export async function inputFingerprint(input: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Convert once at the Practice boundary. No sample, private cards or
 * evaluation are produced here. The consumer still owns authorization. */
export function practiceRangeSource(input: unknown, board: readonly string[]) {
  if (board.length < 3 || board.length > 5) throw Error("range-snapshot-board");
  const s = parseRangeSnapshot(input);
  const { oop, ip } = effectiveSnapshotRanges(s, board);
  function fractions(raw: RangeWeights) {
    return Object.fromEntries(
      Object.entries(raw).map(([key, value]) => {
        const fraction = value / 10000;
        if (value > 0 && fraction === 0)
          throw Error("range-snapshot-underflow");
        return [key, fraction];
      }),
    );
  }
  const ranges: [RangeWeights, RangeWeights] = [fractions(oop), fractions(ip)];
  const stacksCbb: [number, number] = [s.stackCbb, s.stackCbb];
  return {
    kind: "ranges" as const,
    board: [...board],
    potCbb: s.potCbb,
    stacksCbb,
    ranges,
  };
}
