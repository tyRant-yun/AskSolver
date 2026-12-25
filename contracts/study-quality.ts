// Score source and solver target are independent of the archive audit flag.
// A subtree still uses the root pot of its own study as denominator.
// A quality threshold is a continuous expectation, not a legal bet amount.
// Do not round a fractional centiblind to the physical betting increment.
export const qualityTargetCbb = (targetPctPot: number, rootPotCbb: number) =>
  (targetPctPot * rootPotCbb) / 100;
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
