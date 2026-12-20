import { useRef, type PointerEvent } from "react";
import { handClasses, type RangeWeights } from "../study/domain";
import { amount } from "./RangeBuilderControls";
import { strokeSegment } from "./range-builder-model";
import s from "./RangeInput.module.css";

export type BrushPreview = {
  weights: RangeWeights;
  weight: number;
  visited: Set<string>;
};

type Stroke = BrushPreview & {
  pointer: number;
  index: number;
  origin: number;
};

export function RangeBuilderMatrix({
  label,
  weights,
  mix,
  blocked,
  selected,
  onSelect,
  brush,
  preview,
  onPreview,
  onCommit,
}: {
  label: string;
  weights: RangeWeights;
  mix?: { call: RangeWeights; raise: RangeWeights; base?: RangeWeights };
  blocked: Set<string>;
  selected: number;
  onSelect: (i: number) => void;
  brush?: number;
  preview?: BrushPreview;
  onPreview: (next: BrushPreview | undefined) => void;
  onCommit: (next: RangeWeights) => void;
}) {
  const stroke = useRef<Stroke | null>(null);
  function paint(index: number) {
    const active = stroke.current;
    if (!active) return;
    const next = { ...active.weights };
    for (const hand of strokeSegment(active.index, index)) {
      active.visited.add(hand.label);
      for (const combo of hand.combos) next[combo] = active.weight;
    }
    active.weights = next;
    active.index = index;
    onSelect(index);
    onPreview({
      weights: next,
      weight: active.weight,
      visited: new Set(active.visited),
    });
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
    else onSelect(active.origin);
  }
  function focusCell(matrix: HTMLElement, index: number, preventScroll = true) {
    matrix
      .querySelector<HTMLButtonElement>("[data-range-cell='" + index + "']")
      ?.focus({ preventScroll });
  }
  return (
    <div
      className={s.matrix}
      aria-label={label + "牌类"}
      data-painting={brush !== undefined || undefined}
      data-erasing={(preview?.weight ?? brush) === 0 || undefined}
      onContextMenu={(e) => {
        if (brush !== undefined) e.preventDefault();
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        move(e);
        if (stroke.current?.pointer === e.pointerId)
          focusCell(e.currentTarget, stroke.current.index);
        finish(e.pointerId, true);
      }}
      onPointerCancel={(e) => finish(e.pointerId, false)}
      onLostPointerCapture={(e) => finish(e.pointerId, false)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && stroke.current) {
          event.preventDefault();
          event.stopPropagation();
          const id = stroke.current.pointer;
          focusCell(event.currentTarget, stroke.current.origin);
          finish(id, false);
          if (event.currentTarget.hasPointerCapture(id))
            event.currentTarget.releasePointerCapture(id);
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
        const mass = (w: RangeWeights) =>
          combos.reduce((sum, c) => sum + (w[c] ?? 0), 0);
        const base = mix?.base ? mass(mix.base) : combos.length * 10000;
        const split =
          mix && base > 0
            ? {
                call: (mass(mix.call) * 100) / base,
                raise: (mass(mix.raise) * 100) / base,
              }
            : undefined;
        const hint =
          (split
            ? "跟注 " +
              amount(split.call) +
              "% · 加注 " +
              amount(split.raise) +
              "% · 弃牌 " +
              amount(Math.max(0, 100 - split.call - split.raise)) +
              "% · "
            : "") +
          `${code} · 原始均重 ${amount(mean, 3)}% · 公牌阻断 ${removed}/${combos.length}${mixed ? " · 花色权重不同" : ""}`;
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
            data-removed={
              combos.some((c) => blocked.has(c) && weights[c] > 0) || undefined
            }
            data-trail={preview?.visited.has(code) || undefined}
            data-weighted={mean > 0 || undefined}
            data-mixed={mixed || undefined}
            onPointerDown={(e) => {
              if (
                brush === undefined ||
                (e.button !== 0 && e.button !== 2) ||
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
                weight: e.button === 2 ? 0 : brush,
                origin: selected,
                visited: new Set(),
              };
              paint(index);
            }}
            onKeyDown={(e) => {
              if (e.ctrlKey || e.altKey || e.metaKey || stroke.current) return;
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
              if (e.currentTarget.parentElement)
                focusCell(e.currentTarget.parentElement, next, false);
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
            {split ? (
              <i
                style={{
                  height: "100%",
                  background: `linear-gradient(90deg,var(--mix-raise) ${split.raise}%,var(--mix-call) ${split.raise}% ${split.raise + split.call}%,var(--mix-fold) ${split.raise + split.call}%)`,
                }}
                aria-hidden="true"
              />
            ) : (
              !mix &&
              mean > 0 && (
                <i style={{ height: mean + "%" }} aria-hidden="true" />
              )
            )}
            <span>{code}</span>
            {!mix && mean > 0 && mean < 100 && (
              <small aria-hidden="true">{amount(mean, 1)}%</small>
            )}
          </button>
        );
      })}
    </div>
  );
}
