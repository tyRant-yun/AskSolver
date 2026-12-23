// Score source and solver target are independent of the archive audit flag.
// A subtree still uses the root pot of its own study as denominator.
export function studyQuality(
  q: {
    scoreSource?: string | null;
    audited?: boolean;
    targetMet?: boolean | null;
    halfCbb?: number | null;
  },
  rootPotCbb: number,
) {
  const source =
    q.scoreSource === "training"
      ? "训练"
      : q.audited
        ? "存档已复核"
        : q.scoreSource === "physical"
          ? "物理复验"
          : "";
  const target =
    q.targetMet === true ? "已达目标" : q.targetMet === false ? "未达目标" : "";
  const score =
    q.halfCbb == null
      ? ""
      : "半 NashConv " +
        (rootPotCbb > 0
          ? ((100 * q.halfCbb) / rootPotCbb).toFixed(3) + "%"
          : q.halfCbb.toFixed(3) + " cbb");
  return [source, target, score].filter(Boolean).join(" · ");
}
