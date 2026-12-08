import type { ReactNode } from "react";
import s from "./StudyToolbar.module.css";
export function StudyToolbar({
  name,
  phase,
  onLibrary,
  onConfig,
  onSave,
  busy,
  children,
}: {
  name: string;
  phase: "preflop" | "postflop";
  onLibrary: () => void;
  onConfig: () => void;
  onSave: () => void;
  busy: boolean;
  children?: ReactNode;
}) {
  return (
    <header className={s.root}>
      <div>
        <strong>{name}</strong>
        <small>
          {phase === "preflop"
            ? "HU100BB · 来源候选 · 翻前研究"
            : "固定解 / 自定义输入 · 翻后研究"}
        </small>
      </div>
      {children}
      <button onClick={onLibrary}>打开研究</button>
      <a href="/solver/real?new=1">新建</a>
      <button onClick={onConfig}>修改局面</button>
      <button disabled={busy || phase === "preflop"} onClick={onSave}>
        保存研究
      </button>
    </header>
  );
}
