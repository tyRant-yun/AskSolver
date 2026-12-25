import { formatStrategyProbability } from "./probability-display";
import { actionPaint as actionColor } from "./action-colors";
import { actionLabel, type ActionSizeContext } from "./action-label";
import s from "./StudyActions.module.css";

export function StudyActions({
  actions,
  frequencies,
  context,
  onContinue,
  onRange,
}: {
  actions: string[];
  frequencies: { action: string; frequency: number | null }[];
  context?: ActionSizeContext;
  onContinue?: (index: number) => void;
  onRange: (action: string) => void;
}) {
  return (
    <section aria-label="当前节点行动" role="group" className={s.root}>
      <h3>
        当前行动 <small>整体范围频率</small>
      </h3>
      {actions.map((action, i) => (
        <article
          key={action}
          className={s.action}
          data-action={action}
          style={{
            borderLeftColor: actionColor(action, actions),
            background: `color-mix(in srgb, ${actionColor(action, actions)} ${/^check$/i.test(action) ? 75 : 28}%, var(--study-panel, #18222d))`,
          }}
        >
          <button
            onClick={() => onContinue?.(i)}
            disabled={!onContinue}
            aria-label={actionLabel(action, context)}
          >
            {actionLabel(action, context)} <span>继续 →</span>
          </button>
          <b>
            {frequencies[i]?.frequency == null
              ? "未提供"
              : formatStrategyProbability(frequencies[i].frequency,{digits:1})}
          </b>
          <button
            onClick={() => onRange(action)}
            aria-label={`查看${actionLabel(action, context)}范围`}
          >
            查看范围
          </button>
        </article>
      ))}
      {!actions.length && <p>当前节点没有后续行动</p>}
    </section>
  );
}
