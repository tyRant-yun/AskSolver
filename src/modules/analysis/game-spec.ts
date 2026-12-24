import { minimumBetCbb } from "../../../contracts/solver/game-spec.ts";
import { effectiveStudyRanges } from "./range-text.ts";
import { centibb } from "./river-tree-draft.ts";
import type { StudyDraft } from "./study-templates.ts";

/** Shared physical inputs for new multistreet studies. Each worker lowers its own menu rule profile. */
export function compileGameSpec(draft: StudyDraft) {
  const { board, ranges } = effectiveStudyRanges(
    draft.oop,
    draft.ip,
    draft.board,
  );
  const potCbb = centibb(draft.pot),
    stackCbb = centibb(draft.stack);
  if (board.length < 3 || board.length > 5 || potCbb < 1 || stackCbb < 1)
    throw Error("请填写 3 至 5 张公共牌、底池及后手");
  return {
    board,
    potCbb,
    stackCbb,
    minBetCbb: minimumBetCbb,
    ranges: ranges.map(({ weights }) =>
      Object.fromEntries(
        Object.entries(weights).map(([combo, w]) => [combo, w / 10000]),
      ),
    ),
    streetMenus: draft.streetMenus,
  };
}
