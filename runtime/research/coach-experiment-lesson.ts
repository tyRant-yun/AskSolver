import type { SensitivityEvidence } from "../../contracts/research-sensitivity.ts";
import type { PairedBrief } from "../../src/modules/analysis/coach-paired.ts";

// An explicit result click authorizes a lesson about one experiment. Keep
// provenance, the local receipt and physical selections on the desktop.
export function experimentLesson(p: PairedBrief | SensitivityEvidence) {
  const window = {
    referenceRoot: p.referenceRoot,
    qualityBasis: p.qualityBasis,
    rootBoard: p.rootBoard,
    rootPotCbb: p.rootPotCbb,
    actor: p.actor,
    sourceBb: p.sourceBb,
  };
  if (p.version === "asksolver.experiment-plan/1") {
    return {
      experiment: {
        ...window,
        version: p.version,
        baseBb: p.baseBb,
        changes: p.changes.map(({ board, action, hands }) => ({
          board,
          action,
          count: hands.length,
        })),
        hero: p.hero,
        variants: p.variants,
        risk: p.risk,
      },
    };
  }
  const side = ({
    evBb,
    rounds,
    stop,
    targetMet,
    restrictedPct,
    unlockedPct,
  }: PairedBrief["baseline"]) => ({
    evBb,
    rounds,
    stop,
    targetMet,
    restrictedPct,
    unlockedPct,
  });
  return {
    experiment: {
      ...window,
      version: p.version,
      responder: p.responder,
      mode: p.mode,
      units: p.units,
      fixedBb: p.fixedBb,
      deltaBb: p.deltaBb,
      adaptationBb: p.adaptationBb,
      baseline: side(p.baseline),
      locked: side(p.locked),
      bothMet: p.bothMet,
      targetPctPot: p.targetPctPot,
      deltaBoundsBb: p.deltaBoundsBb,
      points: p.points.map(
        ({ path, board, callCbb, potCbb, reach, count, sample }) => ({
          path,
          board,
          callCbb,
          potCbb,
          reach,
          count,
          sampledEdits: sample.map(({ action, from, to }) => ({
            action,
            from,
            to,
          })),
        }),
      ),
      opening: p.opening,
      observations: p.observations,
    },
  };
}

// This is a conservative display gate, not semantic grading. A number even
// from the right report can describe the wrong seat, unit or denominator.
// Show all figures from the verified receipt and request prose from the model.
export function hasLessonFigures(prose: string) {
  return /\p{Nd}/u.test(
    prose.normalize("NFKC").replace(/^[ \t]*\d{1,2}[.)、][ \t]+/gmu, ""),
  );
}
