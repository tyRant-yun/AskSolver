import { parseRange, rangeText, effectiveRange } from "./range-text";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { RangeStudioImport } from "./RangeStudioImport";
import { RangePresetControls } from "./RangePresetControls";
import { useState, useRef, useEffect, type CSSProperties } from "react";
import { handClasses } from "../study/domain";
import { ComboCards } from "../../shared/ui";
import s from "./RangeInput.module.css";
export function RangeInput({
  label,
  weights,
  board,
  onChange,
  error,
  maxCombos = 200,
  inline = false,
  onFocusChange,
  advanced,
}: {
  label: string;
  weights: Record<string, number>;
  board: string[];
  onChange: (weights: Record<string, number>) => void;
  error?: string;
  maxCombos?: number;
  inline?: boolean;
  onFocusChange?: (value: boolean) => void;
  advanced?: React.ReactNode;
}) {
  const [focus, setFocus] = useState(false);
  const [selected, setSelected] = useState("AA"),
    [percent, setPercent] = useState(100),
    [expanded, setExpanded] = useState(false);
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const [paint, setPaint] = useState(false);
  const [history, setHistory] = useState<Record<string, number>[]>([]);
  const [future, setFuture] = useState<Record<string, number>[]>([]);
  const current = useRef(weights);
  current.current = weights;
  const commit = useRef<(next: Record<string, number>) => void>(() => {});
  commit.current = (next) => {
    setMessage("");
    setHistory((old) => [...old.slice(-49), current.current]);
    setFuture([]);
    onChange(next);
  };
  const painting = useRef<Record<string, number> | undefined>(undefined);
  useEffect(() => {
    const finish = () => {
      if (painting.current) {
        const next = painting.current;
        painting.current = undefined;
        commit.current(next);
      }
    };
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, []);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!expanded || inline) return;
    const focus = document.activeElement as HTMLElement;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      focus?.focus();
    };
  }, [expanded, inline]);
  const hand = handClasses.find((h) => h.label === selected)!,
    dead = new Set(board);
  const legal = (c: string) =>
    !dead.has(c.slice(0, 2)) && !dead.has(c.slice(2));
  let summary: ReturnType<typeof effectiveRange> | undefined,
    boardError = "";
  try {
    summary = effectiveRange(weights, board.filter(Boolean));
  } catch (e) {
    boardError = String(e);
  }
  const apply = (combos: string[], weight: number) => {
    const next = { ...weights };
    for (const c of combos) next[c] = weight;
    commit.current(next);
  };
  return (
    <section className={s.editor} aria-label={`${label}图形范围`}>
      <header hidden={inline}>
        <strong>{label}</strong>
        <span>
          输入 {summary?.inputCount ?? 0} · 公共牌排除{" "}
          {summary?.excluded.length ?? 0} · 有效 {summary?.effectiveCount ?? 0}
          {summary && summary.effectiveCount > maxCombos
            ? ` · 当前模型有效组合上限${maxCombos}`
            : ""}
        </span>
        <button
          hidden={inline}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "收起范围编辑" : "编辑范围"}
        </button>
      </header>
      {(error || boardError) && <p role="alert">{error || boardError}</p>}
      {inline && summary && summary.effectiveCount > maxCombos && (
        <p role="status">有效组合超过当前模型上限（{maxCombos}）</p>
      )}
      {!inline && summary && summary.excluded.length > 0 && (
        <details>
          <summary>
            查看{summary.excluded.length}个公牌排除组合（原始输入保留）
          </summary>
          <p>{summary.excluded.join(" ")}</p>
        </details>
      )}
      {(expanded || inline) && (
        <RangeEditorSurface
          dialogRef={dialog}
          inline={inline}
          className={`${s.dialog} ${focus ? "study-range-focus" : ""}`}
          aria-label={`${label}范围编辑器`}
          onClose={() => setExpanded(false)}
        >
          <div className="study-range-tools">
            <header>
              {!inline && <h2>{label} · 原始范围权重</h2>}
              <button
                aria-pressed={focus}
                onClick={() => {
                  setFocus(!focus);
                  onFocusChange?.(!focus);
                }}
              >
                {focus ? "恢复范围详情" : "范围矩阵聚焦"}
              </button>
              {!inline && (
                <button onClick={() => setExpanded(false)}>完成范围编辑</button>
              )}
            </header>
            <div className={s.controls}>
              <label>
                <input
                  type="checkbox"
                  checked={paint}
                  onChange={(e) => setPaint(e.target.checked)}
                />
                拖动批量赋权
              </label>
              <button
                disabled={!history.length}
                onClick={() => {
                  const previous = history[history.length - 1];
                  setHistory(history.slice(0, -1));
                  setFuture([weights, ...future]);
                  setMessage("");
                  onChange(previous);
                }}
              >
                撤销范围编辑
              </button>
              <button
                disabled={!future.length}
                onClick={() => {
                  setHistory([...history, weights]);
                  setMessage("");
                  onChange(future[0]);
                  setFuture(future.slice(1));
                }}
              >
                重做范围编辑
              </button>
              <button onClick={() => commit.current({})}>清空范围</button>
            </div>
            <details className="study-range-import">
              <summary>导入文本 / 我的范围预设</summary>

              <textarea
                aria-label={`${label}导入范围文本`}
                placeholder="AA, AKs:37.125, AcAd:100"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                onClick={() => {
                  try {
                    const next = parseRange(text);
                    commit.current(next);
                    setMessage("范围文本已导入");
                  } catch (e) {
                    setMessage(String(e));
                  }
                }}
              >
                导入范围文本
              </button>
              <button
                onClick={() => {
                  setText(rangeText(weights));
                  setMessage("当前范围已复制到文本框，可全选复制");
                }}
              >
                复制范围到文本框
              </button>
              <WorkbenchGuide topic="ranges" label="范围格式" />
              <RangePresetControls
                weights={weights}
                onLoad={(next) => {
                  commit.current(next);
                  setMessage("已加载命名范围预设");
                }}
              />
            </details>
            <RangeStudioImport
              label={label}
              board={board.filter(Boolean)}
              onApply={(next) => {
                commit.current(next);
                setMessage(`已导入 ${label} 模拟范围 · Range Studio`);
              }}
            />
            {advanced}
            {message && <p role="status">{message}</p>}
          </div>
          <div className="study-range-edit-grid">
            <div className={s.matrix} aria-label={`${label}牌类`}>
              {handClasses.map((h) => {
                const supported = h.combos,
                  w = supported.reduce((n, c) => n + (weights[c] ?? 0), 0);
                return (
                  <button
                    key={h.label}
                    disabled={false}
                    aria-label={`${label} ${h.label}`}
                    aria-pressed={selected === h.label}
                    style={
                      w > 0
                        ? ({
                            "--hu-editor-weight":
                              String((w / (supported.length * 10000)) * 100) +
                              "%",
                            background: `rgba(36,151,123,${0.12 + (0.6 * w) / (supported.length * 10000)})`,
                          } as CSSProperties)
                        : undefined
                    }
                    onPointerDown={(event) => {
                      if (
                        !paint ||
                        event.button !== 0 ||
                        !Number.isFinite(percent) ||
                        percent < 0 ||
                        percent > 100
                      )
                        return;
                      event.preventDefault();
                      painting.current = { ...weights };
                      for (const c of supported)
                        painting.current[c] = percent * 100;
                      setSelected(h.label);
                    }}
                    onPointerEnter={(event) => {
                      if (!painting.current || event.buttons !== 1) return;
                      for (const c of supported)
                        painting.current[c] = percent * 100;
                      setSelected(h.label);
                    }}
                    onClick={() => setSelected(h.label)}
                  >
                    {h.label}
                  </button>
                );
              })}
            </div>
            <section className="study-range-edit-detail">
              <div className={s.controls}>
                <b>{selected}</b>
                <label>
                  输入权重 %{" "}
                  <input
                    aria-label={`${label}输入权重`}
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    value={percent}
                    onChange={(e) => setPercent(Number(e.target.value))}
                  />
                </label>
                <button
                  disabled={
                    !Number.isFinite(percent) || percent < 0 || percent > 100
                  }
                  onClick={() => apply(hand.combos, percent * 100)}
                >
                  应用到本牌类
                </button>
                <button onClick={() => apply(hand.combos, 0)}>
                  清除本牌类
                </button>
              </div>
              <div
                className={s.combos}
                data-combo-columns={
                  hand.combos.length === 12
                    ? 4
                    : hand.combos.length === 6
                      ? 3
                      : 2
                }
              >
                {hand.combos.map((c) => (
                  <button
                    key={c}
                    disabled={
                      !Number.isFinite(percent) || percent < 0 || percent > 100
                    }
                    aria-label={`${label}组合 ${c}`}
                    aria-pressed={(weights[c] ?? 0) > 0}
                    data-blocked={!legal(c) || undefined}
                    aria-description={
                      !legal(c) ? "被公共牌阻断，保留输入权重" : undefined
                    }
                    title={!legal(c) ? "被公共牌阻断，保留输入权重" : undefined}
                    onClick={() =>
                      apply([c], (weights[c] ?? 0) > 0 ? 0 : percent * 100)
                    }
                  >
                    <ComboCards combo={c} />
                    <span className={s.comboWeight}>
                      {!legal(c) && (
                        <span aria-hidden="true" className={s.blockedMark}>
                          ⊘
                        </span>
                      )}
                      {((weights[c] ?? 0) / 100)
                        .toFixed(3)
                        .replace(/\.?0+$/, "")}
                      %
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </RangeEditorSurface>
      )}
    </section>
  );
}

function RangeEditorSurface({
  inline,
  dialogRef,
  onClose,
  children,
  ...props
}: {
  inline: boolean;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  onClose: () => void;
  children: React.ReactNode;
  className: string;
  "aria-label": string;
}) {
  if (inline)
    return (
      <div
        {...props}
        className={`${props.className} study-range-editor-inline`}
      >
        {children}
      </div>
    );
  return (
    <dialog
      {...props}
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}
