import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useProductAppearance } from "../../app/product-appearance";
import shell from "./RangeStudio.module.css";
import { useProductLocale } from "../../i18n/product-locale";
import type { StudyDraft } from "./study-templates";
import { studyBoard } from "./range-text";
import {
  hasSnapshot,
  snapshotFilename,
} from "./studio-favorites";
import type { Side } from "./studio-pair";
import { defaultPreset } from "./studio-presets";
import {
  buildStep,
  hasOverrides,
  sceneError,
  tr,
  type SceneForm,
  type SceneStep,
} from "./studio-scene";
import {
  effectiveSnapshotRanges,
  parseRangeSnapshot,
  type RangeSnapshot,
} from "./studio-snapshot";
import { saveWorkspace } from "./studio-workspace";
import { currentStudyPair, draftFromScene, sceneFromDraft } from "./studio-handoff";
import { offerPractice } from "./studio-practice-transfer";
import { RangeAnalysis } from "./RangeAnalysis";
import { RangeVersions } from "./RangeVersions";
import type { Version } from "./studio-versions";
import { RangeDecisionEditor } from "./RangeDecisionEditor";
import { revisePreset, sceneDecision, type NodeKey } from "./studio-decision-plan";
import { RangeScenarioHands } from "./RangeScenarioHands";
import { RangeScenarioSettings } from "./RangeScenarioSettings";
import { RangeScenarioLibrary } from "./RangeScenarioLibrary";
import styles from "./RangeScenarios.module.css";

type Props = {
  draft?: StudyDraft;
  currentLine?: () => SceneStep;
  preferLine?: boolean;
  onLine?: (step: SceneStep) => boolean;
  startOpen?: boolean;
  disabled?: boolean;
  onApply?: (draft: StudyDraft, amounts: boolean) => void;
  onLeave?: () => void;
};

export function RangeScenarios(props: Props) {
  useProductLocale();
  const [open, setOpen] = useState(!!props.startOpen);
  const [versions,remember] = useState<Version[]>([]);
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
          <SceneDialog {...props} versions={versions} remember={remember} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}


function initialStep({ draft, currentLine, preferLine }: Props) {
  if (currentLine && (draft || preferLine)) {
    try {
      return { step: currentLine(), note: "" };
    } catch (e) {
      return { step: buildStep(defaultPreset()), note: sceneError(e) };
    }
  }
  if (draft && (draft.oop || draft.ip)) {
    try {
      return { step: currentStudyPair(draft), note: "" };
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
function download(data: unknown,filename:string,limit=512*1024) {
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  if (blob.size > limit) throw Error("range-snapshot-size");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
type History = { past: SceneStep[]; current: SceneStep; future: SceneStep[] };

function SceneDialog(props: Props & { close: () => void; versions:Version[]; remember:(items:Version[])=>void }) {
  const [comparing,showVersions]=useState(false);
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
  const [analysis, inspect] = useState(false);
  const [joint, setJoint] = useState<NodeKey>();
  const [pending, setPending] = useState<SceneForm>();
  const [restore] = useState(() =>
    !currentLine && draft && hasSnapshot(draft.preflopSource)
      ? draft
      : undefined,
  );
  const [rangesOnly, setRangesOnly] = useState(false);
  const [busy, setBusy] = useState(!!restore);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState(start.note);
  const [library, setLibrary] = useState(false);
  const [side, setSide] = useState<Side>("oop");
  const [keep, setKeep] = useState(true);
  const [unrakedCopy,acceptCopy] = useState(false);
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
    if (!s.potCbb || !s.stackCbb) return { usable: false, error: tr(
      "已保留当前范围。请填写底池和有效后手，再更新双方范围。",
      "Ranges retained. Fill pot and effective stack, then update the pair.",
    ) };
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
  const costs=current.plan?.costs;
  const editable=validation.usable && !pending;
  const canSave = editable && (!costs || unrakedCopy);
  const canUse = canSave && !validation.error;
  const dead = (current.plan?.spot ?? s).history.reduce(
    (n, a) => n + (a.action === "fold" ? a.toCbb : 0),
    0,
  );
  const manual = hasOverrides(s);
  const actor = (node: NodeKey) => node === "call"
    ? current.form.second + tr(" 面对开池", " vs open")
    : node === "last" ? current.form.second + tr(" 面对 4-bet", " vs 4-bet")
    : current.form.first + (current.form.line === "limp-reraise" ? tr(" 面对隔离", " vs isolation") : tr(" 面对 3-bet", " vs 3-bet"));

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
    void sceneFromDraft(restore)
      .then(({ step, rangesOnly }) => {
        if (!active) return;
        setHistory({
          past: [],
          current: step,
          future: [],
        });
        setRangesOnly(rangesOnly);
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
    if (next.plan!==current.plan) acceptCopy(false);
    clear();
    setPending(undefined);
    setHistory((h) => ({
      past: [...h.past.slice(-39), h.current],
      current: next,
      future: [],
    }));
  }
  function undo(redo = false) {
    acceptCopy(false);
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
      const next = await draftFromScene(current, !includeAmounts,unrakedCopy);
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
            <button type="button" disabled={!!pending} aria-label={tr("版本对比","Versions")} onClick={()=>showVersions(true)}>
              {tr("版本对比","Versions")}{props.versions.length>0?" "+props.versions.length:""}
            </button>
            <button type="button" disabled={!editable} onClick={()=>inspect(true)}>
              {tr("范围分析","Range analysis")}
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
                  download(parseRangeSnapshot(s),snapshotFilename(s));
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
            {costs && !pending && (
              <section className={styles.callout}>
                <strong>{tr("翻前建模","Preflop model")} · {tr("前注合计","Total ante")} {costs.totalAnteCbb/100} bb</strong>
                <p>{tr("无人再下注时抽水 ","Check-down rake ")}{costs.checkdownFeeCbb/100} bb · {tr("净底池 ","Net pot ")}{costs.netCbb/100} bb</p>
                <label className={styles.check}>
                  <input type="checkbox" checked={unrakedCopy} onChange={e=>acceptCopy(e.target.checked)}/>
                  {tr("允许使用无抽水副本","Use an unraked copy")}
                </label>
                <p>{tr("新研究、收藏或快照使用毛底池和实际后手，不模拟后续抽水。原条件可在收藏页导出编辑文件。","Study, favorites and snapshots use the gross pot and chips behind, with no future rake. Export the original terms in Library.")}</p>
              </section>
            )}
            {library ? (
              <RangeScenarioLibrary
                board={board.cards}
                step={current}
                side={side}
                canSave={canSave}
                unrakedCopy={unrakedCopy}
                exportFile={editable?async name=>{
                  const file=await saveWorkspace(current,name);
                  download(file,"AskSolver-HU-workspace-"+s.table+"-"+file.identity.slice(0,8)+"-"+(s.startStackCbb??s.stackCbb)/100+"bb.json");
                  setMessage(tr("已导出可编辑范围。","Editable range exported."));
                }:undefined}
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
                      void run(async () => openPair(currentLine()))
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
                      void run(async () => openPair(currentStudyPair(draft)))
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
                        const { step, rangesOnly } = await sceneFromDraft(draft, "source-line");
                        setRangesOnly(rangesOnly);
                        openPair(step);
                      })
                    }
                  >
                    {tr("恢复研究中的场景", "Restore saved scene")}
                  </button>
                )}
                {(["call", "defend","last"] as const).map(node => {
                  if (current.form.line === "custom" || !current.plan?.decisions[node]) return null;
                  const count = Object.keys(current.form.locks?.[node] ?? {}).length;
                  return <button key={node} disabled={!!pending} type="button" onClick={() => setJoint(node)}>
                    {tr("联合编辑 · ", "Joint edit · ") + actor(node)}
                    {current.form.styles?.[node] && tr(" · 已精调"," · Tuned")}
                    {count > 0 && tr(" · 已锁 ", " · Locked ") + count}
                  </button>
                })}
                <RangeScenarioSettings
                  step={current}
                  form={form}
                  keep={keep}
                  acceptProjection={unrakedCopy}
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
              {tr("底池", "Pot")} {s.potCbb ? s.potCbb / 100 : "—"} bb · {tr("后手", "Behind")}{" "}
              {s.stackCbb ? s.stackCbb / 100 : "—"} bb
            </strong>
            {rangesOnly && draft && (
              <small>{tr(" · 仅范围 · 研究底池 ", " · Ranges only · Study pot ") + (draft.pot || "—") + " bb / " + (draft.stack || "—") + " bb"}</small>
            )}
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
          {props.onLine && s.table !== "9max" && ["srp","3bp","4bp"].includes(s.line) && (current.editingLine || current.plan) && (
            <button type="button" disabled={!canSave} onClick={() => void run(async () => {
              if (props.onLine?.(current)) close();
            })}>{tr("写入行动线", "Edit as line")}</button>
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
      {comparing && <RangeVersions versions={props.versions} remember={props.remember} step={current}
        side={side} board={board.cards} boardIssue={board.error} canSave={editable}
        load={openPair} compare={({name,snapshot})=>{
          setCompare({name,snapshot});
          clear();
          setMessage(tr("已设为对照，可在范围分析比较牌面。","Reference set. Compare boards in Range analysis."));
        }}
        close={()=>showVersions(false)} download={download}/>}
      {analysis && <RangeAnalysis step={current} last={history.past.at(-1)?.snapshot}
        compare={compare} initial={boardText} download={download}
        close={()=>inspect(false)} transfer={canSave}
        practice={draft||onApply?undefined:value=>{
          const rangePractice=offerPractice(value);
          onLeave?.();
          close();
          navigate("/play",{state:{rangePractice}});
        }}
        useBoard={draft ? undefined : text=>{setBoard(text);clear();inspect(false);}} />}
      {joint && current.plan && current.form.line !== "custom" && (
        <RangeDecisionEditor actor={actor(joint)}
          plan={sceneDecision(current.form, current.plan, joint, manual)}
          close={() => setJoint(undefined)}
          apply={(request) => {
            if (current.form.line === "custom") throw Error("range-lock-node");
            changeStep(buildStep(revisePreset(current.form, joint, request), current, true));
            setMessage(tr("联合目标与行动比例已更新，可撤销。", "Joint targets and locks updated. Undo is available."));
          }} />
      )}
    </dialog>
  );
}
