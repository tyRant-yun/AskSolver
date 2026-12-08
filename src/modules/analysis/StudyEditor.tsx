import { useState, useEffect, type ReactNode } from "react";
import type { StudyDraft, StudyTemplate } from "./study-templates";
import { studyTemplates } from "./study-templates";
import { StudyTreeEditor, type DraftUpdate } from "./StudyTreeEditor";
import { CardSlots } from "../../shared/CardSlots";
import { RangeInput } from "./RangeInput";
import {
  parseRange,
  rangeText,
  studyBoard,
  effectiveRange,
} from "./range-text";
export function StudyEditor({
  draft,
  update,
  open,
  busy,
  rangeContext,
  onClose,
  onTemplate,
  onSave,
  onPreflight,
  onAnalyze,
  message,
  recent,
}: {
  draft: StudyDraft;
  update: DraftUpdate;
  open: boolean;
  busy: boolean;
  rangeContext: string;
  onClose: () => void;
  onTemplate: (t: StudyTemplate) => void;
  onSave: () => void;
  onPreflight: () => void;
  onAnalyze: () => void;
  message: string;
  recent?: ReactNode;
}) {
  const [pickerOpen, setPickerOpen] = useState(false),
    [rangeFocus, setRangeFocus] = useState(false);
  const [tab, setTab] = useState("situation"),
    [player, setPlayer] = useState<"oop" | "ip">("oop");
  useEffect(() => setRangeFocus(false), [rangeContext]);
  let board: string[] = [],
    boardError = "";
  try {
    board = studyBoard(draft.board);
  } catch (e) {
    boardError = String(e);
  }
  const max =
    draft.model === "turn"
      ? 128
      : draft.model === "flop"
        ? 16
        : ["flop-wide", "postflop", "general", "compressed"].includes(
              draft.model,
            )
          ? 1176
          : 200;
  return (
    <section
      hidden={!open}
      className={`study-editor${rangeFocus ? " study-editor-focus" : ""}`}
      aria-label="研究配置面板"
    >
      <header>
        <div>
          <small>当前求解起点 · 自定义研究输入</small>
          <h1>
            {rangeFocus
              ? `${player.toUpperCase()}范围 · ${draft.board} · 底池${draft.pot}bb / 后手${draft.stack}bb`
              : "配置研究输入"}
          </h1>
        </div>
        <button onClick={onClose}>返回研究工作台</button>
      </header>
      <details
        className="study-template-picker"
        open={pickerOpen}
        onToggle={(e) => setPickerOpen(e.currentTarget.open)}
      >
        <summary>选择研究模板 / 切换起点</summary>
        <div className="study-template-cards">
          {studyTemplates.map((t) => (
            <button
              disabled={busy}
              key={t.id}
              onClick={() => {
                setPickerOpen(false);
                setRangeFocus(false);
                onTemplate(t);
              }}
            >
              <strong>{t.name}</strong>
              <span>{t.description}</span>
            </button>
          ))}
        </div>
      </details>
      <nav role="tablist" aria-label="研究编辑步骤">
        {[
          ["situation", "局面与双方范围"],
          ["tree", "行动树与计算"],
        ].map(([v, label]) => (
          <button
            key={v}
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
          >
            {label}
          </button>
        ))}
      </nav>
      <fieldset disabled={busy} className="study-editor-body">
        <div hidden={tab !== "situation"}>
          <div className="study-situation-strip">
            <label>
              作品名称
              <input
                aria-label="作品名称"
                value={draft.name}
                onChange={(e) => update("name", e.target.value)}
              />
            </label>
            <label>
              根底池 bb
              <input
                aria-label="根底池 bb"
                value={draft.pot}
                onChange={(e) => update("pot", e.target.value)}
              />
            </label>
            <label>
              有效后手 bb
              <input
                aria-label="有效后手 bb"
                value={draft.stack}
                onChange={(e) => update("stack", e.target.value)}
              />
            </label>
            <label>
              公共牌牌码
              <input
                aria-label="公共牌"
                value={draft.board}
                onChange={(e) => update("board", e.target.value)}
              />
            </label>
          </div>
          <CardSlots
            label="公共牌"
            cards={board}
            count={
              draft.model === "turn"
                ? 4
                : draft.model.startsWith("flop")
                  ? 3
                  : 5
            }
            onChange={(cards) => update("board", cards.join(" "))}
          />
          {boardError && <p role="alert">{boardError}</p>}
          {draft.preflopSource ? (
            <details>
              <summary>公开来源与范围交接</summary>
              <p>{draft.preflopSource}</p>
            </details>
          ) : (
            <p>
              双方范围是当前求解起点的手工假设。公共牌自动派生有效范围；原始输入和预设保留，换牌后组合可恢复。
            </p>
          )}
          <div
            className="study-range-switch"
            role="group"
            aria-label="编辑双方范围"
          >
            {(["oop", "ip"] as const).map((key) => (
              <button
                key={key}
                aria-pressed={player === key}
                onClick={() => setPlayer(key)}
              >
                <strong>
                  {key.toUpperCase()} {key === "oop" ? "先行动" : "后行动"}范围
                </strong>
                <span>{rangeStatus(draft[key], board)}</span>
              </button>
            ))}
            <button
              onClick={() => {
                update("oop", draft.ip);
                update("ip", draft.oop);
              }}
            >
              交换双方范围
            </button>
          </div>
          {(["oop", "ip"] as const).map((key) => {
            let weights: Record<string, number> = {},
              error = "";
            try {
              weights = parseRange(draft[key]);
            } catch (e) {
              error = String(e);
            }
            return (
              <div hidden={player !== key} key={key}>
                <RangeInput
                  key={`${key}:${rangeContext}`}
                  inline
                  onFocusChange={setRangeFocus}
                  label={key.toUpperCase()}
                  weights={weights}
                  board={board}
                  error={error}
                  maxCombos={max}
                  onChange={(next) => update(key, rangeText(next))}
                />
                <details>
                  <summary>原始范围文本（保留输入，不是有效范围）</summary>
                  <label>
                    原始范围文本
                    <textarea
                      aria-label={`${key.toUpperCase()} 输入范围`}
                      rows={5}
                      value={draft[key]}
                      onChange={(e) => update(key, e.target.value)}
                    />
                  </label>
                </details>
              </div>
            );
          })}
        </div>
        <div hidden={tab !== "tree"}>
          <StudyTreeEditor draft={draft} update={update} />
        </div>
      </fieldset>
      <footer className="study-editor-footer">
        <div role="status">
          {message || "先配置输入，再预检或开始真实分析。保存草稿不启动求解。"}
        </div>
        <button disabled={busy} onClick={onSave}>
          保存研究草稿
        </button>
        <button disabled={busy} onClick={onPreflight}>
          保存输入并预检
        </button>
        <button disabled={busy} onClick={onAnalyze}>
          开始分析
        </button>
      </footer>
      {recent && (
        <details>
          <summary>已有输入版本</summary>
          {recent}
        </details>
      )}
    </section>
  );
}

function rangeStatus(text: string, board: string[]) {
  try {
    const r = effectiveRange(parseRange(text), board);
    return `输入 ${r.inputCount} · 排除 ${r.excluded.length} · 有效 ${r.effectiveCount}`;
  } catch (e) {
    return String(e);
  }
}
