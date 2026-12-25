// Score source and solver target are independent of the archive audit flag.
// A subtree still uses the root pot of its own study as denominator.
// A quality threshold is a continuous expectation, not a legal bet amount.
// Do not round a fractional centiblind to the physical betting increment.
export const qualityTargetCbb = (targetPctPot: number, rootPotCbb: number) =>
  (targetPctPot * rootPotCbb) / 100;
export type WorkbenchQuality =
  | { state: "unknown" }
  | {
      state: "met" | "unmet";
      actualPct: number;
      targetPct: number;
      basis: "training" | "physical";
      stop: "time" | "rounds" | "target" | "unknown";
    };

const validNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

// Archive integrity is not a convergence certificate. Trust a solver's
// assessment only when its evidence is internally consistent and tied to
// the actual archive root pot, never the pot at the currently selected node.
export function workbenchQuality(
  receipt: Record<string, unknown> | undefined,
  rootPotBb: number,
  recorded?: { halfCbb?: number | null; targetCbb?: number | null },
): WorkbenchQuality {
  if (!receipt) return { state: "unknown" };
  const { pot, halfCbb, targetCbb, targetMet, scoreSource, stop } = receipt;
  if (
    !validNumber(rootPotBb) ||
    rootPotBb <= 0 ||
    !validNumber(pot) ||
    Math.abs(pot - rootPotBb * 100) > 1e-6 ||
    !validNumber(halfCbb) ||
    halfCbb < 0 ||
    !validNumber(targetCbb) ||
    targetCbb <= 0 ||
    typeof targetMet !== "boolean" ||
    targetMet !== halfCbb <= targetCbb ||
    (scoreSource !== "training" && scoreSource !== "physical") ||
    (validNumber(recorded?.targetCbb) &&
      Math.abs(recorded.targetCbb - targetCbb) > 1e-8) ||
    (receipt.source === "CPU" &&
      validNumber(recorded?.halfCbb) &&
      Math.abs(recorded.halfCbb - halfCbb) > 1e-8)
  )
    return { state: "unknown" };
  return {
    state: targetMet ? "met" : "unmet",
    actualPct: halfCbb / rootPotBb,
    targetPct: targetCbb / rootPotBb,
    basis: scoreSource,
    stop:
      stop === "time" || stop === "rounds" || stop === "target"
        ? stop
        : "unknown",
  };
}
export function studyQuality(
  q: {
    scoreSource?: string | null;
    audited?: boolean;
    targetMet?: boolean | null;
    halfCbb?: number | null;
  },
  rootPotCbb: number,
  locale: "zh-CN" | "en" = "zh-CN",
) {
  const en = locale === "en";
  const source =
    q.scoreSource === "training"
      ? en
        ? "training"
        : "训练"
      : q.audited
        ? en
          ? "archive verified"
          : "存档已复核"
        : q.scoreSource === "physical"
          ? en
            ? "physically re-evaluated"
            : "物理复验"
          : "";
  const target =
    q.targetMet === true
      ? en
        ? "target met"
        : "已达目标"
      : q.targetMet === false
        ? en
          ? "target not met"
          : "未达目标"
        : "";
  const score =
    q.halfCbb == null
      ? ""
      : (en ? "Half NashConv " : "半 NashConv ") +
        (rootPotCbb > 0
          ? ((100 * q.halfCbb) / rootPotCbb).toFixed(3) + "%"
          : q.halfCbb.toFixed(3) + " cbb");
  return [source, target, score].filter(Boolean).join(" · ");
}
