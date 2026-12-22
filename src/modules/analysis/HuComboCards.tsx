import { type CSSProperties } from "react";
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
      className={`hu-combos ${s.cards}`}
      data-count={items.length}
      data-live={items.filter((item) => item.reachable).length}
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
              <>
                <div className={s.paint} aria-hidden="true">
                  {entries.map(({ action, frequency, color }) => (
                    <span
                      key={action}
                      style={{
                        background: `color-mix(in srgb, ${color} 22%, transparent)`,
                        inlineSize: `${frequency * 100}%`,
                      }}
                    />
                  ))}
                </div>
                <div
                  className={`study-mix-labels ${s.actions}`}
                  aria-hidden="true"
                >
                  {entries.map(
                    ({
                      action,
                      label,
                      name,
                      potSize,
                      color,
                      frequency,
                      evBb,
                    }) => (
                      <div
                        className={s.action}
                        key={action}
                        title={label}
                        style={
                          { "--combo-action-color": color } as CSSProperties
                        }
                      >
                        <span className={s.actionLabel}>
                          {name}
                          {potSize && <small>{potSize}</small>}
                        </span>
                        <b>{formatNodePercent(frequency)}</b>
                        {hasEv && evBb != null && Number.isFinite(evBb) && (
                          <small className={s.actionEv}>
                            EV {formatNodeEv(evBb)}
                          </small>
                        )}
                      </div>
                    ),
                  )}
                </div>
                <div
                  className={`hu-inspector-mix ${s.mix}`}
                  role="img"
                  aria-label={details}
                  title={details}
                >
                  {entries.map(({ action, frequency, color }) => (
                    <span
                      key={action}
                      aria-hidden="true"
                      style={{
                        background: color,
                        flex: `0 0 ${frequency * 100}%`,
                      }}
                    />
                  ))}
                </div>
              </>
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
