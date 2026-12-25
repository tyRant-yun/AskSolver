import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies} from "./conditional-frequency-display";
import { comboKey } from "./workbench-data";
import { strategyReachEmphasis,strategyReachPaint,type ReachPresentation } from "./effective-reach";
import { formatProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { useMemo } from "react";
import { handClasses } from "../study/domain";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import { actionLabel, type ActionSizeContext } from "./action-label";
import type { ResultRow } from "./ResultViews";
import { formatEntryReach, strategyHeightFraction, type StrategyHeightView } from "./strategy-range-height";
import {
  comboMap,
  comboMatrixSlots,
  comboSlotStatus,
  comboSuitSymbols,
  sharedComboPaint,
} from "./combo-slot-matrix";
import s from "./ResultViews.module.css";

const cards = (combo: string) =>
  `${combo[0]}${comboSuitSymbols[combo[1]]}${combo[2]}${comboSuitSymbols[combo[3]]}`;

export function ComboSlotMatrix({
  strategyHeight,
  rows,
  visibleRows,
  board,
  actions,
  sizeContext,
  ready,
  selected,
  onSelect,
  highlightAction,
  threshold, reachPresentation, showRawReach,
}: {
  strategyHeight?: StrategyHeightView;
  rows: ResultRow[];
  visibleRows: ResultRow[];
  board: string[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  ready: boolean;
  selected: string;
  onSelect: (hand: string, combo?: string) => void;
  highlightAction?: string;
  threshold: number;
  reachPresentation?: ReachPresentation; showRawReach?:boolean;
}) {
  const raw=useRawConditionalFrequencies();
  const rawFrequency=showRawReach??raw;
  const byCombo = useMemo(() => comboMap(rows), [rows]);
  const visible = useMemo(
    () => new Set(comboMap(visibleRows).keys()),
    [visibleRows],
  );
  const blockers = useMemo(
    () =>
      new Set(
        board.map((card) => card[0].toUpperCase() + card[1].toLowerCase()),
      ),
    [board],
  );
  const displayOrder = actionDisplayOrder(actions);
  return (
    <>
      <div
        className={`${s.matrix} ${s.comboMatrix}`}
        data-matrix-role="strategy"
        aria-label={studyText("solvedStrategyMatrix")}
        data-matrix-metric="strategy"
        data-matrix-presentation="combo-slots"
        data-strategy-height={strategyHeight?.mode}
      >
        {handClasses.map(({ label, combos }) => {
          const slots = comboMatrixSlots(
            combos,
            blockers,
            byCombo,
            visible,
            actions.length,
            ready,
          );
          const legal = slots.filter(
            (slot) => slot.status !== "blocked",
          ).length;
          const mutedSlot=(combo:string)=>!showRawReach&&reachPresentation?.rows.get(comboKey(combo))?.status==="effective-zero";
          const shared = slots.some(slot=>mutedSlot(slot.combo))?undefined:sharedComboPaint(slots, threshold);
          const boardCount = studyText("value0UnblockedCombos12", label, legal, combos.length);
          const inspectable = slots.filter(
            (slot) =>
              slot.status === "strategy" || slot.status === "no-strategy",
          );
          return (
            <button
              type="button"
              key={label}
              aria-pressed={selected === label}
              aria-label={boardCount}
              data-hand={label}
              data-board-legal={legal}
              data-total-combos={combos.length}
              data-suits-simplified={shared !== undefined || undefined}
              title={boardCount}
              onClick={(event) => {
                const combo =
                  event.detail &&
                  (event.target as HTMLElement).closest<HTMLElement>(
                    "[data-combo-slot]",
                  )?.dataset.comboSlot;
                onSelect(
                  label,
                  combo && inspectable.some((slot) => slot.combo === combo)
                    ? combo
                    : undefined,
                );
              }}
            >
              <i className={s.comboHead} aria-hidden="true">
                <b>{label}</b>
                {legal !== combos.length && (
                  <em>
                    {legal}/{combos.length}
                  </em>
                )}
              </i>
              <i
                className={s.comboSlots}
                aria-hidden="true"
                data-suited={label.endsWith("s") || undefined}
                style={{
                  gridTemplateColumns: `repeat(${slots.length}, minmax(0, 1fr))`,
                }}
              >
                {slots.map(({ combo, reach, allocation, status }) => {
                  const hidden=mutedSlot(combo);
                  const effectiveStatus=reachPresentation?.rows.get(comboKey(combo))?.status;
                  const emphasis=strategyReachEmphasis(effectiveStatus,showRawReach??raw);
                  const distribution=projectConditionalFrequency(allocation,actions.length,rawFrequency);
                  const segments = !hidden && allocation &&
                    displayOrder.filter(({ index }) => (distribution.values[index]??0) > 0);
                  const paint =
                    status === "strategy" && shared
                      ? shared
                      : { reach, allocation };
                  const paintDisplay=projectConditionalFrequency(paint.allocation,actions.length,rawFrequency);
                  const drawnSegments = paint.allocation &&
                    displayOrder.filter(({ index }) => (paintDisplay.values[index]??0) > 0);
                  const canPaint=!hidden && reach!==null && reach>0 &&
                    ["strategy","no-strategy","filtered","unreachable","unknown"].includes(status);
                  const height=strategyHeight
                    ? strategyHeightFraction(strategyHeight.mode,reach,strategyHeight.comboMaximum,canPaint && status !== "filtered")
                    : canPaint ? paint.reach! : 0;
                  const description = [
                    cards(combo),
                    studyTerm(comboSlotStatus[status]),
                    hidden && studyText("effectiveZeroReach"),
                    reach!==null && (!strategyHeight||strategyHeight.entry) &&
                      (studyText("ownReach") + formatEntryReach(reach)),
                    ...(segments || []).map(
                      ({ action, index }) =>
                        `${actionLabel(action, sizeContext, getProductLocale())} ${conditionalFrequencyLabel(distribution,index)}`,
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <i
                      key={combo}
                      data-combo-slot={combo}
                      data-slot-status={status}
                      data-effective-reach={effectiveStatus}
                      data-effective-muted={hidden||undefined}
                      data-reach-emphasis={emphasis}
                      data-own-reach={reach ?? undefined}
                      data-slot-height={strategyHeight?height:undefined}
                      title={description}
                    >
                      {height>0 && (
                          <i className={s.comboReach} data-strategy-slot-fill={strategyHeight?"horizontal":undefined}
                            style={{ height:height*100+"%" }}>
                            {drawnSegments?.map(({ action, index }) => (
                              <i
                                key={index}
                                data-combo-action={action}
                                style={{
                                  ...(strategyHeight ? {width:(paintDisplay.values[index]??0)*100+"%"}
                                    : {height:(paintDisplay.values[index]??0)*100+"%"}),
                                  background:
                                    highlightAction &&
                                    highlightAction !== action
                                      ? "var(--hu-action-muted)"
                                      : strategyReachPaint(actionPaint(action, actions),emphasis),
                                }}
                              />
                            ))}
                          </i>
                        )}
                      {label.endsWith("s") &&
                        (!shared || status === "blocked") && (
                          <b className={s.comboSuit} data-slot-suit={combo[1]}>
                            {comboSuitSymbols[combo[1]]}
                          </b>
                        )}
                    </i>
                  );
                })}
              </i>
            </button>
          );
        })}
      </div>
      <div
        className={s.scale}
        data-surface="matrix-legend" aria-label={studyText("matrixLegend")}
        title={studyText("eachSlotIsOneComboHatchingMarksBoard")}
      >
        {strategyHeight ? strategyHeight.mode==="full" ? studyText("eachSlotIsALegalComboFullHeight")
          : studyText("eachSlotIsOneComboHeightShowsOwn")+(strategyHeight.mode==="normalized"?studyText("highest")+formatEntryReach(strategyHeight.comboMaximum)+studyText("atFullHeightValuesAreUnscaled"):studyText("probabilityFullHeight",formatProbability(1)))
          : studyText("eachSlotIsOneComboHeightShowsOwn")}
      </div>
    </>
  );
}
