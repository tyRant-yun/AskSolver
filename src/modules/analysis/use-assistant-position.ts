import { studyText } from "../../i18n/study-copy";
import {
  useRef,
  useState,
  useLayoutEffect,
  type PointerEvent,
  type KeyboardEvent,
} from "react";

const storage = "riverline.assistant.dock.v1";
const defaults = { x: 1, y: 1, width: 442, height: 710, dockWidth: 442 };
const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
function initial() {
  const point = { ...defaults };
  try {
    const data = JSON.parse(localStorage.getItem(storage) ?? "null");
    for (const k of ["x", "y", "width", "height", "dockWidth"] as const) {
      if (Number.isFinite(data?.[k]))
        point[k] =
          k === "x" || k === "y"
            ? clamp(data[k])
            : clamp(data[k], k === "height" ? 360 : 320, 16384);
    }
  } catch {
    /* Storage is optional. */
  }
  return point;
}
type Drag = { id: number; edge: string; x: number; y: number; rect: DOMRect };
const dockLimit = () =>
  innerWidth >= 1280 ? innerWidth - 800 : innerWidth - 16;

export function useAssistantPosition(open: boolean, docked: boolean) {
  const root = useRef<HTMLElement>(null);
  const point = useRef<typeof defaults | null>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const frame = useRef(0);
  const [moveTarget, setMoveTarget] = useState<"left" | "right">("left");
  const pinned = open && docked;
  function paint() {
    frame.current = 0;
    const p = point.current,
      el = root.current;
    if (!p || !el) return;
    el.dataset.defaultCorner = String(!open && p.x > 0.99 && p.y > 0.99);
    if (pinned) {
      const w = Math.min(p.dockWidth, dockLimit());
      el.style.setProperty("--panel-width", w + "px");
      document.body.style.setProperty("--rl-assistant-inset", w + 8 + "px");
      return;
    }
    if (open) {
      el.style.setProperty("--panel-width", p.width + "px");
      el.style.setProperty("--panel-height", p.height + "px");
    }
    const x = 8 + Math.max(0, innerWidth - 16 - el.offsetWidth) * p.x;
    const y = 8 + Math.max(0, innerHeight - 16 - el.offsetHeight) * p.y;
    el.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
  }
  function flush() {
    cancelAnimationFrame(frame.current);
    paint();
  }
  function save() {
    flush();
    if (point.current) setMoveTarget(point.current.x > 0.5 ? "left" : "right");
    try {
      localStorage.setItem(storage, JSON.stringify(point.current));
    } catch {
      /* Private mode. */
    }
  }
  useLayoutEffect(() => {
    point.current ??= initial();
    setMoveTarget(point.current.x > 0.5 ? "left" : "right");
    flush();
    const reflow = () => {
      drag.current = null;
      flush();
    };
    window.addEventListener("resize", reflow);
    // The closed launcher changes size between setup and a result without
    // changing the viewport or the persisted normalized anchor.
    const launcherResize = !open && root.current ? new ResizeObserver(flush) : null;
    if (launcherResize && root.current) launcherResize.observe(root.current);
    return () => {
      launcherResize?.disconnect();
      window.removeEventListener("resize", reflow);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      drag.current = null;
      if (pinned) document.body.style.removeProperty("--rl-assistant-inset");
    };
  }, [open, docked]);
  function flip() {
    const p = point.current;
    if (!p) return;
    p.x = p.x > 0.5 ? 0 : 1;
    save();
  }
  function reset() {
    const p = point.current;
    if (!open || !p) return;
    if (pinned) p.dockWidth = defaults.dockWidth;
    else {
      p.width = defaults.width;
      p.height = defaults.height;
    }
    save();
  }
  // Use the original rectangle for the entire gesture. Keep the opposite edge fixed,
  // even when the panel touches the viewport or changes its internal layout.
  function adjust(rect: DOMRect, edge: string, dx: number, dy: number) {
    const p = point.current!;
    if (pinned) {
      p.dockWidth = Math.max(320, Math.min(dockLimit(), rect.width - dx));
      return;
    }
    const w = innerWidth - 16,
      h = innerHeight - 16;
    let left = rect.left - 8,
      top = rect.top - 8;
    if (!edge) {
      left += dx;
      top += dy;
    }
    if (edge.includes("w") || edge.includes("e")) {
      const west = edge.includes("w"),
        right = left + rect.width;
      p.width = Math.max(
        320,
        Math.min(west ? right : w - left, rect.width + (west ? -dx : dx)),
      );
      if (west) left = right - p.width;
    }
    if (edge.includes("n") || edge.includes("s")) {
      const north = edge.includes("n"),
        bottom = top + rect.height;
      p.height = Math.max(
        360,
        Math.min(north ? bottom : h - top, rect.height + (north ? -dy : dy)),
      );
      if (north) top = bottom - p.height;
    }
    const freeX = w - (open ? p.width : rect.width),
      freeY = h - (open ? p.height : rect.height);
    if (freeX > 0) p.x = clamp(left / freeX);
    if (freeY > 0) p.y = clamp(top / freeY);
  }
  const gesture = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      const edge = e.currentTarget.dataset.resize ?? "";
      if (
        e.button !== 0 ||
        !e.isPrimary ||
        !point.current ||
        drag.current ||
        (pinned && !edge)
      )
        return;
      moved.current = false;
      drag.current = {
        id: e.pointerId,
        edge,
        x: e.clientX,
        y: e.clientY,
        rect: root.current!.getBoundingClientRect(),
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      const dx = e.clientX - d.x,
        dy = e.clientY - d.y;
      if (!moved.current && Math.hypot(dx, dy) < (d.edge ? 1 : 4)) return;
      moved.current = true;
      adjust(d.rect, d.edge, dx, dy);
      if (!frame.current) frame.current = requestAnimationFrame(paint);
    },
    onLostPointerCapture(e: PointerEvent<HTMLElement>) {
      if (drag.current?.id !== e.pointerId) return;
      drag.current = null;
      if (moved.current) save();
    },
  };
  const handle = {
    ...gesture,
    title: open
      ? studyText("resizeCoach")
      : studyText("moveCoach"),
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      const p = point.current;
      if (
        !p ||
        !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      const dx =
        (Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")) * 24;
      const dy =
        (Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")) * 24;
      const r = root.current!.getBoundingClientRect();
      if (open && e.shiftKey) {
        if (pinned)
          p.dockWidth = Math.max(320, Math.min(dockLimit(), r.width + dx));
        else {
          if (dx)
            p.width = Math.max(320, Math.min(innerWidth - 16, r.width + dx));
          if (dy)
            p.height = Math.max(360, Math.min(innerHeight - 16, r.height + dy));
        }
      } else if (!pinned) adjust(r, "", dx, dy);
      save();
    },
  };
  return { root, handle, moved, flip, moveTarget, gesture, reset };
}
