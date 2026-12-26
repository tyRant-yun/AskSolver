import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useProductAppearance } from "../../app/product-appearance";
import shell from "./RangeStudio.module.css";
import { useProductLocale } from "../../i18n/product-locale";
import type { StudyDraft } from "./study-templates";
import { readPreflopTableContext } from "./preflop-table-context";
import { parseRange, studyBoard } from "./range-text";
import {
  favoriteDraft,
  hasSnapshot,
  readFavorite,
  snapshotFilename,
} from "./studio-favorites";
import { customSnapshot, type Side } from "./studio-pair";
import { defaultPreset, seatOptions } from "./studio-presets";
import {
  buildStep,
  hasOverrides,
  loadedStep,
  sceneError,
  tr,
  type SceneForm,
  type SceneStep,
} from "./studio-scene";
import {
  effectiveSnapshotRanges,
  parseRangeSnapshot,
  snapshotDraft,
  type RangeSnapshot,
} from "./studio-snapshot";
import { RangeScenarioHands } from "./RangeScenarioHands";
import { RangeScenarioSettings } from "./RangeScenarioSettings";
import { RangeScenarioLibrary } from "./RangeScenarioLibrary";
import styles from "./RangeScenarios.module.css";

type Props = {
  draft?: StudyDraft;
  currentLine?: () => RangeSnapshot;
  disabled?: boolean;
  onApply?: (draft: StudyDraft, amounts: boolean) => void;
  onLeave?: () => void;
};

export function RangeScenarios(props: Props) {
  useProductLocale();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={styles.launch}
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        {props.currentLine && props.draft
          ? tr("预览本线双方", "Preview pair")
          : tr("场景与收藏", "Scenes & favorites")}
      </button>
      {open &&
        createPortal(
          <SceneDialog {...props} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function fromDraft(d: StudyDraft) {
  const ctx = readPreflopTableContext(d.preflopTableContext);
  const table = ctx?.table ?? "hu";
  const pos = ctx
    ? seatOptions(table, "srp").find(
        (p) => ctx.seats.includes(p.first) && ctx.seats.includes(p.second),
      )
    : undefined;
  const { first, second } = pos ?? defaultPreset(table);
  const weights = { oop: parseRange(d.oop), ip: parseRange(d.ip) };
  return loadedStep(
    customSnapshot(
      { table, first, second, pot: d.pot, stack: d.stack },
      weights,
    ),
  );
}
function initialStep({ draft, currentLine }: Props) {
  if (currentLine && draft) {
    try {
      return { step: loadedStep(currentLine()), note: "" };
    } catch (e) {
      return { step: buildStep(defaultPreset()), note: sceneError(e) };
    }
  }
  if (draft && (draft.oop || draft.ip)) {
    try {
      return { step: fromDraft(draft), note: "" };
    } catch (e) {
      return {
        step: buildStep(defaultPreset()),
        note:
          tr("当前两席尚不完整。", "Current pair is incomplete. ") +
          sceneError(e),
      };
    }
  }
  return { step: buildStep(defaultPreset()), note: "" };
}
function download(snapshot: RangeSnapshot) {
  const s = parseRangeSnapshot(snapshot);
  const blob = new Blob([JSON.stringify(s)], { type: "application/json" });
  if (blob.size > 512 * 1024) throw Error("range-snapshot-size");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = snapshotFilename(s);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
type History = { past: SceneStep[]; current: SceneStep; future: SceneStep[] };

function SceneDialog(props: Props & { close: () => void }) {
  const { close, draft, currentLine, onApply, onLeave } = props;
  const { coral, night } = useProductAppearance();
  const modal = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [start] = useState(() => initialStep(props));
  const [history, setHistory] = useState<History>(() => ({
    past: [],
    current: start.step,
    future: [],
  }));
  const [pending, setPending] = useState<SceneForm>();
  const [restore] = useState(() =>
    !currentLine && draft && hasSnapshot(draft.preflopSource)
      ? draft
      : undefined,
  );
  const [busy, setBusy] = useState(!!restore);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState(start.note);
  const [library, setLibrary] = useState(false);
  const [side, setSide] = useState<Side>("oop");
  const [keep, setKeep] = useState(true);
  const [compare, setCompare] = useState<{
    snapshot: RangeSnapshot;
    name: string;
  }>();
  const [boardText, setBoard] = useState(draft?.board ?? "");
  const current = history.current,
    s = current.snapshot,
    form = pending ?? current.form;
  const board = useMemo(() => {
    try {
      return { cards: studyBoard(boardText), error: "" };
    } catch (e) {
      return { cards: [], error: sceneError(e) };
    }
  }, [boardText]);
  const validation = useMemo(() => {
    try {
      parseRangeSnapshot(s);
      try {
        effectiveSnapshotRanges(s, board.cards);
        return { usable: true, error: board.error };
      } catch (e) {
        return { usable: true, error: sceneError(e) };
      }
    } catch (e) {
      return { usable: false, error: sceneError(e) };
    }
  }, [s, board]);
  const canSave = validation.usable && !pending;
  const canUse = canSave && !validation.error;
  const dead = s.history.reduce(
    (n, a) => n + (a.action === "fold" ? a.toCbb : 0),
    0,
  );
  const manual = hasOverrides(s);

  useEffect(() => {
    const d = modal.current!;
    d.showModal();
    return () => d.close();
  }, []);
  // Reopen a recipe only if its amounts, seats, history and raw weights
  // still describe this study. An edited draft remains a custom pair.
  useEffect(() => {
    if (!restore) return;
    let active = true;
    void readFavorite(restore)
      .then(({ snapshot, recipe }) => {
        if (!active) return;
        setHistory({
          past: [],
          current: loadedStep(snapshot, recipe),
          future: [],
        });
        setProblem("");
      })
      .catch((e) => {
        if (active) setProblem(sceneError(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [restore]);
  const clear = () => {
    setProblem("");
    setMessage("");
  };
  function changeStep(next: SceneStep) {
    clear();
    setPending(undefined);
    setHistory((h) => ({
      past: [...h.past.slice(-39), h.current],
      current: next,
      future: [],
    }));
  }
  function undo(redo = false) {
    clear();
    setPending(undefined);
    setHistory((h) => {
      const { past, current, future } = h;
      if (redo)
        return future.length
          ? {
              past: [...past, current],
              current: future[0],
              future: future.slice(1),
            }
          : h;
      const prior = past.at(-1);
      return prior
        ? {
            past: past.slice(0, -1),
            current: prior,
            future: [current, ...future],
          }
        : h;
    });
  }
  async function run(job: () => Promise<void>) {
    if (busy) return;
    clear();
    setBusy(true);
    try {
      await job();
    } catch (e) {
      setProblem(sceneError(e));
    } finally {
      setBusy(false);
    }
  }
  function openPair(next: SceneStep) {
    changeStep(next);
    setCompare(undefined);
    setLibrary(false);
    setKeep(true);
    setMessage(tr("已载入双方，可撤销。", "Pair loaded. Undo is available."));
  }
  const submit = (includeAmounts: boolean) =>
    void run(async () => {
      if (!canUse) return;
      effectiveSnapshotRanges(s, board.cards);
      const next = includeAmounts
        ? await favoriteDraft(
            s,
            current.form.line === "custom" ? undefined : current.form,
          )
        : snapshotDraft(s);
      if (!modal.current?.open) return;
      if (onApply) {
        onApply(next, includeAmounts);
      } else {
        onLeave?.();
        navigate("/solver/real?new=1", {
          state: { studioDraft: { ...next, board: boardText } },
        });
      }
      close();
    });
  const source =
    s.source.kind === "heuristic"
      ? s.source.label.includes("six-max-joint/1")
        ? tr("六人桌弱参考校准", "6-max calibrated prior")
        : tr("启发式建议", "Heuristic")
      : s.source.kind === "manual"
        ? tr("手工设定", "Manual")
        : tr("导入范围", "Imported");
  const status =
    message ||
    (!pending
      ? tr("仅供研究 · 非 GTO", "Research only · Not GTO")
      : tr(
          "输入已修改，更新后再应用。",
          "Pending inputs. Rebuild before applying.",
        ));
  const error = problem || (!pending ? validation.error : "");
  return (
    <dialog
      ref={modal}
      className={shell.root + " " + styles.dialog}
      data-hu-visual={coral && !night ? "day" : "matte"}
      aria-label={tr("双方范围场景", "Range scenes")}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          (e.ctrlKey || e.metaKey) &&
          !busy &&
          !pending &&
          !(
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement
          )
        ) {
          if (e.key.toLowerCase() === "z") {
            e.preventDefault();
            undo(e.shiftKey);
          } else if (e.key.toLowerCase() === "y") {
            e.preventDefault();
            undo(true);
          }
        }
      }}
    >
      <fieldset disabled={busy}>
        <header className={styles.top}>
          <h2>{tr("双方范围场景", "Range scenes")}</h2>
          <span title={s.source.label}>
            {source} {manual > 0 && tr("· 已覆写 ", "· Overrides ") + manual}
          </span>
          <div className={styles.row}>
            <button
              type="button"
              disabled={!history.past.length || !!pending}
              onClick={() => undo()}
            >
              {tr("撤销", "Undo")}
            </button>
            <button
              type="button"
              disabled={!history.future.length || !!pending}
              onClick={() => undo(true)}
            >
              {tr("重做", "Redo")}
            </button>
            <button
              type="button"
              disabled={!canSave}
              title={tr(
                "供练习和研究使用，不含公牌。",
                "For practice or study. Board excluded.",
              )}
              onClick={() =>
                void run(async () => {
                  download(s);
                  setMessage(
                    tr(
                      "快照保留原始权重。练习中打开 JSON 后另选公牌。",
                      "Raw weights retained. Open JSON in Practice and set a board.",
                    ),
                  );
                })
              }
            >
              {tr("导出快照", "Export JSON")}
            </button>
            <button type="button" onClick={close}>
              {tr("关闭", "Close")}
            </button>
          </div>
        </header>
        <div className={styles.layout}>
          <aside className={styles.left}>
            <div className={styles.switcher}>
              <button
                type="button"
                aria-pressed={!library}
                onClick={() => {
                  setLibrary(false);
                  clear();
                }}
              >
                {tr("场景设置", "Scene")}
              </button>
              <button
                type="button"
                aria-pressed={library}
                disabled={!!pending}
                onClick={() => {
                  setLibrary(true);
                  clear();
                }}
              >
                {tr("收藏与导入", "Library")}
              </button>
            </div>
            {library ? (
              <RangeScenarioLibrary
                step={current}
                side={side}
                canSave={canSave}
                load={openPair}
                run={(job) => void run(job)}
                notify={setMessage}
                compare={(snapshot, name) => {
                  setCompare({ snapshot, name });
                  setMessage(
                    tr(
                      "按相同翻后席位对比。",
                      "Comparing the same postflop seat.",
                    ),
                  );
                }}
              />
            ) : (
              <>
                {currentLine && (
                  <button
                    type="button"
                    disabled={!!pending}
                    onClick={() =>
                      void run(async () => openPair(loadedStep(currentLine())))
                    }
                  >
                    {tr("载入当前行动线", "Load current line")}
                  </button>
                )}
                {draft && (draft.oop || draft.ip) && (
                  <button
                    type="button"
                    disabled={!!pending}
                    onClick={() =>
                      void run(async () => openPair(fromDraft(draft)))
                    }
                  >
                    {tr("载入当前研究两席", "Load current study")}
                  </button>
                )}
                {draft && hasSnapshot(draft.preflopSource) && (
                  <button
                    type="button"
                    disabled={!!pending}
                    onClick={() =>
                      void run(async () => {
                        const { snapshot, recipe } = await readFavorite(draft);
                        openPair(loadedStep(snapshot, recipe));
                      })
                    }
                  >
                    {tr("恢复研究中的场景", "Restore saved scene")}
                  </button>
                )}
                <RangeScenarioSettings
                  step={current}
                  form={form}
                  keep={keep}
                  onKeep={(b) => {
                    setKeep(b);
                    clear();
                  }}
                  dirty={!!pending}
                  change={(next) => {
                    setPending(next);
                    clear();
                  }}
                  reset={() => {
                    setPending(undefined);
                    clear();
                  }}
                  apply={() =>
                    void run(async () => {
                      openPair(buildStep(form, current, keep));
                    })
                  }
                />
              </>
            )}
          </aside>
          <RangeScenarioHands
            step={current}
            side={side}
            choose={setSide}
            board={board.cards}
            locked={!!pending || busy}
            onChange={changeStep}
            compare={compare}
            clearCompare={() => setCompare(undefined)}
          />
        </div>
        <footer className={styles.bottom}>
          <div>
            <strong>
              {tr("底池", "Pot")} {s.potCbb / 100} bb · {tr("后手", "Behind")}{" "}
              {s.stackCbb / 100} bb
            </strong>
            {dead > 0 && (
              <small>
                {" "}
                · {tr("含弃牌投入", "Incl. dead")} {dead / 100} bb
              </small>
            )}
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : (
              <p role="status">{busy ? tr("正在处理…", "Working…") : status}</p>
            )}
          </div>
          {draft ? (
            <small>
              {tr("保留公牌与行动树", "Keep board and tree")}
              <br />
              {boardText || tr("尚无公牌", "No board")}
            </small>
          ) : (
            <label>
              {tr("公牌（可选）", "Board (optional)")}
              <input
                aria-label={tr("场景公牌", "Scene board")}
                value={boardText}
                onChange={(e) => {
                  setBoard(e.target.value);
                  clear();
                }}
                placeholder="Ac 9h 7d"
                maxLength={32}
              />
            </label>
          )}
          {onApply && (
            <button
              type="button"
              disabled={!canUse}
              onClick={() => submit(false)}
            >
              {tr("仅应用双方范围", "Apply ranges only")}
            </button>
          )}
          <button
            type="button"
            className={styles.primary}
            disabled={!canUse}
            onClick={() => submit(true)}
          >
            {onApply
              ? tr("应用场景与范围", "Apply scene & ranges")
              : tr("带入新研究", "Start a study")}
          </button>
        </footer>
      </fieldset>
    </dialog>
  );
}
