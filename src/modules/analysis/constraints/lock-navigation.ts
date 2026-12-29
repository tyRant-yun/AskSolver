import { z } from "zod";
import { lockPlan, type LockPlan } from "../../../../contracts/research";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { readVisit, type ArchiveVisit } from "../archive-visit";
import { url } from "../study-file-info";
import { comparison } from "./research";
import { at, under } from "./paired-model";

export type Pair = {
  studyId: string;
  path: LockPlan["path"];
  otherStudyId: string;
  otherPath: LockPlan["path"];
};

export function comparisonAt(pair: Pair) {
  return comparison.refine(({ before, after, delta }) =>
    before.studyId === pair.studyId && after.studyId === pair.otherStudyId &&
    before.studyId !== after.studyId &&
    at(before.path, pair.path) && at(after.path, pair.otherPath) &&
    at(before.board, after.board) && before.actor === after.actor &&
    before.potBb === after.potBb && at(before.actions, after.actions) &&
    [before.frequencies, after.frequencies, delta.frequencyPp].every(
      rates => rates === null || rates.length === before.actions.length,
    ),
  );
}

export function lockPair(view: ArchivedStudyView): Pair | undefined {
  const { referenceStudyId, referencePath, referenceRoot } = view.study.provenance;
  if (!view.study.nodeLock || !referenceStudyId || !referencePath || !referenceRoot ||
      referenceStudyId === view.identity || !under(referenceRoot, referencePath)) return;
  return {
    studyId: referenceStudyId, path: referencePath, otherStudyId: view.identity,
    otherPath: referencePath.slice(referenceRoot.length),
  };
}

// The archive URL uses menu offsets. Only the reader can map physical deals
// back to those offsets. Rebuild a local route instead of navigating to a URL
// received from a tool.
export const located = z.object({
  evidence: z.object({ studyId: lockPlan.shape.studyId, path: lockPlan.shape.path }),
  board: z.array(z.string()),
  actions: z.array(z.string()),
  route: z.string(),
});

export function originalPath(
  node: z.infer<typeof located>,
  source: z.infer<typeof comparison>["before"],
) {
  if (node.evidence.studyId !== source.studyId || !at(node.evidence.path, source.path) ||
      !at(node.board, source.board) || !at(node.actions, source.actions)) return;
  const prefix = url(source.studyId);
  const path = node.route === prefix ? "" : node.route.slice((prefix + "&offlinePath=").length);
  if (node.route !== prefix + (path ? "&offlinePath=" + path : "") ||
      path.length > 400 || (path !== "" && !/^\d+(\.\d+){0,95}$/.test(path))) return;
  const indices = path ? path.split(".").map(Number) : [];
  if (indices.length !== source.path.length ||
      source.path.some((step, i) => typeof step === "number" && step !== indices[i])) return;
  return path;
}

export function derivedTarget(
  view: ArchivedStudyView, plan: LockPlan, derived: string,
  root: boolean, source?: ArchiveVisit,
) {
  const original = readVisit(source, view.key, view.path.join("."), view.player);
  const samePoint = !root || plan.path.length === plan.root.length;
  const suffix = samePoint ? plan.path.slice(plan.root.length) : [];
  // Single-node experiments are confined to a street. Never cast a deal to
  // a numeric offset, or borrow a selection at the observation root.
  if (!at(plan.path, view.study.path) || !under(plan.root, plan.path) ||
      plan.studyId !== view.identity || derived === view.identity ||
      suffix.some(step => typeof step !== "number")) return;
  const path = suffix.join(".");
  const archiveVisit = samePoint && original ? {
    ...original, studyId: derived, physical: suffix, path,
  } : undefined;
  return {
    to: url(derived) + (path ? "&offlinePath=" + path : ""),
    state: { archiveVisit, lockOrigin: original },
  };
}
