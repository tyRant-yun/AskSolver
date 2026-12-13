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

const pct = (n: number) =>
  n > 0 && n < 0.001 ? "<0.1%" : `${(100 * n).toFixed(1)}%`;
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
  threshold,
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
}) {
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
        aria-label="真实结果矩阵"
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
          const shared = sharedComboPaint(slots, threshold);
          const boardCount = `${label} · 公共牌未阻断 ${legal}/${combos.length}`;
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
                  const segments =
                    allocation &&
                    displayOrder.filter(({ index }) => allocation[index] > 0);
                  const paint =
                    status === "strategy" && shared
                      ? shared
                      : { reach, allocation };
                  const drawnSegments =
                    paint.allocation &&
                    displayOrder.filter(
                      ({ index }) => paint.allocation![index] > 0,
                    );
                  const canPaint=reach!==null && reach>0 &&
                    ["strategy","no-strategy","filtered","unreachable","unknown"].includes(status);
                  const height=strategyHeight
                    ? strategyHeightFraction(strategyHeight.mode,reach,strategyHeight.comboMaximum,canPaint && status !== "filtered")
                    : canPaint ? paint.reach! : 0;
                  const description = [
                    cards(combo),
                    comboSlotStatus[status],
                    reach!==null && (!strategyHeight||strategyHeight.entry) &&
                      ("本手实际到达 " + formatEntryReach(reach)),
                    ...(segments ?? []).map(
                      ({ action, index }) =>
                        `${actionLabel(action, sizeContext)} ${pct(allocation![index])}`,
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <i
                      key={combo}
                      data-combo-slot={combo}
                      data-slot-status={status}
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
                                  ...(strategyHeight ? {width:paint.allocation![index]*100+"%"}
                                    : {height:paint.allocation![index]*100+"%"}),
                                  background:
                                    highlightAction &&
                                    highlightAction !== action
                                      ? "var(--hu-action-muted)"
                                      : actionPaint(action, actions),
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
        aria-label="矩阵色标"
        title="每槽是一手具体组合，斜纹表示公共牌阻断；悬停看本手实际到达和条件行动频率。"
      >
        {strategyHeight ? strategyHeight.mode==="full" ? "每槽为一手合法组合；满格仅画正权重，横向色段仍是当前动作频率。"
          : "每槽是一手实际组合。高度是自身到达，横向色段是当前行动频率，斜纹表示阻断。"+(strategyHeight.mode==="normalized"?" 最高 "+formatEntryReach(strategyHeight.comboMaximum)+" 满格，数值未归一化。":" 100% 满格。")
          : "每槽是一手实际组合。高度是自身到达，横向色段是当前行动频率，斜纹表示阻断。"}
      </div>
    </>
  );
}
