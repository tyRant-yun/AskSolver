import { studyText } from "../../i18n/study-copy";
import {
  useRef,
  useState,
  useLayoutEffect,
  type PointerEvent,
  type KeyboardEvent,
} from "react";

const storage = "riverline.assistant.dock.v1";
type PositionMode = "default" | "custom";
const defaults = { x: 1, y: 1, width: 442, height: 710, dockWidth: 442, positionMode: "default" as PositionMode };
const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
function initial() {
  const point = { ...defaults };
  try {
    const data = JSON.parse(localStorage.getItem(storage) ?? "null");
    // A legacy saved x/y represents a user anchor. Never migrate it simply
    // because the application has a new first-use placement.
    if (data?.positionMode !== "default" && Number.isFinite(data?.x) && Number.isFinite(data?.y))
      point.positionMode = "custom";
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

// The unused span between the main navigation and right-side header tools
// is common to setup, action-tree, compute and solved workbench views.
function textBounds(element: Element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}
function pickHorizontalGap(left:number,right:number,width:number,preferred:number,obstacles:DOMRect[]) {
  let gaps = [[left,right]];
  for (const rect of obstacles) {
    gaps = gaps.flatMap(([a,b]) =>
      rect.right + 8 <= a || rect.left - 8 >= b
        ? [[a,b]]
        : [[a,Math.min(b,rect.left-8)],[Math.max(a,rect.right+8),b]]
            .filter(([start,end])=>end-start>=width),
    );
  }
  return gaps.filter(([a,b])=>b-a>=width)
    .map(([a,b])=>clamp(preferred,a,b-width))
    .sort((a,b)=>Math.abs(a-preferred)-Math.abs(b-preferred))[0];
}
function defaultLauncher(width: number, height: number) {
  const inspector = document.querySelector(".hu-research-workbench .hu-inspector");
  const tabs = inspector?.querySelector(".hu-tabs");
  const label = inspector?.querySelector(".hu-inspector-label");
  const values = label?.querySelector(".hu-combo-values");
  if (inspector && tabs && label && values) {
    const panel = inspector.getBoundingClientRect();
    const top = tabs.getBoundingClientRect().top + 8;
    const yEnd = top + height;
    // Reserve the whole metric strip; the orb may overlap only the empty
    // horizontal span of the tab/title rows highlighted by the user.
    if (top >= 8 && yEnd <= values.getBoundingClientRect().top - 4 && yEnd <= innerHeight - 8) {
      const obstacles = [
        ...Array.from(tabs.querySelectorAll("button"), b => b.getBoundingClientRect()),
        ...Array.from(label.children).filter(el => el !== values).map(textBounds),
      ].filter(rect => rect.width > 0 && rect.bottom > top && rect.top < yEnd);
      const preferred = panel.left + panel.width * .8 - width / 2;
      const choice = pickHorizontalGap(panel.left+8,panel.right-8,width,preferred,obstacles);
      if (choice !== undefined) return {x:choice, y:top, anchor:"inspector"};
    }
  }
  const header = document.querySelector(".product-header");
  const nav = header?.querySelector("nav")?.getBoundingClientRect();
  if (header && nav) {
    const controls = Array.from(header.querySelectorAll(".product-header-appearance :is(button,select,a)"))
      .map(el => el.getBoundingClientRect())
      .filter(rect => rect.width > 0 && rect.left > nav.right);
    const left = nav.right + 8;
    const right = Math.min(innerWidth - 8, ...controls.map(rect => rect.left)) - 8;
    const status=document.querySelector(".hu-compact-bar");
    const preferred=(left+right-width)/2;
    for(const y of [8,0]){
      const obstacles = status ? Array.from(status.querySelectorAll("button,a,input,select,[role=button],span,b,strong,small"))
       .map(el=>el.matches("button,a,input,select,[role=button]")?el.getBoundingClientRect():textBounds(el))
       .filter(rect=>rect.width>0&&rect.bottom>y&&rect.top<y+height) : [];
      const choice=pickHorizontalGap(left,right,width,preferred,obstacles);
      if(choice!==undefined)return {x:choice,y,anchor:"header"};
    }
  }
  // If no header or safe gap exists (e.g. an unusually narrow embedded
  // viewport), retain the established compact fallback rather than cover nav.
  return { x: Math.max(8, innerWidth - 8 - width), y: Math.max(8, innerHeight - 8 - height), anchor:"viewport" };
}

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
    el.dataset.positionMode = p.positionMode;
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
    const position = !open && p.positionMode === "default"
      ? defaultLauncher(el.offsetWidth, el.offsetHeight)
      : {x: 8 + Math.max(0, innerWidth - 16 - el.offsetWidth) * p.x,
         y: 8 + Math.max(0, innerHeight - 16 - el.offsetHeight) * p.y, anchor:"custom"};
    el.dataset.defaultAnchor = position.anchor;
    el.style.transform = `translate3d(${Math.round(position.x)}px,${Math.round(position.y)}px,0)`;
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
    // CEF may finish resizing the panel after the window resize and media
    // change events. Re-anchor to the final box without interrupting drags.
    const panel = open && !pinned ? new ResizeObserver(() => {
      if (!drag.current) flush();
    }) : null;
    if (root.current) panel?.observe(root.current);
    point.current ??= initial();
    setMoveTarget(point.current.x > 0.5 ? "left" : "right");
    flush();
    const reflow = () => {
      drag.current = null;
      flush();
    };
    window.addEventListener("resize", reflow);
    // Both header and inspector can change when the view, locale, active
    // hand or computation changes. Follow the actual default anchor geometry.
    const header = !open ? document.querySelector(".product-header") : null;
    let inspector: Element | null = null, status: Element | null = null;
    const observer = !open ? new ResizeObserver(() => {
      if (point.current?.positionMode === "default") flush();
    }) : null;
    const observeSurfaces = () => {
      if (!observer || point.current?.positionMode === "custom") return;
      observer.disconnect();
      if (header) {
        observer.observe(header);
        header.querySelectorAll("nav,button,select,a").forEach(el => observer.observe(el));
      }
      status=document.querySelector(".hu-compact-bar");
      if(status){
        observer.observe(status);
        status.querySelectorAll("button,a,span,b,strong,small").forEach(el=>observer.observe(el));
      }
      inspector = document.querySelector(".hu-research-workbench .hu-inspector");
      if(inspector){
        observer.observe(inspector);
        inspector.querySelectorAll(".hu-tabs,.hu-tabs button,.hu-inspector-label,.hu-inspector-label > *").forEach(el=>observer.observe(el));
      }
      flush();
    };
    const mutations = !open ? new MutationObserver(records => {
      if (point.current?.positionMode === "custom") return;
      const next = document.querySelector(".hu-research-workbench .hu-inspector");
      const nextStatus=document.querySelector(".hu-compact-bar");
      if(next!==inspector || nextStatus!==status || records.some(r=>header?.contains(r.target)||inspector?.contains(r.target)||status?.contains(r.target)))
        observeSurfaces();
    }) : null;
    mutations?.observe(document.body,{childList:true,subtree:true,characterData:true});
    const onScroll = (event: Event) => {
      if (point.current?.positionMode === "default" && inspector?.contains(event.target as Node)) flush();
    };
    document.addEventListener("scroll",onScroll,true);
    observeSurfaces();
    return () => {
      document.removeEventListener("scroll",onScroll,true);
      mutations?.disconnect();
      panel?.disconnect();
      observer?.disconnect();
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
    p.positionMode = "custom";
    save();
  }
  function reset() {
    const p = point.current;
    if (!open || !p) return;
    p.positionMode = "default";
    p.x = defaults.x;
    p.y = defaults.y;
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
      p.positionMode = "custom";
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
