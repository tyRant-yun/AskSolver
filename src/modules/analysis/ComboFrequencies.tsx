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
    <div className="study-combo-frequencies" aria-label="组合行动频率">
      {actions.map((action, i) => (
        <span key={action}>
          <i style={{ background: actionColor(action, actions) }} />
          {actionLabel(action, context)}{" "}
          <b>{allocation ? `${(allocation[i] * 100).toFixed(1)}%` : "未知"}</b>
        </span>
      ))}
    </div>
  );
}
