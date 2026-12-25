import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies} from "./conditional-frequency-display";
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
  const raw=useRawConditionalFrequencies();
  const display=projectConditionalFrequency(allocation,actions.length,raw);
  return (
    <div className="study-combo-frequencies" aria-label={studyText("comboActionFrequencies")}>
      {actions.map((action, i) => (
        <span key={action}>
          <i style={{ background: actionColor(action, actions) }} />
          {actionLabel(action, context, getProductLocale())}{" "}
          <b>{allocation ? conditionalFrequencyLabel(display,i) : studyText("unknown")}</b>
        </span>
      ))}
    </div>
  );
}
