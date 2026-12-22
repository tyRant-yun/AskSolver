import { actionLabel, type ActionSizeContext } from "./action-label";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import type { ResultRow } from "./ResultViews";

export function formatNodePercent(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.001) return "<0.1%";
  return `${(100 * value).toFixed(1)}%`;
}

export function formatNodeEv(value: number | null | undefined) {
  return value == null || !Number.isFinite(value)
    ? "—"
    : `${value.toFixed(2)} bb`;
}

/** Keep node indices and absolute frequencies when presenting observed actions. */
export function comboStrategyEntries(
  row: Pick<ResultRow, "allocation" | "actionEvBb">,
  actions: readonly string[],
  sizeContext?: ActionSizeContext,
) {
  return actionDisplayOrder(actions).flatMap(({ action, index }) => {
    const frequency = row.allocation?.[index];
    if (
      frequency == null ||
      !Number.isFinite(frequency) ||
      frequency <= 0 ||
      frequency > 1
    )
      return [];
    const label = actionLabel(action, sizeContext);
    const [name, potSize] = label.split(" · ");
    return [
      {
        action,
        label,
        name,
        potSize,
        frequency,
        color: actionPaint(action, actions),
        evBb: row.actionEvBb?.[index],
      },
    ];
  });
}
