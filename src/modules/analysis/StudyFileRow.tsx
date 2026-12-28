import { Link } from "react-router-dom";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import { Board } from "../../shared/ui";
import "./study-file-row.css";

type Primary = { href: string } | { open: () => void };

export function StudyFileRow({
  kind,
  name,
  board,
  info,
  date,
  note,
  warning,
  editing,
  primary,
  label,
  children,
}: {
  kind: "gpu" | "managed" | "external";
  name: string;
  board: string[];
  info: ReactNode;
  date?: string;
  note?: ReactNode;
  warning?: boolean;
  editing?: boolean;
  primary?: Primary;
  label?: string;
  children?: ReactNode;
}) {
  const { locale, t } = useProductLocale();
  const article = useRef<HTMLElement>(null);
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    if (
      wasEditing.current &&
      !editing &&
      document.activeElement === document.body
    ) {
      article.current
        ?.querySelector<HTMLButtonElement>(".file-more")
        ?.focus({ preventScroll: true });
    }
    wasEditing.current = !!editing;
  }, [editing]);
  const action = label ?? t("open");
  const content = (
    <>
      <span className="file-board">
        <Board cards={board} small />
      </span>
      <span className="file-title">
        <strong title={name}>{name}</strong>
        {date && (
          <time dateTime={date} title={new Date(date).toLocaleString(locale)}>
            {new Date(date).toLocaleDateString(locale, {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </time>
        )}
      </span>
      <span className="file-info">{info}</span>
      {note && (
        <span className="file-note" data-warning={warning || undefined}>
          {note}
        </span>
      )}
    </>
  );
  const aria = action + " · " + name + " · " + board.join(" ");
  return (
    <article ref={article} data-kind={kind} className="study-file-row">
      {primary ? (
        "href" in primary ? (
          <Link className="file-main" aria-label={aria} to={primary.href}>
            {content}
          </Link>
        ) : (
          <button
            type="button"
            className="file-main open-policy"
            aria-label={aria}
            onClick={primary.open}
          >
            {content}
          </button>
        )
      ) : (
        <div className="file-main">{content}</div>
      )}
      {children && <div className="file-commands">{children}</div>}
    </article>
  );
}

export function StudyFileMenu({
  name,
  busy,
  rename,
  exportFile,
  trash,
}: {
  name: string;
  busy: boolean;
  rename: () => void;
  exportFile?: (() => void) | false;
  trash: () => void;
}) {
  const { locale, t } = useProductLocale();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const label = (locale === "en" ? "More actions" : "更多操作") + " · " + name;
  function step(key: string) {
    const panel = menu.current;
    if (!panel) return;
    if (!panel.matches(":popover-open")) panel.showPopover();
    const controls = Array.from(
      panel.querySelectorAll<HTMLButtonElement>("button:enabled"),
    );
    if (!controls.length) return;
    const index = controls.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      key === "ArrowDown"
        ? index + 1
        : index > 0
          ? index - 1
          : controls.length - 1;
    controls[next % controls.length].focus();
  }
  function run(action: () => void) {
    menu.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
    action();
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="file-more"
        aria-label={label}
        title={label}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            step(event.key);
          }
        }}
        disabled={busy}
        popoverTarget={id}
      >
        ⋯
      </button>
      <div
        id={id}
        ref={menu}
        role="group"
        aria-label={label}
        className="file-menu"
        popover="auto"
        onBeforeToggle={(event) => {
          const panel = event.currentTarget;
          if (event.newState !== "open" || !trigger.current) return;
          const r = trigger.current.getBoundingClientRect();
          const below = r.bottom + 150 <= window.innerHeight;
          panel.style.right = Math.max(8, window.innerWidth - r.right) + "px";
          panel.style.top = below ? r.bottom + 4 + "px" : "auto";
          panel.style.bottom = below
            ? "auto"
            : window.innerHeight - r.top + 4 + "px";
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          step(event.key);
        }}
      >
        <button type="button" disabled={busy} onClick={() => run(rename)}>
          {t("rename")}
        </button>
        <button
          type="button"
          disabled={busy || !exportFile}
          onClick={() => exportFile && run(exportFile)}
        >
          {t("export")}
        </button>
        <button
          className="file-trash"
          type="button"
          disabled={busy}
          onClick={() => run(trash)}
        >
          {t("toTrash")}
        </button>
      </div>
    </>
  );
}
