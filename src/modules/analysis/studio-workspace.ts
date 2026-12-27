import { z } from "zod";
import { recipeSchema, verifyRecipe } from "./studio-favorites.ts";
import {
  inputFingerprint,
  parseRangeSnapshot,
  rangeSnapshotId,
} from "./studio-snapshot.ts";
import {
  packLine,
  storedLineSchema,
  unpackLine,
} from "./studio-line-payload.ts";
import { attachLine } from "./studio-handoff.ts";
import { loadedStep, type SceneStep } from "./studio-scene.ts";

/** Standalone range files carry a reproducible recipe and history. Their
 * outer format must never be accepted as a Practice or Solver input. */
const id = z.string().regex(/^[a-f0-9]{64}$/);
export const workspaceFormat = "asksolver.range-workspace/1";
const workspaceSchema = z.strictObject({
  format: z.literal(workspaceFormat),
  name: z
    .string()
    .max(80)
    .regex(/^[^\r\n]*$/),
  snapshot: z.unknown(),
  snapshotId: id,
  recipe: recipeSchema.optional(),
  origin: z.unknown().optional(),
  line: storedLineSchema.optional(),
  identity: id,
});
const originOf = ({ plan }: SceneStep) =>
  plan ? { spot: plan.spot, costs: plan.costs } : undefined;
const fingerprint = ({
  format,
  name,
  snapshotId,
  recipe,
  origin,
  line,
}: Omit<z.infer<typeof workspaceSchema>, "identity">) =>
  inputFingerprint([format, name, snapshotId, recipe, origin, line]);

export async function saveWorkspace(step: SceneStep, name = "") {
  const snapshot = parseRangeSnapshot(step.snapshot);
  const snapshotId = await rangeSnapshotId(snapshot);
  const recipe =
    step.form.line === "custom" ? undefined : recipeSchema.parse(step.form);
  const check = loadedStep(snapshot, recipe);
  if (check.plan) verifyRecipe(snapshot, check.plan.snapshot);
  if (step.editingLine) attachLine(check, step.editingLine);
  const body = {
    format: workspaceFormat as typeof workspaceFormat,
    name: name.trim(),
    snapshot,
    snapshotId,
    recipe,
    origin: originOf(check),
    line: step.editingLine
      ? await packLine(step.editingLine, snapshotId)
      : undefined,
  };
  const file = { ...body, identity: await fingerprint(body) };
  if (!workspaceSchema.safeParse(file).success)
    throw Error("range-workspace-modified");
  if (new TextEncoder().encode(JSON.stringify(file)).length > 512 * 1024)
    throw Error("range-snapshot-size");
  return file;
}

export async function openWorkspace(raw: string) {
  return (await inspectWorkspace(raw)).step;
}
export async function inspectWorkspace(raw: string) {
  if (
    raw.length > 512 * 1024 ||
    new TextEncoder().encode(raw).length > 512 * 1024
  )
    throw Error("range-snapshot-size");
  const value = JSON.parse(raw);
  if (value?.format !== workspaceFormat)
    return { step: loadedStep(parseRangeSnapshot(value)), file: undefined };
  try {
    const file = workspaceSchema.parse(value);
    const snapshot = parseRangeSnapshot(file.snapshot);
    if (
      file.snapshotId !== (await rangeSnapshotId(snapshot)) ||
      file.identity !== (await fingerprint(file))
    )
      throw Error("range-workspace-modified");
    const step = loadedStep(snapshot, file.recipe);
    if (JSON.stringify(originOf(step)) !== JSON.stringify(file.origin))
      throw Error("range-workspace-modified");
    if (step.plan) verifyRecipe(snapshot, step.plan.snapshot);
    if (file.line)
      attachLine(step, await unpackLine(file.line, file.snapshotId));
    return { step, file: { ...file, snapshot } };
  } catch {
    throw Error("range-workspace-modified");
  }
}
