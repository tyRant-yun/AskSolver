import { z } from "zod";
import {
  canonicalNodeTarget,
  physicalBoard,
} from "../../../contracts/research-harness.ts";
import {
  handClass,
  rangeAnalyzeResult,
  type RangeAnalyzeQuery,
} from "../../../contracts/research-matrix.ts";
import { comboHand, comboKey } from "./workbench-data.ts";

export const inspectClass = canonicalNodeTarget.extend({
  action: z.literal("inspect-class"),
  board: physicalBoard,
  hand: handClass,
  values: z.boolean().optional(),
});
export type ClassSelection = z.infer<typeof inspectClass>;

// One bounded projection. Positive rows are exhaustive for a single class
// (at most twelve). The engine samples only one example per unavailable state.
export function classQuery(q: ClassSelection): RangeAnalyzeQuery {
  return {
    studyId: q.studyId,
    seat: q.seat,
    path: q.path,
    includeValues: q.values === true,
    sampleLimit: 12,
    groups: [
      {
        id: "selected",
        filter: { allOf: [{ kind: "hand-class", hands: [q.hand] }] },
      },
    ],
  };
}
export function checkClass(q: ClassSelection, raw: unknown) {
  const result = rangeAnalyzeResult.parse(raw);
  const i = result.proof.identity,
    g = result.groups[0],
    seen = new Set<string>();
  const board = new Set(q.board);
  const physical = q.hand.length === 2 ? 6 : q.hand.endsWith("s") ? 4 : 12;
  if (
    i.studyId !== q.studyId ||
    i.seat !== q.seat ||
    JSON.stringify(i.path) !== JSON.stringify(q.path) ||
    JSON.stringify(i.board) !== JSON.stringify(q.board) ||
    result.groups.length !== 1 ||
    g.id !== "selected" ||
    JSON.stringify(g.filter) !==
      JSON.stringify(classQuery(q).groups[0].filter) ||
    g.coverage.physical !== physical ||
    g.samples.some((s) => {
      const key = comboKey(s.combo),
        blocked = !!key.match(/../g)?.some((c) => board.has(c));
      if (
        seen.has(key) ||
        comboHand(key) !== q.hand ||
        blocked !== (s.availability === "blocked") ||
        (s.availability === "available" && i.actor !== q.seat)
      )
        return true;
      seen.add(key);
      return false;
    }) ||
    g.samples.filter((s) => s.jointMass !== null && s.jointMass > 0).length !==
      g.coverage.positive
  )
    throw Error("组合证据与原档、公共牌或席位不符。");
  return result;
}
