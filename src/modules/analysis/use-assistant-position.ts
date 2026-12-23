import {
  useRef,
  useLayoutEffect,
  type PointerEvent,
  type KeyboardEvent,
} from "react";

const storage = "riverline.assistant.dock.v1";
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function initial() {
  try {
    const data = JSON.parse(localStorage.getItem(storage) ?? "null");
    if (Number.isFinite(data?.x) && Number.isFinite(data?.y))
      return { x: clamp(data.x), y: clamp(data.y) };
  } catch {
    /* Storage is optional in private windows. */
  }
  return { x: 1, y: 1 };
}
export function useAssistantPosition(open: boolean, docked: boolean) {
  const root = useRef<HTMLElement>(null);
  const point = useRef<{ x: number; y: number } | null>(null);
  const bounds = useRef({ w: 0, h: 0 });
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const moved = useRef(false);
  const frame = useRef(0);
  function paint() {
    frame.current = 0;
    const p = point.current;
    if (!root.current || !p) return;
    const { w, h } = bounds.current;
    root.current.style.transform =
      "translate3d(" +
      Math.round(8 + w * p.x) +
      "px," +
      Math.round(8 + h * p.y) +
      "px,0)";
  }
  function measure() {
    const el = root.current;
    if (!el) return;
    bounds.current = {
      w: Math.max(0, innerWidth - el.offsetWidth - 16),
      h: Math.max(0, innerHeight - el.offsetHeight - 16),
    };
    if (frame.current) cancelAnimationFrame(frame.current);
    paint();
  }
  function save() {
    try {
      localStorage.setItem(storage, JSON.stringify(point.current));
    } catch {
      /* Remains movable for this session. */
    }
  }
  useLayoutEffect(() => {
    point.current ??= initial();
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root.current!);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      drag.current = null;
    };
  }, [open, docked]);
  function flip() {
    if (point.current) {
      point.current.x = point.current.x > 0.5 ? 0 : 1;
      paint();
      save();
    }
  }
  const handle = {
    title: "拖动或用方向键移动",
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || !e.isPrimary || !point.current) return;
      moved.current = false;
      if (docked && open) return;
      measure();
      const { x, y } = point.current;
      drag.current = {
        id: e.pointerId,
        x: e.clientX - x * bounds.current.w,
        y: e.clientY - y * bounds.current.h,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current,
        p = point.current;
      if (d?.id !== e.pointerId || !p) return;
      const { w, h } = bounds.current;
      const dx = e.clientX - d.x,
        dy = e.clientY - d.y;
      if (!moved.current && Math.hypot(dx - p.x * w, dy - p.y * h) < 4) return;
      moved.current = true;
      if (w) p.x = clamp(dx / w);
      if (h) p.y = clamp(dy / h);
      if (!frame.current) frame.current = requestAnimationFrame(paint);
    },
    onLostPointerCapture() {
      drag.current = null;
      if (moved.current) save();
    },
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      const p = point.current;
      if (
        !p ||
        !["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.key) ||
        (open && docked)
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      const { w, h } = bounds.current;
      if (w)
        p.x = clamp(
          p.x +
            ((Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")) *
              24) /
              w,
        );
      if (h)
        p.y = clamp(
          p.y +
            ((Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")) *
              24) /
              h,
        );
      paint();
      save();
    },
  };
  return { root, handle, moved, flip };
}
