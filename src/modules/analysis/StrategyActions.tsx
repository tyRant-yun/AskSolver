import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies} from "./conditional-frequency-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyText } from "../../i18n/study-copy";
import { Icon } from "../../shared/ui";
import { actionPaint } from "./action-colors";
import { actionLabel, actionPresentation, type ActionSizeContext } from "./action-label";

export function StrategyActions({
  seatLabel,
  choices,
  actions,
  sizeContext,
  highlighted,
  onHighlight,
  onContinue,
  filtered,
  comparison,
  locked,
  availableActions,
}: {
  seatLabel: string;
  choices: { action: string; index: number; frequency: number | null }[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  highlighted?: string;
  onHighlight: (action?: string) => void;
  onContinue: (index: number) => void;
  filtered: boolean;
  locked?: boolean;
  availableActions?: readonly boolean[];
  comparison?: {
    combo?: string;
    frequency: (index: number) => string;
    ev?: (index: number) => string;
  };
}) {
  const raw=useRawConditionalFrequencies();
  const display=projectConditionalFrequency(choices.map(c=>c.frequency),actions.length,raw);
  if (!choices.length) return null;
  const known = choices.every((c) => c.frequency !== null);
  const scope = seatLabel + (filtered ? studyText("filteredRange") : studyText("fullRange"));
  return (
    <section
      className="rl-actions hu-rollup"
      aria-label={scope + studyText("weightedActions")}
      data-comparison={comparison ? (comparison.ev ? "ev" : "freq") : undefined}
    >
      <header>
        <div className="rl-scope-band">
          <b>
            {comparison
              ? seatLabel + (filtered ? studyText("filtered") : "")
              : scope + studyText("actionFrequency")}
          </b>
          {known && (
            <div className="hu-band">
              {choices.map(({ action },i) => (
                <i
                  key={action}
                  title={actionLabel(action, sizeContext, getProductLocale())}
                  style={{
                    width: (display.values[i]??0)*100+"%",
                    background: actionPaint(action, actions),
                  }}
                />
              ))}
            </div>
          )}
          {!known && <span>{studyText("noActionFrequenciesAvailable")}</span>}
        </div>
        {comparison && (
          <>
            <span aria-label={studyText("rangeFrequency")}>{studyText("range")}<span className="rl-frequency-unit">{studyText("frequency")}</span></span>
            <span aria-label={studyText("handFrequency")} title={comparison.combo}>{comparison.combo ?? studyText("hand2")}<span className="rl-frequency-unit">{studyText("frequency")}</span></span>
            {comparison.ev && <span>{studyText("actionEv")}</span>}
          </>
        )}
      </header>
      <div className="rl-choices">
        {choices.map(({ action, index },i) => {
          const { name, label, size, compactSize, raise } = actionPresentation(action, sizeContext, getProductLocale());
          const active = highlighted === action;
          const percent = conditionalFrequencyLabel(display,i);
          return (
            <div
              key={action}
              className="rl-choice"
              data-emphasis={active}
              style={
                {
                  "--rl-move": actionPaint(action, actions),
                } as React.CSSProperties
              }
            >
              <button
                className="hu-action-card"
                type="button"
                disabled={locked}
                aria-label={
                  studyText("highlight012", label, scope, percent) +
                  (comparison?.combo
                    ? ` · ${comparison.combo} ${comparison.frequency(index)} ${comparison.ev?.(index) ?? ""}`
                    : "")
                }
                aria-pressed={active}
                title={label + " · " + (active ? studyText("clearHighlight") : studyText("highlightHandsTakingThisAction"))}
                onClick={() => onHighlight(active ? undefined : action)}
              >
                <span>
                  {name}
                  {size && <small data-raise-size={raise}>{comparison && raise ? compactSize : size}</small>}
                </span>
                <span className="rl-action-frequency">
                  <b>{percent}</b>
                  {!comparison && <small>{active ? studyText("clearHighlight") : studyText("highlight")}</small>}
                </span>
                {comparison && (
                  <span className="rl-hand-frequency">
                    {comparison.frequency(index)}
                  </span>
                )}
                {comparison?.ev && (
                  <span className="rl-hand-ev">{comparison.ev(index)}</span>
                )}
              </button>
              <button
                type="button"
                disabled={locked || availableActions?.[index] === false}
                aria-label={label + studyText("followThisLine")}
                title={studyText("continue") + label}
                onClick={() => onContinue(index)}
              >
                <Icon name="arrow" size={17} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
