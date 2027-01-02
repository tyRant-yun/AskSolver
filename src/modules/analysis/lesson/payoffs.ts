import type { LessonRow } from "./model.ts";

type Result = "showdown" | "opponentFold" | "fold";
type Part = { result: Result; rate: number; contribution: number; rows: LessonRow[] };

// Single receipt only. A mixed strategy may contain several actions for
// the same outcome. Aggregate weighted parts before dividing by their mass.
export function payoffGroups(rows: readonly LessonRow[]) {
  const first = rows[0];
  if (!first?.receipt || first.detail?.kind !== "payoff") return;
  const subject = first.detail.subject;
  const map = new Map<Result, Part>();
  const refs = new Set<number>();
  for (const row of rows) {
    const d = row.detail;
    if (
      row.receipt !== first.receipt ||
      d?.kind !== "payoff" ||
      d.subject !== subject ||
      row.unit !== "bb" ||
      refs.has(row.reference) ||
      !(d.percent >= 0 && d.percent <= 100) ||
      !Number.isFinite(row.raw)
    )
      return;
    refs.add(row.reference);
    let part = map.get(d.result);
    if (!part) {
      part = { result: d.result, rate: 0, contribution: 0, rows: [] };
      map.set(d.result, part);
    }
    part.rate += d.percent;
    part.contribution += row.raw;
    part.rows.push(row);
  }
  const parts = [...map.values()];
  if (
    Math.abs(parts.reduce((n, p) => n + p.rate, 0) - 100) > 0.0001 ||
    parts.some((p) => !p.rate && Math.abs(p.contribution) > 1e-8)
  )
    return;
  const values = parts
    .filter((p) => p.rate > 0)
    .sort((a, b) => b.rate - a.rate)
    .map((p) => {
      const net = (p.contribution * 100) / p.rate;
      return { ...p, net: p.rate >= 0.001 && Number.isFinite(net) ? net : undefined };
    });
  if (!values.length) return;
  return { subject, values };
}
