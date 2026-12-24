import { centibb } from "./river-tree-draft";
import { studyBoard, effectiveStudyRanges } from "./range-text";
import type { StudyDraft } from "./study-templates";

export type SpotDraft = Pick<StudyDraft, "board" | "pot" | "stack" | "model" | "oop" | "ip">;
export type SpotIssue = "pot" | "stack" | "board" | "ranges";
export function isPositiveBb(text: string): boolean {
  try { return centibb(text) > 0; } catch { return false; }
}
export function supportedBoardCount(model: string, n: number): boolean {
  if (model === "general" || model === "compressed") return n >= 3 && n <= 5;
  if (model === "postflop") return n === 3 || n === 4;
  if (model.startsWith("flop")) return n === 3;
  if (model === "turn") return n === 4;
  return n === 5;
}
/** Validate the user-supplied physical inputs before deriving or freezing any solve. */
export function validateStudySpot(draft: SpotDraft) {
  const potCbb = centibb(draft.pot), stackCbb = centibb(draft.stack);
  if (potCbb < 1 || stackCbb < 1) throw Error("请输入正数底池和有效后手 (bb)");
  const board = studyBoard(draft.board);
  if (!supportedBoardCount(draft.model, board.length))
    throw Error("请输入起始街对应数量的不同公共牌");
  const { ranges } = effectiveStudyRanges(draft.oop, draft.ip, draft.board);
  return { board, ranges, potCbb, stackCbb };
}
export function studySpotIssues(draft: SpotDraft): SpotIssue[] {
  const issues: SpotIssue[] = [];
  if (!isPositiveBb(draft.pot)) issues.push("pot");
  if (!isPositiveBb(draft.stack)) issues.push("stack");
  try {
    if (!supportedBoardCount(draft.model, studyBoard(draft.board).length)) issues.push("board");
  } catch { issues.push("board"); }
  if (!draft.oop.trim() || !draft.ip.trim()) {
    issues.push("ranges");
  } else if (!issues.includes("board")) {
    try { effectiveStudyRanges(draft.oop, draft.ip, draft.board); }
    catch { issues.push("ranges"); }
  }
  return issues;
}
