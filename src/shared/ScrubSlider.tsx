import { useRef, type ComponentPropsWithRef, type PointerEvent } from "react";
import s from "./ScrubSlider.module.css";

type Props = Omit<
  ComponentPropsWithRef<"input">,
  "type" | "value" | "min" | "max" | "step" | "onChange" | "style"
> & {
  min: number;
  max: number;
  step: number | "any";
  value: number;
  onValue: (value: number) => void;
  onGrab?: () => void;
};

const radius = 8;
type Drag = {
  id: number;
  left: number;
  travel: number;
  offset: number;
  last: number;
  start: number;
  moved: boolean;
};

// Keep the native range for keyboard and assistive technology. Own the pointer
// gesture so a preview changing the surrounding layout cannot end a drag.
export function ScrubSlider({
  min,
  max,
  step,
  value,
  onValue,
  onGrab,
  className,
  ...input
}: Props) {
  const drag = useRef<Drag | null>(null);
  const current = Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : min;
  const fraction = max > min ? (current - min) / (max - min) : 0;

  function move(e: PointerEvent<HTMLInputElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || e.currentTarget.disabled) return;
    if (!d.moved && e.clientX === d.start) return;
    d.moved = true;
    const x = e.clientX - d.left;
    // After hitting an end, reverse from the stop without a dead zone.
    if (x <= 0 || x >= d.travel) d.offset = 0;
    const t = Math.min(1, Math.max(0, (x - d.offset) / d.travel));
    const raw = min + t * (max - min);
    const next =
      x <= 0
        ? min
        : x >= d.travel
          ? max
          : step === "any"
            ? raw
            : Math.min(max, min + Math.round((raw - min) / step) * step);
    if (next === d.last) return;
    d.last = next;
    onValue(next);
  }
  function finish(e: PointerEvent<HTMLInputElement>) {
    if (e.pointerId === drag.current?.id) drag.current = null;
  }
  return (
    <input
      {...input}
      type="range"
      min={min}
      max={max}
      step={step}
      className={[s.slider, className].filter(Boolean).join(" ")}
      value={current}
      style={
        {
          "--thumb": 2 * radius + "px",
          "--level": `calc(${fraction * 100}% + ${radius * (1 - 2 * fraction)}px)`,
        } as React.CSSProperties
      }
      onChange={(e) => onValue(e.currentTarget.valueAsNumber)}
      onPointerDown={(e) => {
        if (
          drag.current ||
          e.button !== 0 ||
          !e.isPrimary ||
          e.currentTarget.matches(":disabled") ||
          max <= min
        )
          return;
        const el = e.currentTarget;
        const box = el.getBoundingClientRect();
        const travel = box.width - 2 * radius;
        if (travel <= 0) return;
        e.preventDefault();
        onGrab?.();
        el.focus({ preventScroll: true });
        el.setPointerCapture(e.pointerId);
        const left = box.left + radius;
        const delta = e.clientX - left - fraction * travel;
        // Grabbing the thumb near an edge must not change the value.
        const grabbed = Math.abs(delta) <= radius;
        drag.current = {
          id: e.pointerId,
          left,
          travel,
          offset: grabbed ? delta : 0,
          last: current,
          start: e.clientX,
          moved: !grabbed,
        };
        if (!grabbed) move(e);
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        move(e);
        finish(e);
      }}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    />
  );
}
