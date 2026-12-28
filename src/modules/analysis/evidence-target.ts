import type { Visual } from "../../../contracts/research-agent";
import type { ResearchFocus } from "../../../contracts/research";
import type { PresentationCommand } from "./presentation";

// The user can navigate only to a product view whose semantic evidence supports
// that route. The local runtime still rechecks archive, path, actor and reach.
export function evidenceTarget(v: Visual) {
  if (v.kind === "preview") return;
  const node = { studyId: v.studyId, path: v.path };
  if (v.kind === "chance") return v.coverage === "physical-deals"
    ? undefined : { ...node, panel: "report" as const };
  if (v.kind === "range")
    return v.matrixAvailable
      ? { ...node, panel: v.contributions && v.board.length >= 4 ? ("ev" as const) : ("strategy" as const), seat: v.seat }
      : undefined;
  return {
    ...node,
    panel:
      (v.parts || v.contributions) && v.board.length >= 4 ? ("ev" as const) : ("strategy" as const),
    seat: v.seat,
    combo: v.combo,
  };
}

// Archive index strings are renderer coordinates. User-facing research path
// contains actual public cards and must be compared in its own coordinate space.
export function matchesLocatedFocus(
  shown: ResearchFocus | null,
  command: PresentationCommand,
  semanticPath: ResearchFocus["path"],
) {
  return (
    !!shown &&
    shown.studyId === command.study.slice(6) &&
    JSON.stringify(shown.path) === JSON.stringify(semanticPath) &&
    shown.panel === command.panel &&
    (command.seat === undefined || shown.seat === command.seat) &&
    (!command.hand || (shown.hand === command.hand && !shown.combo)) &&
    (!command.combo ||
      shown.combo?.match(/../g)?.sort().join("") ===
        command.combo.match(/../g)?.sort().join(""))
  );
}
