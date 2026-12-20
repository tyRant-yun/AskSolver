import { useRef, type PointerEvent } from "react";
import { handClasses, type RangeWeights } from "../study/domain";
import { amount } from "./RangeBuilderControls";
import { strokeSegment } from "./range-builder-model";
import s from "./RangeInput.module.css";

type Stroke = {
  pointer: number;
  index: number;
  weights: RangeWeights;
  weight: number;
};

export function RangeBuilderMatrix({
  label,
  weights,
  blocked,
  selected,
  onSelect,
  brush,
  onPreview,
  onCommit,
}: {
  label: string;
  weights: RangeWeights;
  blocked: Set<string>;
  selected: number;
  onSelect: (i: number) => void;
  brush?: number;
  onPreview: (next: RangeWeights | undefined) => void;
  onCommit: (next: RangeWeights) => void;
}) {
  const stroke = useRef<Stroke | null>(null);
  function paint(index: number) {
    const active = stroke.current;
    if (!active) return;
    const next = { ...active.weights };
    for (const hand of strokeSegment(active.index, index)) {
      for (const combo of hand.combos) next[combo] = active.weight;
    }
    active.weights = next;
    active.index = index;
    onSelect(index);
    onPreview(next);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const active = stroke.current;
    if (!active || active.pointer !== e.pointerId) return;
    const cell = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-range-cell]");
    if (!cell || !e.currentTarget.contains(cell)) return;
    const index = Number(cell.getAttribute("data-range-cell"));
    if (index !== active.index) paint(index);
  }
  function finish(pointer: number, commit: boolean) {
    const active = stroke.current;
    if (!active || active.pointer !== pointer) return;
    stroke.current = null;
    onPreview(undefined);
    if (commit) onCommit(active.weights);
  }
  return (
    <div
      className={s.matrix}
      aria-label={label + "牌类"}
      data-painting={brush !== undefined || undefined}
      onPointerMove={move}
      onPointerUp={(e) => {
        move(e);
        finish(e.pointerId, true);
      }}
      onPointerCancel={(e) => finish(e.pointerId, false)}
      onLostPointerCapture={(e) => finish(e.pointerId, false)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && stroke.current) {
          event.preventDefault();
          finish(stroke.current.pointer, false);
        }
      }}
    >
      {handClasses.map(({ label: code, combos, row, col }, index) => {
        const raw = combos.reduce((sum, c) => sum + (weights[c] ?? 0), 0);
        const mean = raw / (combos.length * 100);
        const removed = combos.filter((c) => blocked.has(c)).length;
        const mixed = combos.some(
          (c) => (weights[c] ?? 0) !== (weights[combos[0]] ?? 0),
        );
        const hint = `${code} · 原始均重 ${amount(mean, 3)}% · 公牌阻断 ${removed}/${combos.length}${mixed ? " · 花色权重不同" : ""}`;
        return (
          <button
            key={code}
            aria-label={label + " " + code}
            aria-pressed={selected === index}
            aria-description={hint}
            title={hint}
            data-range-cell={index}
            tabIndex={index === selected ? 0 : -1}
            data-pair={row === col || undefined}
            data-full-block={removed === combos.length || undefined}
            data-weighted={mean > 0 || undefined}
            data-mixed={mixed || undefined}
            onPointerDown={(e) => {
              if (
                brush === undefined ||
                e.button !== 0 ||
                !e.isPrimary ||
                stroke.current
              )
                return;
              e.preventDefault();
              e.currentTarget.focus({ preventScroll: true });
              e.currentTarget.parentElement?.setPointerCapture(e.pointerId);
              stroke.current = {
                pointer: e.pointerId,
                index,
                weights,
                weight: brush,
              };
              paint(index);
            }}
            onKeyDown={(e) => {
              const next =
                e.key === "ArrowLeft" && col > 0
                  ? index - 1
                  : e.key === "ArrowRight" && col < 12
                    ? index + 1
                    : e.key === "ArrowUp" && row > 0
                      ? index - 13
                      : e.key === "ArrowDown" && row < 12
                        ? index + 13
                        : undefined;
              if (next === undefined) return;
              e.preventDefault();
              onSelect(next);
              e.currentTarget.parentElement
                ?.querySelector<HTMLButtonElement>(
                  "[data-range-cell='" + next + "']",
                )
                ?.focus();
            }}
            onClick={(e) => {
              onSelect(index);
              if (brush !== undefined && e.detail === 0) {
                const next = { ...weights };
                for (const combo of combos) next[combo] = brush;
                onCommit(next);
              }
            }}
          >
            {mean > 0 && (
              <i style={{ height: mean + "%" }} aria-hidden="true" />
            )}
            <span>{code}</span>
          </button>
        );
      })}
    </div>
  );
}
