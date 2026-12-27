import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useProductLocale } from "../i18n/product-locale";
import {
  appearanceSnapshot,
  chooseAppearance,
  subscribeAppearance,
  themes,
} from "./appearance-state";
import type { DesktopTheme } from "./desktop-appearance";
import "./appearance-menu.css";

const labels = {
  "zh-CN": {
    title: "外观",
    coral: ["暖珊瑚", "暖白底 · 珊瑚红"],
    porcelain: ["瓷白", "中性白 · 靛蓝"],
    obsidian: ["黑曜", "深石墨 · 薄荷青"],
    loading: "正在读取外观",
    saving: "正在保存外观",
    temporary: "外观未保存，仅在当前窗口生效",
    backup: "工作区只读，更改仅在当前窗口生效",
    ready: "",
  },
  en: {
    title: "Appearance",
    coral: ["Coral", "Warm white · Coral red"],
    porcelain: ["Porcelain", "Neutral white · Indigo"],
    obsidian: ["Obsidian", "Graphite · Mint"],
    loading: "Loading appearance",
    saving: "Saving appearance",
    temporary: "Appearance not saved. Applies to this window only.",
    backup: "Read-only workspace. Changes apply to this window only.",
    ready: "",
  },
} as const;

function Preview({ theme }: { theme: DesktopTheme }) {
  return (
    <span className="appearance-preview" data-sample={theme} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export function ProductAppearanceMenu() {
  const { locale } = useProductLocale();
  const copy = labels[locale];
  const { theme, status } = useSyncExternalStore(
    subscribeAppearance,
    appearanceSnapshot,
  );
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const viaKeyboard = useRef(false);
  const text = copy[theme][0];
  const temporary = status === "temporary" || status === "backup";

  function close(restore = true) {
    setOpen(false);
    const target = previous.current;
    previous.current = null;
    if (restore) {
      (target?.isConnected ? target : trigger.current)?.focus({
        preventScroll: true,
      });
    }
  }

  function show(keyboard: boolean) {
    viaKeyboard.current = keyboard;
    const active = document.activeElement;
    previous.current =
      active instanceof HTMLElement && active !== document.body
        ? active
        : trigger.current;
    setOpen(true);
  }

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element || !open) return;
    const position = () => {
      const anchor = trigger.current!.getBoundingClientRect();
      const right = Math.max(
        8,
        Math.min(
          innerWidth - anchor.right,
          innerWidth - element.offsetWidth - 8,
        ),
      );
      element.style.right = right + "px";
      element.style.top = anchor.bottom + 7 + "px";
    };
    position();
    // Pointer activation retains the editor's focus. In particular it must not
    // commit partially typed amounts or drop a browser text selection on blur.
    const checked = element.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    if (viaKeyboard.current) checked?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      const node = event.target as Node;
      if (!element.contains(node) && !trigger.current?.contains(node))
        close(false);
    };
    const move = (event: KeyboardEvent) => {
      const { key } = event;
      const within = element.contains(document.activeElement);
      if (key === "Tab") {
        if (within) trigger.current?.focus({ preventScroll: true });
        close(false);
        return;
      }
      if (key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        close();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
        if (!within && !event.ctrlKey && !event.altKey && key.length === 1)
          close(false);
        return;
      }
      event.stopPropagation();
      event.preventDefault();
      const items = [...element.querySelectorAll("button")];
      const index = items.indexOf(
        (within ? document.activeElement : checked) as HTMLButtonElement,
      );
      const next =
        key === "Home"
          ? 0
          : key === "End"
            ? items.length - 1
            : (index + (key === "ArrowDown" ? 1 : -1) + items.length) %
              items.length;
      items[next]?.focus();
    };
    document.addEventListener("keydown", move, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("resize", position);
    return () => {
      document.removeEventListener("keydown", move, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("resize", position);
    };
  }, [open]);

  return (
    <div className="appearance-control">
      <button
        ref={trigger}
        type="button"
        className="product-appearance-toggle"
        aria-label={copy.title + " · " + text}
        title={copy[status] || copy.title + " · " + text}
        aria-describedby={id + "-status"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-temporary={temporary || undefined}
        onMouseDown={(e) => {
          if (e.button === 0) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show(true);
          }
        }}
        onClick={(event) => (open ? close() : show(event.detail === 0))}
      >
        <span className="appearance-swatch" aria-hidden="true" />
        <span>{text}</span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m2.5 4.5 3.5 3.4 3.5-3.4"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <span id={id + "-status"} role="status" className="appearance-status">
        {copy[status]}
      </span>
      {open && (
        <div
          className="appearance-menu"
          ref={menu}
          role="menu"
          aria-label={copy.title}
          id={id}
          onMouseDown={(e) => {
            if (e.button === 0) e.preventDefault();
          }}
        >
          <strong aria-hidden="true">{copy.title}</strong>
          {themes.map((item) => (
            <button
              type="button"
              role="menuitemradio"
              key={item}
              tabIndex={-1}
              data-theme={item}
              aria-checked={item === theme}
              aria-label={copy[item][0]}
              onClick={() => {
                chooseAppearance(item);
                close();
              }}
            >
              <Preview theme={item} />
              <span>
                {copy[item][0]}
                <small>{copy[item][1]}</small>
              </span>
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="m2.5 8 3.7 3.7L13.5 4.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          ))}
          {temporary && <p role="note">{copy[status]}</p>}
        </div>
      )}
    </div>
  );
}
