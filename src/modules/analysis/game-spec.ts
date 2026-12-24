import { minimumBetCbb } from "../../../contracts/solver/game-spec.ts";
import { validateStudySpot } from "./study-input-validation.ts";
import type { StudyDraft } from "./study-templates.ts";

/** Shared physical inputs for new multistreet studies. Each worker lowers its own menu rule profile. */
export function compileGameSpec(draft: StudyDraft) {
  const { board, ranges, potCbb, stackCbb } = validateStudySpot(draft);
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
