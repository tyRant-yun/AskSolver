import { z } from "zod";
import type { StudioData } from "./studio-session.ts";
import {
  packLine,
  storedLineSchema,
  unpackLine,
} from "./studio-line-payload.ts";
import { lineStylesSchema } from "./studio-generator.ts";
import { lineLocksSchema } from "./studio-decision-locks.ts";
import type { RangeWeights } from "../study/domain.ts";
import { seatSchema, tableSchema } from "./preflop-table-context.ts";
import { parseRange, readProductWeights } from "./range-text.ts";
import { generatePreset, type Preset } from "./studio-presets.ts";
import { charges, costSchema } from "./studio-costs.ts";
import { lineSchema } from "./studio-scenario.ts";
import {
  parseRangeSnapshot,
  rangeSnapshotId,
  inputFingerprint,
  snapshotDraft,
  type RangeSnapshot,
} from "./studio-snapshot.ts";
import { studyDraftSchema } from "./study-draft.ts";

/** Final heads-up output with the original table identified separately.
 * Match the existing native ExportType name and MIME contract. */
export function snapshotFilename(s: RangeSnapshot) {
  const seats = [s.seats.oop, s.seats.ip]
    .join("-")
    .replaceAll("/", "-")
    .replaceAll("+", "p");
  return (
    [
      "AskSolver-HU-from",
      s.table,
      seats,
      s.line,
      "range",
      s.startStackCbb === null ? "post" : "start",
      (s.startStackCbb ?? s.stackCbb) / 100,
    ].join("-") + "bb.json"
  );
}

export const favoritePrefix = "★ Range · ";
export function favoriteName(raw: string) {
  const name = raw.trim();
  if (!name || name.length > 80 || /[\r\n]/.test(name))
    throw Error("range-favorite-name");
  return favoritePrefix + name;
}
const marker = "\n@asksolver.range-snapshot/1 ";
export function sourceSummary(value: string) {
  return value.split(marker)[0];
}
export function hasSnapshot(value: string) {
  return value.includes(marker);
}

const field = z.string().max(50);
export const recipeSchema = z.strictObject({
  table: tableSchema,
  line: lineSchema.exclude(["custom"]),
  first: seatSchema,
  second: seatSchema,
  coldCaller: seatSchema.optional(),
  sizes: z.strictObject({
    stack: field,
    open: field,
    three: field,
    four: field,
    five: field.optional(),
  }),
  targets: z.partialRecord(
    z.enum([
      "open",
      "call",
      "three",
      "defend",
      "four",
      "last",
      "five",
      "finish",
    ]),
    field,
  ),
  shape: z.enum(["polar", "linear"]),
  slowplay: field,
  stagedSlowplay: z.literal(true).optional(),
  locks: lineLocksSchema.optional(),
  styles: lineStylesSchema.optional(),
  costs: costSchema.optional(),
  feeResponse: z.literal("ranked/1").optional(),
  curveMath: z.literal("binary64/1").optional(),
});
const raw = z.record(z.string().max(4), z.number().min(0).max(10000));
const payloadSchema = z.strictObject({
  codec: z.literal("decimal").optional(),
  identity: z.string().regex(/^[0-9a-f]{64}$/),
  metadata: z.record(z.string(), z.unknown()),
  correction: z.strictObject({ oop: raw, ip: raw }),
  recipe: recipeSchema.optional(),
  recipeId: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  use: z.literal("ranges-only").optional(),
  line: storedLineSchema.optional(),
});

type Draft = ReturnType<typeof snapshotDraft>;
function difference(w: RangeWeights, text: string) {
  const restored = parseRange(text);
  return Object.fromEntries(
    Object.entries(w).filter(([c, v]) => restored[c] !== v),
  );
}
function restore(text: string, correction: RangeWeights, decimal: boolean) {
  const restored = decimal ? parseRange(text) : readProductWeights(text);
  for (const [c, v] of Object.entries(correction)) {
    if ((restored[c] ?? 0) !== (decimal ? v : (v / 100) * 100))
      throw Error("range-favorite-modified");
  }
  return { ...restored, ...correction };
}

/** The study service owns durability and versioning. Keep the draft's two
 * normal percentage fields authoritative. A sparse decimal round-trip
 * correction preserves IEEE-754 values without storing a second strategy. */
export async function favoriteDraft(
  input: unknown,
  recipe?: Preset,
  options: {
    rangesOnly?: boolean;
    line?: StudioData;
    unrakedCopy?: boolean;
  } = {},
) {
  if (recipe && charges(recipe.table, recipe.costs) && !options.unrakedCopy)
    throw Error("range-cost-consent");
  const s = parseRangeSnapshot(input),
    draft = snapshotDraft(s);
  const { oop, ip, ...metadata } = s;
  const identity = await rangeSnapshotId(s);
  const payload = payloadSchema.parse({
    codec: "decimal",
    identity,
    use: options.rangesOnly ? "ranges-only" : undefined,
    line: options.line ? await packLine(options.line, identity) : undefined,
    metadata,
    recipe,
    recipeId: recipe
      ? await inputFingerprint([identity, recipeSchema.parse(recipe)])
      : undefined,
    correction: {
      oop: difference(oop, draft.oop),
      ip: difference(ip, draft.ip),
    },
  });
  const preflopSource = draft.preflopSource + marker + JSON.stringify(payload);
  if (
    preflopSource.length > 100000 ||
    draft.ip.length > 100000 ||
    draft.oop.length > 100000
  )
    throw Error("range-snapshot-size");
  return studyDraftSchema.parse({ ...draft, preflopSource });
}

/** A hand-edited study can still be used explicitly as a custom pair.
 * Never present an earlier source history as a match for different weights. */
export async function readFavorite(
  draft: Pick<
    Draft,
    "preflopSource" | "preflopTableContext" | "oop" | "ip" | "pot" | "stack"
  >,
  purpose: "study" | "source-line" = "study",
) {
  const [summary, body, other] = draft.preflopSource.split(marker);
  if (!body || other !== undefined) throw Error("range-favorite-missing");
  const payload = payloadSchema.safeParse(JSON.parse(body));
  if (!payload.success) throw Error("range-snapshot-invalid");
  const { identity, metadata, correction, recipe } = payload.data;
  const snapshot = parseRangeSnapshot({
    ...metadata,
    oop: restore(draft.oop, correction.oop, payload.data.codec === "decimal"),
    ip: restore(draft.ip, correction.ip, payload.data.codec === "decimal"),
  });
  const expected = snapshotDraft(snapshot);
  const repriced =
    Number(draft.pot) !== snapshot.potCbb / 100 ||
    Number(draft.stack) !== snapshot.stackCbb / 100;
  if (
    summary !== expected.preflopSource ||
    expected.preflopTableContext !== draft.preflopTableContext ||
    (repriced &&
      payload.data.use !== "ranges-only" &&
      purpose !== "source-line") ||
    identity !== (await rangeSnapshotId(snapshot))
  )
    throw Error("range-favorite-modified");
  // A recipe is only a convenience for editing goals. It must reproduce
  // every untouched combination before displaying a model explanation.
  if (recipe) {
    if (
      (recipe.costs || payload.data.recipeId) &&
      payload.data.recipeId !== (await inputFingerprint([identity, recipe]))
    )
      throw Error("range-favorite-modified");
    verifyRecipe(snapshot, generatePreset(recipe).snapshot);
  }
  const line = payload.data.line
    ? await unpackLine(payload.data.line, identity)
    : undefined;
  return {
    snapshot,
    recipe,
    line,
    rangesOnly: repriced || payload.data.use === "ranges-only",
  };
}

export function verifyRecipe(
  snapshot: RangeSnapshot,
  generated: RangeSnapshot,
) {
  if (
    JSON.stringify(generated.history) !== JSON.stringify(snapshot.history) ||
    generated.table !== snapshot.table ||
    generated.potCbb !== snapshot.potCbb ||
    generated.stackCbb !== snapshot.stackCbb ||
    generated.seats.oop !== snapshot.seats.oop ||
    generated.seats.ip !== snapshot.seats.ip ||
    generated.line !== snapshot.line ||
    generated.startStackCbb !== snapshot.startStackCbb
  )
    throw Error("range-favorite-modified");
  for (const side of ["oop", "ip"] as const) {
    const manual = new Set(snapshot.overrides[side]);
    for (const c of new Set([
      ...Object.keys(generated[side]),
      ...Object.keys(snapshot[side]),
    ])) {
      if (
        !manual.has(c) &&
        (generated[side][c] ?? 0) !== (snapshot[side][c] ?? 0)
      )
        throw Error("range-favorite-modified");
    }
  }
}
