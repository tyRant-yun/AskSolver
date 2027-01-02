import { ToolIcon } from "../../shared/ToolIcon";
import { useProductLocale } from "../../i18n/product-locale";
import type { ReactNode } from "react";
import s from "./StudyToolbar.module.css";
export function StudyToolbar({
  name,
  tableLabel = "HU",
  phase,
  onLibrary,
  onConfig,
  onSave,
  busy,
  inputAvailable = true,
  configuring = false,
  canArchive = false,
  children,
  tools,
}: {
  name: string;
  tableLabel?: string;
  phase: "preflop" | "postflop";
  onLibrary: () => void;
  onConfig: () => void;
  onSave: () => void;
  busy: boolean;
  inputAvailable?: boolean;
  configuring?: boolean;
  canArchive?: boolean;
  children?: ReactNode;
  tools?: ReactNode;
}) {
  const { t, locale } = useProductLocale();
  const title = name.replace(/^HU\s+/, "") || name || (locale === "en" ? "Untitled study" : "未命名研究");
  const actions = (
    <>
      <button onClick={onLibrary}><ToolIcon name="open" />{t("openStudy")}</button>
      <a href="/solver/real?new=1"><ToolIcon name="add" />{t("new")}</a>
      {!configuring && (
        <button disabled={!inputAvailable} onClick={onConfig}>
          {t("editSpot")}
        </button>
      )}
      {(!configuring || !tools || canArchive) && (
        <button
          disabled={busy || phase === "preflop" || !inputAvailable}
          onClick={onSave}
        >
          {configuring && canArchive ? t("saveSolve") : t("saveStudy")}
        </button>
      )}
      {children}
    </>
  );
  if (configuring && tools)
    return (
      <div className="study-command-row">
        {tools}
        <header className="hu-compact-bar" aria-label={t("spotTools")}>
          <div className="hu-compact-identity">
            <b>{tableLabel}</b>
            <span title={title}>{title}</span>
          </div>
          <div className="hu-compact-actions">{actions}</div>
        </header>
      </div>
    );
  return (
    <header className={configuring ? s.root + " " + s.configuring : s.root}>
      <div>
        <strong>{name}</strong>
        {!configuring && (
          <small>
            {phase === "preflop"
              ? t("preflop")
              : t("postflop")}
          </small>
        )}
      </div>
      {actions}
    </header>
  );
}
