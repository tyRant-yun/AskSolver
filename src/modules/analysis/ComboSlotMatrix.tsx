import { useMemo } from "react";
import { handClasses } from "../study/domain";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import { actionLabel, type ActionSizeContext } from "./action-label";
import type { ResultRow } from "./ResultViews";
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
                  const description = [
                    cards(combo),
                    comboSlotStatus[status],
                    reach !== null && `到达率 ${pct(reach)}`,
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
                      title={description}
                    >
                      {reach !== null &&
                        reach > 0 &&
                        [
                          "strategy",
                          "no-strategy",
                          "filtered",
                          "unreachable",
                          "unknown",
                        ].includes(status) && (
                          <i
                            className={s.comboReach}
                            style={{ height: `${paint.reach! * 100}%` }}
                          >
                            {drawnSegments?.map(({ action, index }) => (
                              <i
                                key={index}
                                data-combo-action={action}
                                style={{
                                  height: `${paint.allocation![index] * 100}%`,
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
        title="槽位等宽：同花 ♠ ♥ ♦ ♣，对子 6 格，非同花 12 格（按较大牌花色分组）。斜纹＝公共牌阻断，空槽＝不在范围或到达率为零，灰柱＝无可展示策略。高度是本人起始权重 × 本人沿路径的行动概率，不含对手范围或发牌概率；柱内色段是该组合的条件行动频率。"
      >
        等宽＝组合（同花 ♠ ♥ ♦ ♣） · 高度＝自身到达率 · 色段＝行动 ·
        斜纹＝牌面阻断
      </div>
    </>
  );
}
