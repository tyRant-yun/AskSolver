import type { ResearchFocus } from "../../../contracts/research";
import type { TurnPath } from "../../../contracts/solver/turn";

type Source = { id: string; manifest: string };
type VerifiedView = Source & {
  evaluationState: string;
  evaluation?: { studyDigest?: string };
};

// Only readEvaluation's archive-backed result authenticates the same board,
// actor, amounts and action order. RLP identifiers and live EV are not Full IDs.
export function residentResearchFocus(
  session: Source,
  view: VerifiedView | undefined,
  path: TurnPath,
  seat: 0 | 1,
  unavailable: boolean,
  hand?: string,
): Omit<ResearchFocus, "panel" | "combo"> | undefined {
  const studyId = view?.evaluation?.studyDigest;
  if (
    unavailable ||
    view?.id !== session.id ||
    view.manifest !== session.manifest ||
    view.evaluationState !== "ready" ||
    !studyId ||
    !/^[0-9a-f]{64}$/.test(studyId)
  )
    return;
  return {
    studyId,
    path: path.map((step) => (step.kind === "deal" ? step.card : step.index)),
    seat,
    ...(hand ? { hand } : {}),
  };
}
