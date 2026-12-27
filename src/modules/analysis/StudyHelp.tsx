import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function StudyHelp({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const button = anchor.current, panel = note.current;
    if (!open || !button || !panel) return;
    const place = () => {
      const { left, top, bottom } = button.getBoundingClientRect();
      const { width, height } = panel.getBoundingClientRect();
      const clamp = (v: number, max: number) => Math.max(8, Math.min(v, max - 8));
      const below = bottom + 6;
      panel.style.left = clamp(left - 12, innerWidth - width) + "px";
      panel.style.top = clamp(below + height <= innerHeight - 8 ? below : top - height - 6, innerHeight - height) + "px";
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(button); resize.observe(panel);
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open]);
  return <>
    <button ref={anchor} type="button" className="study-help-button"
      popoverTarget={id} aria-label={label} title={label}>?</button>
    <div ref={note} popover="auto" role="note" id={id} className="study-help-pop"
      onToggle={event => setOpen(event.currentTarget.matches(":popover-open"))}>
      <strong>{label}</strong>
      {children}
    </div>
  </>;
}
