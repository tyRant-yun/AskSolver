import {projectConditionalFrequency,conditionalFrequencyLabel} from "./conditional-frequency-display";
import type { ProductLocale } from "../../../contracts/product-locale";
import { actionPresentation, type ActionSizeContext } from "./action-label";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import type { ResultRow } from "./ResultViews";

export { formatNodePercent, formatNodeEv } from "./result-display";

/** Keep node indices and absolute frequencies when presenting observed actions. */
export function comboStrategyEntries(
  row: Pick<ResultRow, "allocation" | "actionEvBb">,
  actions: readonly string[],
  sizeContext?: ActionSizeContext,
  locale: ProductLocale = "zh-CN",
  raw = true,
) {
  const display=projectConditionalFrequency(row.allocation,actions.length,raw);
  return actionDisplayOrder(actions).flatMap(({ action, index }) => {
    const frequency = display.values[index];
    if (
      frequency == null ||
      !Number.isFinite(frequency) ||
      frequency <= 0 ||
      frequency > 1
    )
      return [];
    const { name, label, size: potSize, compactSize, raise } = actionPresentation(action, sizeContext, locale);
    return [
      {
        action,
        label,
        name,
        potSize,
        raiseSize: raise ? compactSize : undefined,
        frequency,
        originalFrequency:row.allocation?.[index],
        displayLabel:conditionalFrequencyLabel(display,index),
        color: actionPaint(action, actions),
        evBb: row.actionEvBb?.[index],
      },
    ];
  });
}
