import { useProductLocale } from "../../i18n/product-locale";
import { studySpotIssues } from "./study-input-validation";
import { handClasses } from "../study/domain";
import { supportsGpu } from "./gpu-adapter";
import { Board } from "../../shared/ui";
import { trial } from "./compact-api";
import { cpuRoundLimit, supportsCpu } from "./cpu-adapter";
import type { ResidentKey } from "./gpu-adapter";

import { CompactControls } from "./CompactTrial";
import { useState, useEffect, useMemo, useRef, useId, type ReactNode } from "react";
import type { StudyDraft, StudyTemplate } from "./study-templates";
import { studyTemplates } from "./study-templates";
import { ResidentFlopPanel } from "./ResidentFlopPanel";
import {
  StudyTreeEditor,
  StudyBudget,
  type DraftUpdate,
} from "./StudyTreeEditor";
import { CardSlots } from "../../shared/CardSlots";
import { PreflopTableSetup } from "./PreflopTableSetup";
import {
  preflopSeatRoles,
  readPreflopTableContext,
} from "./preflop-table-context";
import { RangeInput } from "./RangeInput";
import { RangeStudio, type StudioRangeSetup } from "./RangeStudio";
import {
  parseRange,
  rangeText,
  studyBoard,
  effectiveRange,
} from "./range-text";
const editorTabs = [
  ["situation", "局面与双方范围"],
  ["tree", "行动树"],
  ["compute", "计算"],
] as const;
type EditorTab = (typeof editorTabs)[number][0];

export function StudyEditor({
  draft,
  update,
  open,
  busy,
  rangeContext,
  onClose,
  studio,
  onTemplate,
  onSave,
  onPreflight,
  onAnalyze,
  treeCheck,
  independentFlopRoundLimit,
  preferCuda,
  setPreferCuda,
  residentFlop,
  onOpenResident,
  message,
  recent,
}: {
  draft: StudyDraft;
  update: DraftUpdate;
  open: boolean;
  busy: boolean;
  rangeContext: string;
  onClose: () => void;
  studio?: {
    onApply: (ranges: StudioRangeSetup) => void;
    onLeave: () => void;
  };
  onTemplate: (t: StudyTemplate) => void;
  onSave: () => void;
  onPreflight: () => void;
  onAnalyze: () => void;
  residentFlop?: boolean | "driver" | "python";
  onOpenResident: (key: ResidentKey) => void;
  preferCuda?: boolean;
  setPreferCuda?: (value: boolean) => void;
  independentFlopRoundLimit?: number;
  treeCheck?: {
    estimatedBytes?: number;
    engineAdmission?: "not-checked";
    memoryLimitBytes: number;
    cpuMemory?: { hostWorkingBudgetBytes: number; engineOverheadBytes: number };
    cudaConfigured?: boolean;
  };
  message: string;
  recent?: ReactNode;
}) {
  const { t, locale } = useProductLocale();
  const issues = useMemo(() => studySpotIssues(draft), [draft.board, draft.pot, draft.stack, draft.model, draft.oop, draft.ip]);
  const invalidSpot = issues.length > 0;
  const issueNames = { pot: t("spotPot"), stack: t("spotStack"), board: t("spotBoard"), ranges: t("spotRanges") };
  const [pickerOpen, setPickerOpen] = useState(false),
    [rangeFocus, setRangeFocus] = useState(false);
  const [rangeView, setRangeView] = useState<"initial" | "ranges" | "line">(
    "initial",
  );
  const editRangesButton = useRef<HTMLButtonElement>(null);
  const editingLine = Boolean(studio && rangeView === "line");
  const [reuse] = useState(
    () => new URLSearchParams(location.search).get("reuseGpu") ?? undefined,
  );
  const [cpuBusy, setCpuBusy] = useState(false),
    [gpuBusy, setGpuBusy] = useState(false);
  const locked = cpuBusy || gpuBusy;
  const [device, setDevice] = useState(reuse ? "gpu" : "cpu");
  const [tab, setTab] = useState<EditorTab>(reuse ? "compute" : "situation"),
    [player, setPlayer] = useState<"oop" | "ip">("oop");
  const body = useRef<HTMLFieldSetElement>(null);
  const firstBudget = useRef<HTMLInputElement>(null);
  const [budgetJump, requestBudgetJump] = useState(0);
  const fulfilledBudgetJump = useRef(0);
  const editorId = useId();
  const tabButtons = useRef<Partial<Record<EditorTab, HTMLButtonElement>>>({});
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [tab, player, rangeFocus, rangeView, open]);
  useEffect(() => {
    setRangeFocus(false);
    setRangeView("initial");
  }, [rangeContext]);
  useEffect(() => {
    const target = firstBudget.current;
    const scroller = body.current;
    if (
      !target ||
      !scroller ||
      !open ||
      busy ||
      tab !== "compute" ||
      fulfilledBudgetJump.current === budgetJump
    )
      return;
    fulfilledBudgetJump.current = budgetJump;
    target.focus({ preventScroll: true });
    const box =
      target.closest("fieldset")?.getBoundingClientRect() ??
      target.getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    if (box.top < viewport.top || box.bottom > viewport.bottom)
      scroller.scrollTop += box.top - viewport.top - 8;
  }, [budgetJump, open, busy, tab]);
  let board: string[] = [],
    boardError = "";
  try {
    board = studyBoard(draft.board);
  } catch (e) {
    boardError = e instanceof Error ? e.message : String(e);
  }
  const preflopContext = readPreflopTableContext(draft.preflopTableContext);
  const compactStart = trial && supportsCpu(draft, board.length);
  const gpuSupported =
    residentFlop === true &&
    (Boolean(reuse) || supportsGpu(draft, board.length));
  const gpuSelected = device === "gpu" && gpuSupported && !cpuBusy;
  useEffect(() => {
    if (!gpuSupported && !reuse) setDevice("cpu");
  }, [gpuSupported, reuse]);
  const street =
    board.length === 5
      ? "河牌"
      : board.length === 4
        ? "转牌"
        : board.length === 3
          ? "翻牌"
          : "待选牌";
  const runBusy = busy || locked;
  const inlineAnalysis = tab === "compute" && !gpuSelected && !compactStart;
  useEffect(() => {
    if (locked) setTab("compute");
  }, [locked]);
  const roles = preflopContext && preflopSeatRoles(preflopContext);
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
      data-stage={tab}
      className={`study-editor input-design${rangeFocus ? " study-editor-focus" : ""}`}
      aria-label="研究配置面板"
    >
      <header>
        <div>
          <h1>
            {rangeFocus
              ? `${player.toUpperCase()}范围 · ${draft.board} · 底池${draft.pot}bb / 后手${draft.stack}bb`
              : "研究配置"}
          </h1>
        </div>
        <nav role="tablist" aria-label="研究编辑步骤">
          {editorTabs.map(([v, label], index) => (
            <button
              key={v}
              ref={(node) => {
                if (node) tabButtons.current[v] = node;
              }}
              type="button"
              role="tab"
              disabled={runBusy}
              id={editorId + "-tab-" + v}
              aria-controls={editorId + "-panel-" + v}
              aria-selected={tab === v}
              tabIndex={tab === v ? 0 : -1}
              onClick={() => setTab(v)}
              onKeyDown={(event) => {
                const last = editorTabs.length - 1;
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? last
                      : event.key === "ArrowRight"
                        ? (index + 1) % editorTabs.length
                        : event.key === "ArrowLeft"
                          ? (index + last) % editorTabs.length
                          : -1;
                if (next < 0) return;
                event.preventDefault();
                const selected = editorTabs[next][0];
                setTab(selected);
                tabButtons.current[selected]?.focus();
              }}
            >
              <span aria-hidden="true" className="step-id">
                {index + 1}
              </span>
              {label}
            </button>
          ))}
        </nav>
        <div className="study-editor-header-actions">
          <details
            className="study-template-picker"
            open={pickerOpen}
            onToggle={(e) => setPickerOpen(e.currentTarget.open)}
          >
            <summary>研究模板</summary>
            <div className="study-template-cards">
              {studyTemplates.map((t) => (
                <button
                  disabled={runBusy}
                  key={t.id}
                  onClick={() => {
                    setPickerOpen(false);
                    setRangeFocus(false);
                    setRangeView("initial");
                    onTemplate(t);
                  }}
                >
                  <strong>{t.name}</strong>
                  <span>{t.description}</span>
                </button>
              ))}
            </div>
          </details>
          <button disabled={runBusy} onClick={onClose}>
            返回工作台
          </button>
        </div>
      </header>
      <fieldset
        ref={body}
        disabled={busy}
        className="study-editor-body"
        aria-label="研究配置内容"
      >
        <div
          role="tabpanel"
          id={editorId + "-panel-situation"}
          aria-labelledby={editorId + "-tab-situation"}
          className="study-situation-panel"
          hidden={tab !== "situation"}
        >
          {studio && !rangeFocus && (
            <div className="study-range-workspace-tools">
              <h2>Range Studio</h2>
              <div role="group" aria-label="范围设置方式">
                <button
                  type="button"
                  ref={editRangesButton}
                  aria-pressed={!editingLine}
                  onClick={() => {
                    if (editingLine) setRangeView("ranges");
                  }}
                >
                  编辑双方范围
                </button>
                <button
                  type="button"
                  className="study-range-line-mode"
                  aria-pressed={editingLine}
                  onClick={() => setRangeView("line")}
                >
                  从翻前行动线设置
                </button>
              </div>
            </div>
          )}
          <div className="study-situation-about" hidden={editingLine}>
            <h2>
              研究局面 <span>{street}</span>
            </h2>
            <div className="study-situation-strip">
              <label>
                研究名称
                <input
                  aria-label="作品名称"
                  value={draft.name}
                  onChange={(e) => update("name", e.target.value)}
                />
              </label>
              <label>
                {t("spotPot")} · bb
                <input
                  aria-label={locale === "en" ? "Pot bb" : "根底池 bb"}
                  required aria-invalid={issues.includes("pot")}
                  inputMode="decimal" placeholder="10"
                  value={draft.pot}
                  onChange={(e) => update("pot", e.target.value)}
                />
              </label>
              <label>
                {t("spotStack")} · bb
                <input
                  aria-label={locale === "en" ? "Effective stack bb" : "有效后手 bb"}
                  required aria-invalid={issues.includes("stack")}
                  inputMode="decimal" placeholder="90"
                  value={draft.stack}
                  onChange={(e) => update("stack", e.target.value)}
                />
              </label>
              <label>
                {t("spotBoard")}
                <input
                  aria-label={t("spotBoard")}
                  required aria-invalid={issues.includes("board")}
                  aria-describedby={editorId + "-board-help"}
                  value={draft.board}
                  placeholder={t("spotBoardPlaceholder")}
                  onBlur={() => {
                    if (!boardError && draft.board !== board.join(" "))
                      update("board", board.join(" "));
                  }}
                  onChange={(e) => update("board", e.target.value)}
                />
              </label>
            </div>
            <CardSlots
              label={t("spotBoard")}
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
            <small id={editorId + "-board-help"}>{t("spotBoardHelp")}</small>
            {boardError && <p role="alert">{boardError}</p>}
            {!draft.preflopSource && (
              <PreflopTableSetup
                context={preflopContext}
                onChange={(context) =>
                  update("preflopTableContext", JSON.stringify(context))
                }
              />
            )}
            {draft.preflopSource ? (
              <details>
                <summary>
                  {draft.preflopSource.startsWith("Range Studio")
                    ? "Range Studio · 翻前来源"
                    : "公开来源与范围交接"}
                </summary>
                <p>{draft.preflopSource}</p>
              </details>
            ) : null}
            {!boardError && !rangeFocus && (
              <RangePair
                draft={draft}
                board={board}
                player={player}
                choose={setPlayer}
              />
            )}
          </div>
          <div className="study-situation-ranges" hidden={editingLine}>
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
                    {key.toUpperCase()}{" "}
                    {roles
                      ? roles[key] + " 范围"
                      : key === "oop"
                        ? "先行动范围"
                        : "后行动范围"}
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
                    advanced={
                      <details className="study-range-raw">
                        <summary>原始范围文本</summary>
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
                    }
                    error={error}
                    maxCombos={max}
                    onChange={(next) => update(key, rangeText(next))}
                  />
                </div>
              );
            })}
          </div>
          {studio && rangeView !== "initial" && (
            <div className="study-range-line-panel" hidden={!editingLine}>
              <RangeStudio
                key={draft.preflopTableContext}
                configuration={{
                  tableContext: draft.preflopTableContext,
                  onLeave: studio.onLeave,
                  onApply: (ranges) => {
                    studio.onApply(ranges);
                    setRangeView("initial");
                    editRangesButton.current?.focus({ preventScroll: true });
                  },
                }}
              />
            </div>
          )}
        </div>
        <div
          role="tabpanel"
          id={editorId + "-panel-tree"}
          aria-labelledby={editorId + "-tab-tree"}
          hidden={tab !== "tree"}
          className="study-tree-panel"
        >
          <div className="tree-summary">
            <Board cards={board} small />
            <span>
              底池 <b>{draft.pot} bb</b>
            </span>
            <span>
              有效后手 <b>{draft.stack} bb</b>
            </span>
            {(["oop", "ip"] as const).map((k) => (
              <span key={k}>
                {k.toUpperCase()}{" "}
                <b>{rangeStatus(draft[k], board).split(" · ").at(-1)}</b>
              </span>
            ))}
          </div>
          <StudyTreeEditor
            separateBudget
            residentMenu={gpuSelected}
            draft={draft}
            update={update}
            firstBudget={firstBudget}
            allowFourRaises={compactStart || gpuSupported ||
              (independentFlopRoundLimit === 1000 && board.length === 3)}
            independentFlopRoundLimit={
              compactStart ? cpuRoundLimit : independentFlopRoundLimit
            }
          />
        </div>
        <div
          role="tabpanel"
          id={editorId + "-panel-compute"}
          aria-labelledby={editorId + "-tab-compute"}
          hidden={tab !== "compute"}
          className="run-layout"
        >
          <aside className="run-context">
            <div>
              <span className="start-chip">{street}起算</span>
              <h2>{draft.name || "未命名研究"}</h2>
              {board.length >= 3 ? (
                <Board cards={board} />
              ) : (
                <p role="alert">{boardError || "请先选择公共牌"}</p>
              )}
            </div>
            <dl>
              <div>
                <dt>底池</dt>
                <dd>{draft.pot} bb</dd>
              </div>
              <div>
                <dt>有效后手</dt>
                <dd>{draft.stack} bb</dd>
              </div>
            </dl>
            {(["oop", "ip"] as const).map((key) => (
              <div key={key} className="run-range">
                <b>{key.toUpperCase()}</b> {rangeStatus(draft[key], board)}
              </div>
            ))}
            {supportsCpu(draft, board.length) && (
              <div className="run-streets">
                <div>
                  <b>行动树</b>
                  <small>OOP / IP 下注</small>
                </div>
                {(["flop", "turn", "river"] as const)
                  .slice(board.length - 3)
                  .map((k, i) => (
                    <div key={k}>
                      <span>
                        {["翻牌", "转牌", "河牌"][board.length - 3 + i]}
                      </span>
                      <strong>
                        {draft.streetMenus[k]
                          .map((a) => a.bet || "—")
                          .join(" / ")}
                      </strong>
                    </div>
                  ))}
              </div>
            )}
          </aside>
          <section className="run-form">
            <div className="device-row">
              <h2>计算设置</h2>
              <div role="group" aria-label="计算设备">
                <button
                  aria-pressed={!gpuSelected}
                  disabled={runBusy}
                  onClick={() => setDevice("cpu")}
                >
                  CPU
                </button>
                {residentFlop && (
                  <button
                    aria-pressed={gpuSelected}
                    disabled={!gpuSupported || runBusy}
                    title={
                      gpuSupported
                        ? "GPU"
                        : "支持多尺度翻牌起算，需可用 GPU 组件"
                    }
                    onClick={() => setDevice("gpu")}
                  >
                    GPU
                  </button>
                )}
              </div>
              {residentFlop && !gpuSupported && (
                <small>
                  {residentFlop === "driver"
                    ? "GPU 需要 NVIDIA 驱动与 NVML"
                    : residentFlop === "python"
                      ? "GPU 需要已注册的 Python 3.11–3.14 x64"
                      : "GPU 支持多尺度翻牌起算"}
                </small>
              )}
            </div>
            <div hidden={gpuSelected}>
              <fieldset disabled={runBusy} className="run-budget">
                <StudyBudget
                  draft={draft}
                  update={update}
                  firstBudget={firstBudget}
                  limit={
                    compactStart
                      ? cpuRoundLimit
                      : board.length === 3
                        ? independentFlopRoundLimit
                        : undefined
                  }
                />
              </fieldset>
              {compactStart && open && (
                <CompactControls
                  draft={draft}
                  boardSize={board.length}
                  busy={busy || invalidSpot}
                  onBusy={setCpuBusy}
                />
              )}
            </div>
            {gpuSupported && open && (
              <div hidden={!gpuSelected}>
                <ResidentFlopPanel
                  draft={draft}
                  disabled={busy || (invalidSpot && !reuse)}
                  update={update}
                  onOpen={onOpenResident}
                  onBusy={setGpuBusy}
                  reuse={reuse}
                />
              </div>
            )}
          </section>
        </div>
      </fieldset>
      {tab === "compute" && !gpuSelected && !compactStart && !invalidSpot && treeCheck && (
        <section aria-label="建树与内存预检" className="study-preflight-result">
          <b>
            {treeCheck.engineAdmission === "not-checked"
              ? "输入检查通过"
              : "建树预检通过"}
          </b>
          {treeCheck.estimatedBytes === undefined ? (
            <span>
              启动时由 CPU 内核检查树的实际资源需求。请求预算{" "}
              {(treeCheck.memoryLimitBytes / 1048576).toFixed(0)} MiB。
            </span>
          ) : (
            <span title="仅估算引擎存储，不代表进程峰值；预检不会启动迭代。">
              {" "}
              引擎存储估算 {(treeCheck.estimatedBytes / 1048576).toFixed(1)} MiB
              ／ 模型内存上限{" "}
              {(treeCheck.memoryLimitBytes / 1048576).toFixed(0)} MiB。
            </span>
          )}
          {treeCheck.cpuMemory && treeCheck.estimatedBytes !== undefined && (
            <span title="启动前会重新读取可用内存，不会自动删减树。">
              CPU 含余量约{" "}
              {(
                (treeCheck.estimatedBytes +
                  treeCheck.cpuMemory.engineOverheadBytes) /
                1048576
              ).toFixed(0)}{" "}
              MiB ／ 预检时可用预算{" "}
              {(treeCheck.cpuMemory.hostWorkingBudgetBytes / 1048576).toFixed(
                0,
              )}{" "}
              MiB。
            </span>
          )}
          {treeCheck.cudaConfigured && (
            <label className="study-device-select">
              计算设备{" "}
              <select
                disabled={busy}
                aria-label="计算设备"
                value={preferCuda ? "cuda" : "cpu"}
                onChange={(event) =>
                  setPreferCuda?.(event.target.value === "cuda")
                }
                title="CUDA 仅限已支持的原树；不可用时会显示实际使用的 CPU。"
              >
                <option value="cpu">CPU</option>
                <option value="cuda">优先 CUDA（实验）</option>
              </select>
            </label>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setTab("compute");
              requestBudgetJump((current) => current + 1);
            }}
          >
            调整计算预算
          </button>
        </section>
      )}
      <footer className="study-editor-footer">
        {recent && (
          <details className="version-picker">
            <summary>已有输入版本</summary>
            <div>{recent}</div>
          </details>
        )}
        <button disabled={runBusy} onClick={onSave}>
          保存研究草稿
        </button>
        {tab !== "situation" && (
          <button
            disabled={runBusy}
            className="back-step"
            onClick={() => setTab(tab === "tree" ? "situation" : "tree")}
          >
            上一步
          </button>
        )}
        {invalidSpot && !(reuse && gpuSelected) ? (
          <span role="status" className="input-message">
            {t("spotMissing")}{issues.map(issue => issueNames[issue]).join(locale === "en" ? ", " : "、")}
          </span>
        ) : inlineAnalysis ? (
          <div role="status" className="input-message">
            {/failed to fetch|networkerror/i.test(message)
              ? "本地计算服务连接中断。确认服务已启动后，重新预检；无需重填当前输入。"
              : /invalid bet size:\s*@[1-4]:/i.test(message)
                ? residentFlop === true && board.length === 3
                  ? "当前引擎不支持指定加注次数。已保留设置。可选择「计算」中的 GPU 单独预检，每街最多 4 次普通加注。"
                  : "当前引擎不支持指定加注次数。已保留原设置。可在「行动树」选择「33% / 75%，不加注」后重新预检。"
                : /action-depth bound|reachable action depth/i.test(message)
                  ? "行动树太深。请减少加注尺度或将加注上限设为 0 次，再重新预检。"
                  : /bounded (public|action) skeleton|conservative (public|action) skeleton/i.test(
                        message,
                      )
                    ? "行动分支太多。先减少加注轮数或加注尺度，再重新预检。"
                    : message}
          </div>
        ) : (
          message && (
            <span role="status" className="input-message">
              {message}
            </span>
          )
        )}
        <span className="step-space" />
        {tab !== "compute" && (
          <button
            className="input-next"
            data-secondary={editingLine && tab === "situation" ? "" : undefined}
            disabled={runBusy}
            onClick={() => setTab(tab === "tree" ? "compute" : "tree")}
          >
            {tab === "tree" ? "计算设置" : "设置行动树"} <span>→</span>
          </button>
        )}
        {inlineAnalysis && (
          <>
            <button disabled={busy || invalidSpot} onClick={onPreflight}>
              保存输入并预检
            </button>
            <button disabled={busy || invalidSpot || !treeCheck} onClick={onAnalyze}>
              开始分析
            </button>
          </>
        )}
      </footer>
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

function RangePair({
  draft,
  board,
  player,
  choose,
}: {
  draft: StudyDraft;
  board: string[];
  player: "ip" | "oop";
  choose: (p: "ip" | "oop") => void;
}) {
  return (
    <div className="range-pair">
      <h3>有效范围对照</h3>
      <div>
        {(["oop", "ip"] as const).map((side) => {
          let live;
          try {
            live = effectiveRange(parseRange(draft[side]), board);
          } catch {
            return <span key={side}>{side.toUpperCase()} 待检查</span>;
          }
          return (
            <button
              key={side}
              aria-label={"编辑 " + side.toUpperCase() + " 有效范围"}
              aria-pressed={side === player}
              onClick={() => choose(side)}
            >
              <span>
                <b>{side.toUpperCase()}</b>
                {live.effectiveCount}
              </span>
              <span className="pair-matrix" aria-hidden="true">
                {handClasses.map((h) => {
                  const w =
                    h.combos.reduce(
                      (sum, c) => sum + (live.weights[c] ?? 0),
                      0,
                    ) /
                    (h.combos.length * 10000);
                  return (
                    <i
                      key={h.label}
                      title={h.label}
                      style={
                        w
                          ? {
                              background: "var(--focus)",
                              opacity: 0.45 + 0.55 * w,
                            }
                          : undefined
                      }
                    />
                  );
                })}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
