import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

function Checkmark() {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
    >
      <path
        d="m3 8.5 3.2 3.2L13 5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HuMaterialPicker({
  selected,
  options,
  onSelect,
}: {
  selected: string;
  options: Readonly<Record<string, string>>;
  onSelect: (value: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const entries = Object.entries(options);
  const items = () =>
    Array.from(
      menu.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"]',
      ) ?? [],
    );

  function position() {
    const anchor = trigger.current;
    const panel = menu.current;
    if (!anchor || !panel) return;
    const rect = anchor.getBoundingClientRect();
    const { offsetWidth, offsetHeight } = panel;
    panel.style.left =
      Math.max(
        8,
        Math.min(innerWidth - offsetWidth - 8, rect.right - offsetWidth),
      ) + "px";
    const below = rect.bottom + 5;
    panel.style.top =
      (below + offsetHeight <= innerHeight - 8
        ? below
        : Math.max(8, rect.top - offsetHeight - 5)) + "px";
  }

  function begin() {
    const panel = menu.current;
    if (!panel || panel.matches(":popover-open")) return;
    panel.showPopover();
    setOpen(true);
    position();
    (
      items().find((item) => item.getAttribute("aria-checked") === "true") ??
      items()[0]
    )?.focus({ preventScroll: true });
  }

  function end(returnFocus: boolean) {
    const panel = menu.current;
    if (!panel?.matches(":popover-open")) return;
    panel.hidePopover();
    setOpen(false);
    if (returnFocus) trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);

  function menuKeys(event: KeyboardEvent) {
    if (event.key === "Tab") {
      end(true);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      end(true);
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const choices = items();
    const index = choices.indexOf(document.activeElement as HTMLButtonElement);
    const target =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? choices.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + choices.length) %
            choices.length;
    choices[target]?.focus({ preventScroll: true });
  }

  return (
    <div className="hu-material-select">
      <button
        type="button"
        className="hu-material-trigger"
        ref={trigger}
        aria-label="界面风格"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={id}
        title={"当前材质：" + options[selected]}
        onClick={() => (open ? end(true) : begin())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            begin();
          }
        }}
      >
        <span
          aria-hidden="true"
          className="hu-material-swatch"
          data-material={selected}
        />
        <span className="hu-material-current">{options[selected]}</span>
        <svg
          aria-hidden="true"
          className="hu-material-chevron"
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
        >
          <path
            d="m3 4.5 3 3 3-3"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <div
        ref={menu}
        id={id}
        role="menu"
        aria-label="选择界面材质"
        popover="auto"
        className="hu-material-menu"
        onKeyDown={menuKeys}
        onToggle={(event) =>
          setOpen(event.currentTarget.matches(":popover-open"))
        }
      >
        {entries.map(([value, title]) => (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={value === selected}
            tabIndex={-1}
            onClick={() => {
              onSelect(value);
              end(true);
            }}
          >
            <span
              aria-hidden="true"
              className="hu-material-swatch"
              data-material={value}
            />
            <span>{title}</span>
            {value === selected && <Checkmark />}
          </button>
        ))}
      </div>
    </div>
  );
}
