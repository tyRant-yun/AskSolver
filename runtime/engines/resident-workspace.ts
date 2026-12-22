import { z } from "zod";
import { join } from "node:path";
import {
  mkdir,
  readFile,
  writeFile,
  rename,
  rmdir,
  copyFile,
  stat,
  unlink,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { exactFlopWeights } from "../analysis/flop-report-math.ts";

export const originalRanges = z
  .array(
    z.record(
      z.string().regex(/^[2-9TJQKA][cdhs][2-9TJQKA][cdhs]$/),
      z.number().min(0).max(1),
    ),
  )
  .length(2);
type Inputs = {
  board: string[];
  pot: number;
  stack: number;
  ranges: Record<string, number>[];
  streetMenus: Record<string, { bet: string; raise: string }[]>;
  minBet: number;
  raiseCaps?: { flop: number; turn: number; river: number };
};
type Identity = { id: string; manifest: string };
export const savedView = z.object({
  name: z.string().trim().min(1).max(96),
  note: z.string().max(4000),
  path: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("deal"),
          card: z.string().regex(/^[2-9TJQKA][cdhs]$/),
        }),
        z.object({
          kind: z.literal("action"),
          index: z.number().int().min(0).max(255),
        }),
      ]),
    )
    .max(24),
  player: z.union([z.literal(0), z.literal(1)]),
  hero: z.string().max(8),
  metric: z.enum(["strategy", "weight", "equity", "ev"]),
});
async function optional(dir: string, file: string) {
  try {
    return JSON.parse(await readFile(join(dir, file), "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
}
export async function readSaved(dir: string, manifest: string) {
  const state = await optional(dir, "study.json");
  if (!state) return;
  if (state.manifest !== manifest) throw Error("CUDA_REOPEN_FAILED");
  return savedView.parse(state);
}
// Metadata lives beside the immutable policy. Recycling never moves the policy or Study.
export async function inRecycleBin(dir: string, manifest: string) {
  const marker = await optional(dir, "recycled.json");
  if (marker === undefined) return false;
  if (marker?.manifest !== manifest) throw Error("CUDA_REOPEN_FAILED");
  return true;
}
export async function manageResident(
  dir: string,
  key: Identity,
  action: "rename" | "trash" | "restore",
  name?: string,
) {
  const recycled = await inRecycleBin(dir, key.manifest);
  if (action === "rename") {
    if (recycled) throw Error("CUDA_REOPEN_FAILED");
    const current = await readSaved(dir, key.manifest);
    return saveView(
      dir,
      key,
      savedView.parse({
        ...(current ?? {
          note: "",
          path: [],
          player: 0,
          hero: "",
          metric: "strategy",
        }),
        name,
      }),
    );
  }
  if (action === "trash" && !recycled) {
    const tmp = join(dir, randomUUID() + ".tmp");
    try {
      await writeFile(tmp, JSON.stringify({ manifest: key.manifest }), {
        flag: "wx",
      });
      await rename(tmp, join(dir, "recycled.json"));
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }
  if (action === "restore" && recycled)
    await unlink(join(dir, "recycled.json"));
  return { saved: true };
}
export async function saveView(
  dir: string,
  key: Identity,
  view: z.infer<typeof savedView>,
) {
  const tmp = join(dir, randomUUID() + ".json");
  try {
    await writeFile(tmp, JSON.stringify({ ...view, manifest: key.manifest }), {
      flag: "wx",
    });
    await rename(tmp, join(dir, "study.json"));
  } finally {
    await unlink(tmp).catch(() => {});
  }
  return { saved: true };
}
function canonical(r: Record<string, number>, board: string[] = []) {
  return Object.entries(r)
    .filter(
      ([c, w]) =>
        w > 0 && !board.includes(c.slice(0, 2)) && !board.includes(c.slice(2)),
    )
    .sort(([a], [b]) => a.localeCompare(b));
}
export function checkRanges(
  full: Inputs["ranges"],
  input: Pick<Inputs, "board" | "ranges">,
) {
  for (const s of [0, 1])
    if (
      JSON.stringify(canonical(full[s], input.board)) !==
      JSON.stringify(canonical(input.ranges[s]))
    )
      throw Error("CUDA_QUERY_BINDING_FAILED");
}
export async function basis(dir: string, input: Inputs) {
  const data = await optional(dir, "ranges.json");
  if (!data) return;
  const original = originalRanges.parse(data);
  checkRanges(original, input);
  return original;
}
export function comparison(input: Inputs, original?: Inputs["ranges"]) {
  // Historical policies can supply a new, explicitly fixed range pair only.
  // Never infer missing pre-board combos or combine different range pairs.
  const ranges = original ?? input.ranges;
  const weight = exactFlopWeights([ranges[0], ranges[1]]);
  const identity = (i: Inputs, r: Inputs["ranges"]) =>
    JSON.stringify([
      i.stack,
      i.pot,
      i.minBet,
      i.streetMenus,
      i.raiseCaps,
      r.map((x) => canonical(x)),
    ]);
  const anchor = identity(input, ranges);
  return (i: Inputs, r?: Inputs["ranges"]) =>
    identity(i, r ?? i.ranges) === anchor ? weight(i.board) : undefined;
}
export async function exportStudy(
  workspace: string,
  dir: string,
  key: Identity,
) {
  const folder = join(workspace, "gpu-exports"),
    name = key.id + "-" + randomUUID();
  await mkdir(folder, { recursive: true });
  const pending = join(folder, "." + name);
  const files = ["receipt.json", "policy.rlp", "frozen.json"];
  for (const file of ["study.json", "ranges.json", "values.json"]) {
    if (await optional(dir, file)) files.push(file);
  }
  if (files.includes("values.json")) files.push("values.rls");
  let bytes = 0;
  await mkdir(pending);
  try {
    for (const file of files) {
      const from = join(dir, file),
        to = join(pending, file);
      await copyFile(from, to);
      const size = (await stat(from)).size;
      if (size !== (await stat(to)).size) throw Error("CUDA_REOPEN_FAILED");
      bytes += size;
    }
    await rename(pending, join(folder, name));
    return { folder: join(folder, name), bytes };
  } catch (error) {
    for (const file of files) await unlink(join(pending, file)).catch(() => {});
    await rmdir(pending).catch(() => {});
    throw Error("CUDA_EXPORT_FAILED");
  }
}
