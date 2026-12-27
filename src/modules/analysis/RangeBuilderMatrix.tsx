import { setupLabel, seatSetupLabel } from "../../i18n/study-setup";
import { useProductLocale } from "../../i18n/product-locale";
import { memo, useRef, type PointerEvent } from "react";
import { handClasses, type RangeWeights } from "../study/domain";
import { amount } from "./RangeBuilderControls";
import { rectangle, type SelectionControl, type RangeSelection } from "./range-selection";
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
  selection,
  onSelect,
  brush,
  preview,
  onPreview,
  onCommit,
}: {
  label: string;
  weights: RangeWeights;
  mix?: {
    call: RangeWeights;
    raise: RangeWeights;
    base?: RangeWeights;
    partial?: boolean;
  };
  blocked: Set<string>;
  selected: number;
  selection?: SelectionControl;
  onSelect: (i: number) => void;
  brush?: number;
  preview?: BrushPreview;
  onPreview: (next: BrushPreview | undefined) => void;
  onCommit: (next: RangeWeights, touched: ReadonlySet<string>) => void;
}) {
  const { locale } = useProductLocale();
  function cellAt(target: EventTarget) {
    return target instanceof Element
      ? target.closest<HTMLButtonElement>("button[data-range-cell]:enabled")
      : null;
  }
  const stroke = useRef<Stroke | null>(null);
  const box = useRef<{
    pointer:number; start:number; index:number; origin:number;
    previous?:RangeSelection; additive:boolean;
  }|null>(null);
  function mark(index:number) {
    const drag=box.current;
    if(!drag || !selection)return;
    drag.index=index;
    selection.update(rectangle(drag.start,index,drag.previous,drag.additive));
    onSelect(index);
  }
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
    const active = box.current ?? stroke.current;
    if (!active || active.pointer !== e.pointerId) return;
    const cell = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-range-cell]");
    if (!cell || !e.currentTarget.contains(cell)) return;
    const index = Number(cell.getAttribute("data-range-cell"));
    if (index !== active.index) { if(box.current) mark(index); else paint(index); }
  }
  function finish(pointer: number, commit: boolean) {
    if(box.current?.pointer===pointer){
      const drag=box.current;
      box.current=null;
      if(!commit){ selection?.update(drag.previous);onSelect(drag.origin); }
      return;
    }
    const active = stroke.current;
    if (!active || active.pointer !== pointer) return;
    stroke.current = null;
    onPreview(undefined);
    if (commit) onCommit(active.weights, active.visited);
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
      data-surface="range-classes" aria-label={seatSetupLabel(label, "牌类")}
      data-selecting={!!selection?.value||undefined}
      data-painting={brush !== undefined || undefined}
      data-erasing={(preview?.weight ?? brush) === 0 || undefined}
      onContextMenu={(e) => {
        if (brush !== undefined) e.preventDefault();
      }}
      onPointerDown={(e) => {
        const cell = cellAt(e.target);
        if (!cell) return;
        const index = Number(cell.dataset.rangeCell);
        if (selection && brush===undefined && e.button===0 && e.isPrimary &&
            (selection.value||e.ctrlKey||e.metaKey||e.shiftKey)) {
          if(box.current || stroke.current)return;
          e.preventDefault();
          cell.focus({preventScroll:true});
          e.currentTarget.setPointerCapture(e.pointerId);
          box.current={pointer:e.pointerId,previous:selection.value,
            start:e.shiftKey?(selection.value?.anchor??selected):index,index,origin:selected,additive:e.ctrlKey||e.metaKey};
          mark(index);
          return;
        }
        if (
          brush === undefined ||
          (e.button !== 0 && e.button !== 2) ||
          !e.isPrimary ||
          stroke.current
        )
          return;
        e.preventDefault();
        cell.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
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
      onClick={(e) => {
        const cell = cellAt(e.target);
        if (!cell) return;
        const index = Number(cell.dataset.rangeCell);
        if(selection && selection.value && e.detail===0)
          selection.update(rectangle(index,index,selection.value,true));
        onSelect(index);
        if (brush !== undefined && e.detail === 0) {
          const next = { ...weights };
          for (const combo of handClasses[index].combos) next[combo] = brush;
          onCommit(next, new Set([handClasses[index].label]));
        }
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        move(e);
        const drag=box.current??stroke.current;
        if (drag?.pointer === e.pointerId)
          focusCell(e.currentTarget, drag.index);
        finish(e.pointerId, true);
      }}
      onPointerCancel={(e) => finish(e.pointerId, false)}
      onLostPointerCapture={(e) => finish(e.pointerId, false)}
      onKeyDown={(event) => {
        if(event.key==="Escape"&&selection && (box.current||selection.value)){
          event.preventDefault();
          event.stopPropagation();
          if(box.current){
            const {pointer,origin}=box.current;
            finish(pointer,false);
            focusCell(event.currentTarget,origin);
            if(event.currentTarget.hasPointerCapture(pointer))event.currentTarget.releasePointerCapture(pointer);
          }else selection.update(undefined);
          return;
        }
        if (event.key === "Escape" && stroke.current) {
          event.preventDefault();
          event.stopPropagation();
          const id = stroke.current.pointer;
          focusCell(event.currentTarget, stroke.current.origin);
          finish(id, false);
          if (event.currentTarget.hasPointerCapture(id))
            event.currentTarget.releasePointerCapture(id);
          return;
        }
        const cell = cellAt(event.target);
        if (!cell) return;
        const index = Number(cell.dataset.rangeCell);
        const { row, col } = handClasses[index];
        if(selection && brush===undefined && !box.current && !stroke.current &&
          (event.ctrlKey||event.metaKey) && !event.altKey &&
          (event.key.toLowerCase()==="a"||event.key===" ")){
          event.preventDefault();
          event.stopPropagation();
          selection.update(event.key===" "?rectangle(index,index,selection.value,true):rectangle(0,168,selection.value));
          return;
        }
        if (event.ctrlKey || event.altKey || event.metaKey || stroke.current || box.current)
          return;
        const next =
          event.key === "ArrowLeft" && col > 0
            ? index - 1
            : event.key === "ArrowRight" && col < 12
              ? index + 1
              : event.key === "ArrowUp" && row > 0
                ? index - 13
                : event.key === "ArrowDown" && row < 12
                  ? index + 13
                  : undefined;
        if (next === undefined) return;
        event.preventDefault();
        if(selection && brush===undefined && event.shiftKey)
          selection.update(rectangle(selection.value?.anchor??index,next,selection.value));
        onSelect(next);
        focusCell(event.currentTarget, next, false);
      }}
    >
      {handClasses.map(({ label: code, combos }, index) => {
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

        return (
          <HandCell
            key={code}
            locale={locale}
            label={label}
            index={index}
            selected={selected === index}
            marked={selection?.value?.cells.has(index)}
            mean={mean}
            mixed={mixed}
            removed={removed}
            removedWeight={
              removed > 0 &&
              combos.some((c) => blocked.has(c) && weights[c] > 0)
            }
            trail={preview?.visited.has(code)}
            mix={!!mix}
            partial={mix?.partial}
            call={split?.call}
            raise={split?.raise}
          />
        );
      })}
    </div>
  );
}

// Keep event handlers on the matrix. Most cells retain the same visual values
// when the slider crosses just one boundary or the brush moves one square.
const HandCell = memo(function HandCell({
  locale,
  label,
  index,
  selected,
  marked,
  mean,
  removed,
  removedWeight,
  mixed,
  trail,
  mix,
  partial,
  call,
  raise,
}: {
  label: string;
  index: number;
  selected: boolean;
  marked?:boolean;
  mean: number;
  removed: number;
  removedWeight: boolean;
  mixed: boolean;
  trail?: boolean;
  mix: boolean;
  locale: string;
  partial?: boolean;
  call?: number;
  raise?: number;
}) {

  const { label: code, combos, row, col } = handClasses[index];
  const split =
    call === undefined || raise === undefined ? undefined : { call, raise };
  const hint =
    (split
      ? setupLabel("跟注 ") +
        amount(split.call) +
        setupLabel("% · 加注 ") +
        amount(split.raise) +
        (partial ? setupLabel("% · 其余 ") : setupLabel("% · 弃牌 ")) +
        amount(Math.max(0, 100 - split.call - split.raise)) +
        "% · "
      : "") +
    (locale === "en" ? `${code} · Mean input weight ${amount(mean, 3)}% · Board blockers ${removed}/${combos.length}${mixed ? " · Mixed suit weights" : ""}` : `${code} · 原始均重 ${amount(mean, 3)}% · 公牌阻断 ${removed}/${combos.length}${mixed ? " · 花色权重不同" : ""}`);
  return (
    <button
      aria-label={label + " " + code}
      aria-pressed={marked??selected}
      data-marked={marked || undefined}
      aria-description={hint}
      title={hint}
      data-range-cell={index}
      tabIndex={selected ? 0 : -1}
      data-pair={row === col || undefined}
      data-suited={row < col || undefined}
      data-full-block={removed === combos.length || undefined}
      data-removed={removedWeight || undefined}
      data-trail={trail || undefined}
      data-weighted={mean > 0 || undefined}
      data-trace={!mix && mean > 0 && mean < 1 || undefined}
      data-mixed={mixed || undefined}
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
        mean > 0 && <i style={{ height: mean + "%" }} aria-hidden="true" />
      )}
      <span>{code}</span>
      {!mix && mean > 0 && mean < 100 && (
        <small aria-hidden="true">{mean > 99.9 ? ">99.9" : amount(mean, 1)}%</small>
      )}
    </button>
  );
});
