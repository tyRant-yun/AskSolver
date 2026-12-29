import { z } from "zod";
import type { ArchivedStudyView } from "../../../contracts/solver/offline-turn-source";
import type { ResultRow } from "./ResultViews";
import { comboKey, handComboDetails } from "./workbench-data";

// Navigation hints only. Do not carry values, answers, grants or display receipts
// between entries. A deal's menu offset is not its physical card.
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const visit = z.object({
  studyId: z.string().regex(/^[a-f0-9]{64}$/),
  path: z
    .string()
    .max(400)
    .regex(/^(\d+(\.\d+){0,95})?$/),
  physical: z.array(z.union([card, z.number().int().nonnegative()])).max(96),
  board: z.array(card).min(3).max(5),
  seat: z.union([z.literal(0), z.literal(1)]),
  hand: z
    .string()
    .regex(/^[2-9TJQKA]{2}[os]?$/)
    .optional(),
  combo: z
    .string()
    .regex(/^([2-9TJQKA][cdhs]){2}$/)
    .optional(),
});
export type ArchiveVisit = z.infer<typeof visit>;
export type Inspection = Pick<ArchiveVisit, "hand" | "combo">;

export function readVisit(
  state: unknown,
  study: string,
  path: string | null,
  seat?: 0 | 1,
) {
  const parsed = visit.safeParse(state);
  if (!parsed.success) return;
  const v = parsed.data;
  if (
    "study-" + v.studyId !== study ||
    v.path !== (path ?? "") ||
    (seat !== undefined && seat !== v.seat)
  )
    return;
  return v;
}

export function restoreInspection(
  v: ArchiveVisit | undefined,
  view: ArchivedStudyView,
  rows: ResultRow[],
): Inspection {
  if (
    !v?.hand ||
    view.kind !== "decision" ||
    view.identity !== v.studyId ||
    view.path.join(".") !== v.path ||
    view.player !== v.seat ||
    JSON.stringify(view.study.path) !== JSON.stringify(v.physical) ||
    JSON.stringify(view.publicBoard) !== JSON.stringify(v.board)
  )
    return {};
  const options = handComboDetails(v.hand, rows, view.publicBoard);
  if (!v.combo) return options.some((o) => o.reachable) ? { hand: v.hand } : {};
  const key = comboKey(v.combo);
  const match = options.find((o) => o.reachable && comboKey(o.combo) === key);
  return match ? { hand: v.hand, combo: match.combo } : {};
}

// The library persists only a path. Its explicit Resume link can restore a
// selection in this renderer when the library still points to the same node.
const recent = new Map<string, ArchiveVisit>();
export function rememberVisit(item: ArchiveVisit) {
  recent.delete(item.studyId);
  recent.set(item.studyId, item);
  if (recent.size > 24) recent.delete(recent.keys().next().value!);
}

export function resumeVisit(studyId: string, path: string) {
  const item = recent.get(studyId);
  return item?.path === path ? item : undefined;
}

type Save = (key: string, path: string) => Promise<unknown>;

// Serialize per manifest, across reader remounts. Skip overtaken queued writes,
// but never assume aborting an in-flight POST undoes the server's write.
export function positionWriter(save: Save) {
  const pending = new Map<string, { path: string; done: Promise<boolean> }>();
  return (key: string, path: string) => {
    const previous = pending.get(key);
    if (previous?.path === path) return previous.done;
    const job = {
      path,
      done: Promise.resolve(previous?.done).then(async (): Promise<boolean> => {
        if (pending.get(key) !== job) return false;
        try {
          const ack = await save(key, path);
          return (
            !!ack &&
            typeof ack === "object" &&
            "path" in ack &&
            ack.path === path
          );
        } catch {
          return false;
        } finally {
          if (pending.get(key) === job) pending.delete(key);
        }
      }),
    };
    pending.set(key, job);
    return job.done;
  };
}
