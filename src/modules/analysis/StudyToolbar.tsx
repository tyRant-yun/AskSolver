import type { ReactNode } from "react";
import s from "./StudyToolbar.module.css";
export function StudyToolbar({
  name,
  phase,
  onLibrary,
  onConfig,
  onSave,
  busy,
  inputAvailable = true,
  configuring = false,
  canArchive = false,
  children,
  navigation,
  appearance,
}: {
  name: string;
  phase: "preflop" | "postflop";
  onLibrary: () => void;
  onConfig: () => void;
  onSave: () => void;
  busy: boolean;
  inputAvailable?: boolean;
  configuring?: boolean;
  canArchive?: boolean;
  children?: ReactNode;
  navigation?: ReactNode;
  appearance?: ReactNode;
}) {
  const actions = (
    <>
      <button onClick={onLibrary}>打开研究</button>
      <a href="/solver/real?new=1">新建</a>
      {!configuring && (
        <button disabled={!inputAvailable} onClick={onConfig}>
          修改局面
        </button>
      )}
      {(!configuring || !navigation || canArchive) && (
        <button
          disabled={busy || phase === "preflop" || !inputAvailable}
          onClick={onSave}
        >
          {configuring && canArchive ? "保存当前解" : "保存研究"}
        </button>
      )}
      {children}
    </>
  );
  if (configuring && navigation)
    return (
      <div className="study-command-row">
        {navigation}
        <header className="hu-compact-bar" aria-label="局面编辑工具">
          <div className="hu-compact-identity">
            <b>HU</b>
            <span title={name}>{name.replace(/^HU\s+/, "") || name}</span>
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
              ? "HU · 来源候选 · 翻前研究"
              : "固定解 / 自定义输入 · 翻后研究"}
          </small>
        )}
      </div>
      {actions}
      {appearance && <div className={s.appearance}>{appearance}</div>}
    </header>
  );
}
