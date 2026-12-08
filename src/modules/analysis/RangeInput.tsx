import { parseRange, rangeText } from "./range-text";
import { RangePresetControls } from "./RangePresetControls";
import { useState, useRef, useEffect } from "react";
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
}: {
  label: string;
  weights: Record<string, number>;
  board: string[];
  onChange: (weights: Record<string, number>) => void;
  error?: string;
  maxCombos?: number;
}) {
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
    if (!expanded) return;
    const focus = document.activeElement as HTMLElement;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      focus?.focus();
    };
  }, [expanded]);
  const hand = handClasses.find((h) => h.label === selected)!,
    dead = new Set(board);
  const legal = (c: string) =>
    !dead.has(c.slice(0, 2)) && !dead.has(c.slice(2));
  const count = Object.values(weights).filter((v) => v > 0).length;
  const apply = (combos: string[], weight: number) => {
    const next = { ...weights };
    for (const c of combos) if (legal(c)) next[c] = weight;
    commit.current(next);
  };
  return (
    <section className={s.editor} aria-label={`${label}图形范围`}>
      <header>
        <strong>{label}</strong>
        <span>
          {count} 个组合
          {count > maxCombos ? ` · 超过${maxCombos}上限，提交前请缩小范围` : ""}
        </span>
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起范围编辑" : "编辑范围"}
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {expanded && (
        <dialog
          ref={dialog}
          className={s.dialog}
          aria-label={`${label}范围编辑器`}
          onCancel={(e) => {
            e.preventDefault();
            setExpanded(false);
          }}
        >
          <header>
            <h2>{label} 输入范围</h2>
            <button onClick={() => setExpanded(false)}>完成范围编辑</button>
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
                onChange(previous);
              }}
            >
              撤销范围编辑
            </button>
            <button
              disabled={!future.length}
              onClick={() => {
                setHistory([...history, weights]);
                onChange(future[0]);
                setFuture(future.slice(1));
              }}
            >
              重做范围编辑
            </button>
            <button onClick={() => commit.current({})}>清空范围</button>
          </div>
          <p>
            支持 AA、AKs:37.125、AcAd:100（百分数）；不支持 +
            或区间语法。每次导入完整替换，错误不修改范围。
          </p>
          <textarea
            aria-label={`${label}导入范围文本`}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            onClick={() => {
              try {
                const next = parseRange(text);
                if (Object.keys(next).some((c) => !legal(c)))
                  throw Error("导入包含与公共牌冲突的组合，请先移除");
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
          <RangePresetControls
            weights={weights}
            onLoad={(next) => {
              if (Object.keys(next).some((c) => !legal(c))) {
                setMessage("预设包含公共牌冲突，请先在文本中移除");
                return;
              }
              commit.current(next);
              setMessage("已加载命名范围预设");
            }}
          />
          {message && <p role="status">{message}</p>}
          <div className={s.matrix} aria-label={`${label}牌类`}>
            {handClasses.map((h) => {
              const supported = h.combos.filter(legal),
                w = supported.reduce((n, c) => n + (weights[c] ?? 0), 0);
              return (
                <button
                  key={h.label}
                  disabled={!supported.length}
                  aria-label={`${label} ${h.label}`}
                  aria-pressed={selected === h.label}
                  style={
                    w > 0
                      ? {
                          background: `rgba(36,151,123,${0.12 + (0.6 * w) / (supported.length * 10000)})`,
                        }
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
            <button onClick={() => apply(hand.combos, 0)}>清除本牌类</button>
          </div>
          <div className={s.combos}>
            {hand.combos.map((c) => (
              <button
                key={c}
                disabled={
                  !legal(c) ||
                  !Number.isFinite(percent) ||
                  percent < 0 ||
                  percent > 100
                }
                aria-label={`${label}组合 ${c}`}
                aria-pressed={(weights[c] ?? 0) > 0}
                onClick={() =>
                  apply([c], (weights[c] ?? 0) > 0 ? 0 : percent * 100)
                }
              >
                <ComboCards combo={c} />
                <span>
                  {((weights[c] ?? 0) / 100).toFixed(3).replace(/\.?0+$/, "")}%
                </span>
              </button>
            ))}
          </div>
        </dialog>
      )}
    </section>
  );
}
