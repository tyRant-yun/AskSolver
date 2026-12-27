import { formatStrategyProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import type { CSSProperties } from "react";
import { ComboCards } from "../../shared/ui";
import type { ActionSizeContext } from "./action-label";
import {
  comboStrategyEntries,
  formatNodeEv,
} from "./combo-strategy";
import { comboKey, type handComboDetails } from "./workbench-data";
import s from "./HuComboCards.module.css";
import { formatJointShare, rawJointShare, localResidualNoticeBb, strategyReachEmphasis,strategyReachPaint, type ReachPresentation } from "./effective-reach";

export function HuComboCards({
  items,
  selectedCombo,
  actions,
  sizeContext,
  preflop,
  strategyOnly,
  onInspect,
  reachPresentation, showRawReach=false,
}: {
  items: ReturnType<typeof handComboDetails>;
  selectedCombo?: string;
  actions: readonly string[];
  sizeContext?: ActionSizeContext;
  preflop: boolean;
  strategyOnly: boolean;
  onInspect: (combo: string) => void;
  reachPresentation?: ReachPresentation; showRawReach?: boolean;
}) {
  const selectedKey = selectedCombo ? comboKey(selectedCombo) : undefined;
  const hasEv = !preflop && !strategyOnly;
  return (
    <div className={s.cards} aria-label={studyText("handCombinations")} data-count={items.length}>
      {items.map(({ combo, row, blocked, reachable, reason }) => {
        const status=reachPresentation?.rows.get(comboKey(combo));
        const emphasis=strategyReachEmphasis(status?.status,showRawReach);
        const hidden=emphasis==="muted";
        const share=formatJointShare(row?.conditionalProbability,getProductLocale());
        const explanation=hidden||status?.status==="effective-zero"?studyText("effectiveZeroExplanation"):
          status?.status==="low-reach"?studyText("lowReachExplanation"):
          status?.status==="unknown"?studyText("unverifiedReachExplanation"):undefined;
        const tooltip=[row&&studyText("jointShareExact")+rawJointShare(row.conditionalProbability),explanation,
          !hidden&&status?.residualBb!=null&&status.residualBb>localResidualNoticeBb?studyText("localPolicyResidual",formatNodeEv(status.residualBb))+" · "+studyText("localPolicyResidualExplanation"):undefined].filter(Boolean).join(" · ");
        const entries =
          reachable && row && !reason && !hidden
            ? comboStrategyEntries(row, actions, sizeContext, getProductLocale(),showRawReach)
            : [];
        const content = (
          <>
            <span className={s.header}>
              <ComboCards combo={combo} />
              {row && reachable && (
                <span className={s.badge}>
                  {hidden ? studyText("effectiveZeroReach") : hasEv ? (
                    <>
                      <span className={s.evLabel}>EV </span>
                      <b>{formatNodeEv(row.evBb)}</b>
                    </>
                  ) : (
                    studyText("focus")
                  )}
                </span>
              )}
            </span>
            <span
              className={s.metrics}
              title={
                reachable ? tooltip : (reason ? studyTerm(reason) : undefined)
              }
            >
              {reachable ? (
                <>
                  <span>{studyText("nodeShare")}{" "}{share}
                  </span>
                  {!preflop && !hidden && (
                    <span className={s.equity}>
                      EQ <b>{formatStrategyProbability(row?.equity,{digits:2})}</b>
                    </span>
                  )}
                  {status?.status==="low-reach" && <span className={s.reachLabel}>{studyText("lowReachEvidence")}</span>}
                  {status?.status==="unknown" && <span className={s.reachLabel}>{studyText("unverifiedJointReach")}</span>}
                </>
              ) : (
                reason && studyTerm(reason)
              )}
            </span>
            {!!entries.length && (
              <>
                <span
                  className={s.actions}
                  role="group"
                  aria-label={studyText("comboActionFrequencies")}
                >
                  {entries
                    .slice(0, 3)
                    .map(({ action, label, name, frequency, color, evBb,displayLabel,raiseSize }) => (
                      <span
                        className={s.action}
                        key={action}
                        title={label}
                        style={
                          {
                            "--combo-action-color": strategyReachPaint(color,emphasis),
                            "--combo-action-fill": `${frequency * 100}%`,
                          } as CSSProperties
                        }
                      >
                        <i aria-hidden="true" />
                        <span className={s.actionName}>{name}{raiseSize && <small> {raiseSize}</small>}</span>
                        <b>{displayLabel}</b>
                        {hasEv && (
                          <span className={s.actionEv} data-value-state={evBb!=null&&Number.isFinite(evBb)?"ready":"unavailable"}>
                            EV {formatNodeEv(evBb)}
                          </span>
                        )}
                      </span>
                    ))}
                </span>
                <span
                  className={s.mix}
                  role="img"
                  aria-label={entries
                    .map(
                      ({ label, displayLabel }) =>
                        label + " " + displayLabel,
                    )
                    .join(" / ")}
                >
                  {entries.map(({ action, frequency, color }) => (
                    <span
                      key={action}
                      aria-hidden="true"
                      style={{
                        background: strategyReachPaint(color,emphasis),
                        flexBasis: String(frequency * 100) + "%",
                      }}
                    />
                  ))}
                </span>
                <span className={s.paint} aria-hidden="true" data-combo-paint>
                  {entries.map(({ action, frequency, color }) => (
                    <span
                      key={action}
                      style={{
                        background: `color-mix(in srgb, ${strategyReachPaint(color,emphasis)} 22%, transparent)`,
                        flexBasis: `${frequency * 100}%`,
                      }}
                    />
                  ))}
                </span>
              </>
            )}
          </>
        );
        return (
          <article
            key={combo}
            data-blocked={blocked}
            data-available={reachable === true}
            data-effective-reach={status?.status} data-effective-muted={hidden||undefined} data-reach-emphasis={emphasis}
          >
            {row && reachable ? (
              <button
                type="button"
                className={s.surface}
                aria-label={studyText("focus0", combo)+(hidden?" · "+studyText("effectiveZeroReach"):"")} title={tooltip||undefined}
                aria-pressed={comboKey(combo) === selectedKey}
                onClick={() => onInspect(combo)}
              >
                {content}
              </button>
            ) : (
              <div className={s.surface}>{content}</div>
            )}
          </article>
        );
      })}
    </div>
  );
}
