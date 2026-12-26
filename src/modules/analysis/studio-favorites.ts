import { z } from "zod";
import type { RangeWeights } from "../study/domain.ts";
import { seatSchema, tableSchema } from "./preflop-table-context.ts";
import { parseRange } from "./range-text.ts";
import { generatePreset, type Preset } from "./studio-presets.ts";
import { lineSchema } from "./studio-scenario.ts";
import {
  parseRangeSnapshot,
  rangeSnapshotId,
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
const recipeSchema = z.strictObject({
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
  }),
  targets: z.partialRecord(
    z.enum(["open", "call", "three", "defend", "four", "last"]),
    field,
  ),
  shape: z.enum(["polar", "linear"]),
  slowplay: field,
});
const raw = z.record(z.string().max(4), z.number().min(0).max(10000));
const payloadSchema = z.strictObject({
  identity: z.string().regex(/^[0-9a-f]{64}$/),
  metadata: z.record(z.string(), z.unknown()),
  correction: z.strictObject({ oop: raw, ip: raw }),
  recipe: recipeSchema.optional(),
});

type Draft = ReturnType<typeof snapshotDraft>;
function difference(w: RangeWeights, text: string) {
  const restored = parseRange(text);
  return Object.fromEntries(
    Object.entries(w).filter(([c, v]) => restored[c] !== v),
  );
}
function restore(text: string, correction: RangeWeights) {
  const restored = parseRange(text);
  for (const [c, v] of Object.entries(correction)) {
    if ((restored[c] ?? 0) !== (v / 100) * 100)
      throw Error("range-favorite-modified");
  }
  return { ...restored, ...correction };
}

/** The study service owns durability and versioning. Keep the draft's two
 * normal percentage fields authoritative. A sparse decimal round-trip
 * correction preserves IEEE-754 values without storing a second strategy. */
export async function favoriteDraft(input: unknown, recipe?: Preset) {
  const s = parseRangeSnapshot(input),
    draft = snapshotDraft(s);
  const { oop, ip, ...metadata } = s;
  const payload = payloadSchema.parse({
    identity: await rangeSnapshotId(s),
    metadata,
    recipe,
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
) {
  const [summary, body, other] = draft.preflopSource.split(marker);
  if (!body || other !== undefined) throw Error("range-favorite-missing");
  const payload = payloadSchema.safeParse(JSON.parse(body));
  if (!payload.success) throw Error("range-snapshot-invalid");
  const { identity, metadata, correction, recipe } = payload.data;
  const snapshot = parseRangeSnapshot({
    ...metadata,
    oop: restore(draft.oop, correction.oop),
    ip: restore(draft.ip, correction.ip),
  });
  const expected = snapshotDraft(snapshot);
  if (
    summary !== expected.preflopSource ||
    expected.preflopTableContext !== draft.preflopTableContext ||
    Number(draft.pot) !== snapshot.potCbb / 100 ||
    Number(draft.stack) !== snapshot.stackCbb / 100 ||
    identity !== (await rangeSnapshotId(snapshot))
  )
    throw Error("range-favorite-modified");
  // A recipe is only a convenience for editing goals. It must reproduce
  // every untouched combination before displaying a model explanation.
  if (recipe) {
    const generated = generatePreset(recipe).snapshot;
    if (
      JSON.stringify(generated.history) !== JSON.stringify(snapshot.history) ||
      generated.table !== snapshot.table ||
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
  return { snapshot, recipe };
}
