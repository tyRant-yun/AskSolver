import { formatStrategyProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyText } from "../../i18n/study-copy";
import { actionPaint as actionColor } from "./action-colors";
import { actionLabel, type ActionSizeContext } from "./action-label";
export function ComboFrequencies({
  actions,
  allocation,
  context,
}: {
  actions: string[];
  allocation: number[] | null;
  context?: ActionSizeContext;
}) {
  return (
    <div className="study-combo-frequencies" aria-label={studyText("comboActionFrequencies")}>
      {actions.map((action, i) => (
        <span key={action}>
          <i style={{ background: actionColor(action, actions) }} />
          {actionLabel(action, context, getProductLocale())}{" "}
          <b>{allocation ? formatStrategyProbability(allocation[i],{digits:1}) : studyText("unknown")}</b>
        </span>
      ))}
    </div>
  );
}
