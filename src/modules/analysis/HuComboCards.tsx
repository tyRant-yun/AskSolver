import { ComboCards } from "../../shared/ui";
import type { ActionSizeContext } from "./action-label";
import {
  comboStrategyEntries,
  formatNodeEv,
  formatNodePercent,
} from "./combo-strategy";
import { comboKey, type handComboDetails } from "./workbench-data";
import s from "./HuComboCards.module.css";

export function HuComboCards({
  items,
  selectedCombo,
  actions,
  sizeContext,
  preflop,
  strategyOnly,
  onInspect,
}: {
  items: ReturnType<typeof handComboDetails>;
  selectedCombo?: string;
  actions: readonly string[];
  sizeContext?: ActionSizeContext;
  preflop: boolean;
  strategyOnly: boolean;
  onInspect: (combo: string) => void;
}) {
  const selectedKey = selectedCombo ? comboKey(selectedCombo) : undefined;
  return (
    <div
      className={s.cards}
      aria-label="手牌组合"
      data-count={items.length}
    >
      {items.map(({ combo, row, blocked, reachable, reason }) => {
        const entries =
          reachable && row && !reason
            ? comboStrategyEntries(row, actions, sizeContext)
            : [];
        const hasEv = !preflop && !strategyOnly;
        const details = entries
          .map(
            ({ label, frequency, evBb }) =>
              `${label} · 频率 ${formatNodePercent(frequency)}` +
              (hasEv && evBb != null && Number.isFinite(evBb)
                ? ` · 行动 EV ${formatNodeEv(evBb)}`
                : ""),
          )
          .join(" / ");
        const selectTitle = hasEv ? `EV ${formatNodeEv(row?.evBb)}` : "关注";
        return (
          <article
            key={combo}
            data-blocked={blocked}
            data-available={reachable === true}
          >
            <ComboCards combo={combo} />
            <span
              className={s.metrics}
              title={
                reachable ? "该组合在此节点的条件占比" : (reason ?? undefined)
              }
            >
              {reachable ? (
                <>
                  <span>
                    <span className="combo-qualifier">节点</span>占比{" "}
                    {formatNodePercent(row?.conditionalProbability)}
                  </span>
                  {!preflop && (
                    <span className={s.equity}>
                      EQ <b>{formatNodePercent(row?.equity)}</b>
                    </span>
                  )}
                </>
              ) : (
                reason
              )}
            </span>
            {!!entries.length && (
              <div className={s.mix} role="img" aria-label={details} title={details}>
                {entries.map(({ action, frequency, color }) => (
                  <span
                    key={action}
                    aria-hidden="true"
                    style={{ background: color, flexBasis: String(frequency * 100) + "%" }}
                  />
                ))}
              </div>
            )}
            {row && reachable && (
              <button
                type="button"
                className={s.inspect}
                aria-label={`关注 ${combo}`}
                aria-pressed={comboKey(combo) === selectedKey}
                title={`${selectTitle}${!preflop ? ` · EQ ${formatNodePercent(row.equity)}` : ""}${details ? ` · ${details}` : ""}`}
                onClick={() => onInspect(combo)}
              >
                {hasEv ? (
                  <>
                    EV <b>{formatNodeEv(row.evBb)}</b>
                  </>
                ) : (
                  selectTitle
                )}
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}
