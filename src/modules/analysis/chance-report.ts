import type { ProductLocale } from "../../../contracts/product-locale";
import {
  actionLabel,
  nodeActionSizeContext,
  type ActionSizeContext,
} from "./action-label";
import { z } from "zod";
import { turnPathSchema } from "../../../contracts/solver/turn.ts";
import {
  summarizeRange,
  type RangeDistributionSeries,
} from "./range-distribution";
import { actionComposition } from "./workbench-data";

export const chanceReportViewSchema = z
  .object({
    path: turnPathSchema,
    labels: z.array(z.string().max(80)).max(24),
    sort: z.enum(["card", "probability", "ev0", "ev1", "eq0", "eq1"]),
    descending: z.boolean(),
  })
  .strict();
export type ChanceReportView = z.infer<typeof chanceReportViewSchema>;
export type ChanceReportRow = {
  card: string;
  probability: number | null;
  status: string;
  ev0: number | null;
  ev1: number | null;
  eq0: number | null;
  eq1: number | null;
  actions: { action: string; frequency: number | null }[];
  sizeContext?: ActionSizeContext;
};
export function reportRow(
  card: string,
  probability: number | null,
  series: RangeDistributionSeries[],
  actions: string[],
  actor: number | null,
): ChanceReportRow {
  const summaries = series.map((v) => summarizeRange(v.rows));
  const complete = series.map(
    (v, i) =>
      v.rows.every(
        (row) =>
          row.conditionalProbability !== null &&
          Number.isFinite(row.conditionalProbability) &&
          row.conditionalProbability >= 0,
      ) && Math.abs(summaries[i].mass - 1) < 1e-6,
  );
  const rows = actor === null ? [] : series[actor].rows;
  return {
    card,
    probability,
    status:
      probability === 0
        ? "零发牌概率"
        : probability === null
          ? "到达概率未知"
          : complete.every(Boolean)
            ? "已查询"
            : "条件范围不完整/零到达",
    ev0: complete[0] ? summaries[0].meanEvBb : null,
    ev1: complete[1] ? summaries[1].meanEvBb : null,
    eq0: complete[0] ? summaries[0].meanEquity : null,
    eq1: complete[1] ? summaries[1].meanEquity : null,
    actions: actions.map((action, i) => {
      const value = actionComposition(
        rows.map((v) => ({ ...v, allocation: v.allocation ?? null })),
        [i],
      );
      return {
        action,
        frequency:
          value.selectedMass !== null &&
          value.totalMass !== null &&
          value.totalMass > 0
            ? value.selectedMass / value.totalMass
            : null,
      };
    }),
  };
}
/** No renormalization over successful rows: an incomplete positive-probability domain has no cross-card mean. */
export function chanceReportMean(
  rows: ChanceReportRow[],
  domainSize: number,
  key: "ev0" | "ev1" | "eq0" | "eq1",
) {
  const mass = rows.reduce((n, row) => n + (row.probability ?? 0), 0);
  if (
    rows.length !== domainSize ||
    Math.abs(mass - 1) > 1e-6 ||
    rows.some(
      (row) =>
        row.probability === null ||
        (row.probability > 0 && (row[key] === null || row.status !== "已查询")),
    )
  )
    return null;
  return rows.reduce(
    (n, row) => n + (row.probability === 0 ? 0 : row.probability! * row[key]!),
    0,
  );
}

/** Reports cache native units; only presentation depends on the hand's current blind. */
export function displayChanceReportRow(
  row: ChanceReportRow,
  model: string | undefined,
  bigBlind: number,
  locale: ProductLocale = "zh-CN",
) {
  const scale = 100 / bigBlind;
  const context = row.sizeContext
    ? nodeActionSizeContext(model, row.sizeContext, bigBlind)
    : { bigBlind, actor: null, potBb: 0, investedBb: [] };
  return {
    ...row,
    ev0: row.ev0 === null ? null : row.ev0 * scale,
    ev1: row.ev1 === null ? null : row.ev1 * scale,
    actions: row.actions.map((v) => ({
      ...v,
      label: actionLabel(v.action, context, locale),
    })),
  };
}
