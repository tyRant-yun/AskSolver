import { cardFacts } from "../../../contracts/research-card-facts.ts";
import { researchFocus, type ResearchFocus } from "../../../contracts/research.ts";
import { studyNode, studyRange } from "../../../contracts/solver/offline-study.ts";
import { comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { evidenceIdentity } from "../turn-recovery.ts";

type Dict = Record<string, unknown>;
const obj = (x: unknown): Dict =>
  x && typeof x === "object" && !Array.isArray(x) ? x as Dict : {};
const equal = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
const comboRow = studyRange.shape.rows.element;

// Match the authoritative reader identity before accepting any row or action.
export function position(
  data: unknown,
  expected?: ResearchFocus,
) {
  const r = obj(data), source = obj(r.node ?? data), facts = obj(r.facts);
  const id = evidenceIdentity(data);
  const n = studyNode.safeParse(source).data;
  const focus = researchFocus.safeParse(r.focus).data;
  if (!id || !n || source.studyId !== id.studyId || n.gameId !== id.gameId ||
      source.contextId !== id.contextId || n.kind !== id.kind || n.actor !== id.actor ||
      !equal(n.board,id.board) || !equal(n.path,id.path) || !equal(n.actions,id.actions) ||
      (expected && !equal(researchFocus.parse(expected),focus)) ||
      (focus && (focus.studyId !== id.studyId || focus.seat !== id.seat || !equal(focus.path,id.path))) ||
      (r.seat !== undefined && r.seat !== id.seat)) return;
  const row = comboRow.safeParse(facts.combo ?? data).data;
  if (focus?.combo && (!row || comboKey(row.combo) !== comboKey(focus.combo))) return;
  const cards = cardFacts.safeParse(facts.cardFacts ?? r.cardFacts).data;
  const category = row && cards && cards.combo === row.combo && equal(cards.board,n.board)
    ? cards.classification : undefined;
  const assessment = obj(source.assessment);
  const quality = source.harnessSourceQuality === "not-evaluated" ? "not-evaluated" :
    assessment.audited === true && assessment.scoreSource !== "training" && typeof assessment.targetMet === "boolean"
      ? assessment.targetMet ? "met" : "unmet" : "unknown";
  return { id, view: { quality, combo: category && { made: category.made } } };
}
