import { z } from "zod";
import { handClasses, type RangeWeights } from "../study/domain.ts";
import { compareRanges } from "./studio-pair.ts";
import { inputFingerprint } from "./studio-snapshot.ts";
import { effectiveRange, studyBoard } from "./range-text.ts";
import {
  inspectWorkspace,
  openWorkspace,
  saveWorkspace,
} from "./studio-workspace.ts";

export type Version = NonNullable<
  Awaited<ReturnType<typeof inspectWorkspace>>["file"]
>;
export const maxVersions = 8;
export const versionBytes = 4 * 1024 * 1024;
const format = "asksolver.range-versions/1";
const packSchema = z.strictObject({
  format: z.literal(format),
  items: z.array(z.unknown()).min(1).max(maxVersions),
  identity: z.string().regex(/^[a-f0-9]{64}$/),
});

export function versionName(raw: string) {
  const name = raw.trim();
  if (!name || name.length > 80 || /[\r\n]/.test(raw))
    throw Error("range-version-name");
  return name;
}
export async function renameVersion(v: Version, name: string) {
  const step = await openWorkspace(JSON.stringify(v));
  return saveWorkspace(step, versionName(name));
}
export function addVersions(
  current: readonly Version[],
  incoming: readonly Version[],
) {
  const next = [...current];
  for (const item of incoming) {
    const name = versionName(item.name).normalize("NFC");
    if (next.some((x) => x.identity === item.identity)) continue;
    if (next.some((x) => x.name.normalize("NFC") === name))
      throw Error("range-version-duplicate");
    if (next.length >= maxVersions) throw Error("range-version-full");
    next.push(item);
  }
  return next;
}
const digest = (items: readonly Version[]) =>
  inputFingerprint([format, items.map((x) => x.identity)]);
function checkSize(text: string) {
  if (
    text.length > versionBytes ||
    new TextEncoder().encode(text).length > versionBytes
  )
    throw Error("range-version-size");
}
export async function versionPack(items: readonly Version[]) {
  if (!items.length || addVersions([], items).length !== items.length)
    throw Error("range-version-invalid");
  const pack = { format, items, identity: await digest(items) };
  checkSize(JSON.stringify(pack));
  return pack;
}

// Validate every member and the ordering before returning any of them. Never use
// the outer digest in place of an inner recipe, reach or source-line check.
export async function readVersions(
  raw: string,
  fallbackName: string,
): Promise<Version[]> {
  checkSize(raw);
  try {
    const input = JSON.parse(raw);
    if (input?.format !== format) {
      const { step, file } = await inspectWorkspace(raw);
      if (file?.name) {
        versionName(file.name);
        return [file];
      }
      return [await saveWorkspace(step, versionName(fallbackName))];
    }
    const pack = packSchema.parse(input);
    const items: Version[] = [];
    for (const source of pack.items) {
      const { file } = await inspectWorkspace(JSON.stringify(source));
      if (!file) throw Error("range-version-invalid");
      items.push(file);
    }
    if (
      addVersions([], items).length !== items.length ||
      pack.identity !== (await digest(items))
    )
      throw Error("range-version-invalid");
    return items;
  } catch {
    throw Error("range-version-invalid");
  }
}

// Compare identical physical cards. A suit exchange with unchanged class mean
// must count as both an addition and a removal, even for rare positive reach.
export function compareVersions(
  weights: readonly RangeWeights[],
  reference: number,
  cards: readonly string[],
) {
  if (!Number.isInteger(reference) || !weights[reference])
    throw Error("range-version-reference");
  const board = studyBoard(cards.join(" "));
  const possible = ((52 - board.length) * (51 - board.length)) / 2;
  const ranges = weights.map((w) => effectiveRange(w, board).weights);
  const anchor = ranges[reference];
  const moves = handClasses.map(() => 0);
  const columns = ranges.map((w, i) => {
    const { added, removed, hands } = compareRanges(anchor, w);
    for (const h of hands) moves[h.index] = Math.max(moves[h.index], h.change);
    let mass = 0,
      blocked = 0,
      common = 0;
    for (const [key, value] of Object.entries(weights[i])) {
      const live = w[key] ?? 0;
      mass += live;
      if (!live) blocked += value;
      common += Math.min(live, anchor[key] ?? 0);
    }
    return {
      mass: mass / 10000,
      blocked: blocked / 10000,
      common: common / 10000,
      added,
      removed,
      coverage: (mass / 10000 / possible) * 100,
    };
  });
  const rows = handClasses
    .map(({ label, combos }, index) => {
      const live = combos.filter(
        (c) => !board.includes(c.slice(0, 2)) && !board.includes(c.slice(2)),
      );
      return {
        label,
        combos: live,
        count: live.length,
        change: moves[index],
        masses: ranges.map(
          (w) => live.reduce((sum, c) => sum + (w[c] ?? 0), 0) / 10000,
        ),
      };
    })
    .sort((a, b) => b.change - a.change);
  return { possible, columns, rows };
}
