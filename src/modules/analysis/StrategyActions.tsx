import { Icon } from "../../shared/ui";
import { actionPaint } from "./action-colors";
import { actionLabel, type ActionSizeContext } from "./action-label";

export function StrategyActions({
  seatLabel,
  choices,
  actions,
  sizeContext,
  highlighted,
  onHighlight,
  onContinue,
  filtered,
}: {
  seatLabel: string;
  choices: { action: string; index: number; frequency: number | null }[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  highlighted?: string;
  onHighlight: (action?: string) => void;
  onContinue: (index: number) => void;
  filtered: boolean;
}) {
  if (!choices.length) return null;
  const known = choices.every((c) => c.frequency !== null);
  const scope = seatLabel + (filtered ? " 筛选范围" : " 整体范围");
  return (
    <section className="rl-actions hu-rollup" aria-label={scope + "加权行动"}>
      <header>
        <b>{scope} · 行动频率</b>
        {known && (
          <div className="hu-band">
            {choices.map(({ action, frequency }) => (
              <i
                key={action}
                title={actionLabel(action, sizeContext)}
                style={{
                  width: (frequency ?? 0) * 100 + "%",
                  background: actionPaint(action, actions),
                }}
              />
            ))}
          </div>
        )}
        {!known && <span>没有可计算的行动频率</span>}
      </header>
      <div className="rl-choices">
        {choices.map(({ action, index, frequency }) => {
          const label = actionLabel(action, sizeContext);
          const [name, size] = label.split(" · ");
          const active = highlighted === action;
          const percent =
            frequency == null
              ? "—"
              : frequency > 0 && frequency < 0.001
                ? "<0.1%"
                : (100 * frequency).toFixed(1) + "%";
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
                aria-label={`高亮 ${label} · ${scope} ${percent}`}
                aria-pressed={active}
                title={active ? "取消高亮" : "高亮此行动的手牌"}
                onClick={() => onHighlight(active ? undefined : action)}
              >
                <span>
                  {name}
                  {size && <small>{size}</small>}
                </span>
                <span className="rl-action-frequency">
                  <b>{percent}</b>
                  <small>{active ? "取消高亮" : "高亮"}</small>
                </span>
              </button>
              <button
                type="button"
                aria-label={label + " · 走这条线"}
                title={"继续 · " + label}
                onClick={() => onContinue(index)}
              >
                <span className="rl-follow">走线</span>
                <Icon name="arrow" size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
