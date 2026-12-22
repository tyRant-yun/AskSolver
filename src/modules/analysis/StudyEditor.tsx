import { trial, CompactControls } from "./CompactTrial";
import { useState, useEffect, useRef, useId, type ReactNode } from "react";
import type { StudyDraft, StudyTemplate } from "./study-templates";
import { studyTemplates } from "./study-templates";
import { ResidentFlopPanel, type ResidentKey } from "./ResidentFlopPanel";
import { StudyTreeEditor, type DraftUpdate } from "./StudyTreeEditor";
import { CardSlots } from "../../shared/CardSlots";
import { PreflopTableSetup } from "./PreflopTableSetup";
import {
  preflopSeatRoles,
  readPreflopTableContext,
} from "./preflop-table-context";
import { RangeInput } from "./RangeInput";
import {
  parseRange,
  rangeText,
  studyBoard,
  effectiveRange,
} from "./range-text";
const editorTabs = [
  ["situation", "局面与双方范围"],
  ["tree", "行动树与计算"],
] as const;
type EditorTab = (typeof editorTabs)[number][0];

export function StudyEditor({
  draft,
  update,
  open,
  busy,
  rangeContext,
  onClose,
  onStudio,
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
  onStudio?: () => void;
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
  const [pickerOpen, setPickerOpen] = useState(false),
    [rangeFocus, setRangeFocus] = useState(false);
  const [tab, setTab] = useState<EditorTab>("situation"),
    [player, setPlayer] = useState<"oop" | "ip">("oop");
  const body = useRef<HTMLFieldSetElement>(null);
  const firstBudget = useRef<HTMLInputElement>(null);
  const [budgetJump, requestBudgetJump] = useState(0);
  const fulfilledBudgetJump = useRef(0);
  const editorId = useId();
  const tabButtons = useRef<Partial<Record<EditorTab, HTMLButtonElement>>>({});
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [tab, player, rangeFocus, open]);
  useEffect(() => setRangeFocus(false), [rangeContext]);
  useEffect(() => {
    const target = firstBudget.current;
    const scroller = body.current;
    if (
      !target ||
      !scroller ||
      !open ||
      busy ||
      tab !== "tree" ||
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
  const compactStart = trial && board.length >= 3 && board.length <= 5 &&
    (draft.model === "compressed" || draft.model === "general");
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
      className={`study-editor${rangeFocus ? " study-editor-focus" : ""}`}
      aria-label="研究配置面板"
    >
      <header>
        <div>
          <h1>
            {rangeFocus
              ? `${player.toUpperCase()}范围 · ${draft.board} · 底池${draft.pot}bb / 后手${draft.stack}bb`
              : "配置研究输入"}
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
          <button onClick={onClose}>返回研究工作台</button>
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
          <div className="study-situation-about">
            <h2>局面</h2>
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
                  placeholder="如 8h7d2c"
                  onBlur={() => {
                    if (!boardError && draft.board !== board.join(" "))
                      update("board", board.join(" "));
                  }}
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
          </div>
          <div className="study-situation-ranges">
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
              {onStudio && (
                <button className="study-studio-link" onClick={onStudio}>
                  <strong>Range Studio ↗</strong>
                  <span>从翻前行动线建局</span>
                </button>
              )}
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
        </div>
        <div
          role="tabpanel"
          id={editorId + "-panel-tree"}
          aria-labelledby={editorId + "-tab-tree"}
          hidden={tab !== "tree"}
        >
          <StudyTreeEditor
            draft={draft}
            update={update}
            firstBudget={firstBudget}
            independentFlopRoundLimit={
              compactStart ? 1000 : independentFlopRoundLimit
            }
          />
        </div>
      </fieldset>
      {treeCheck && (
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
              setTab("tree");
              requestBudgetJump((current) => current + 1);
            }}
          >
            调整计算预算
          </button>
        </section>
      )}
      <footer className="study-editor-footer">
        {residentFlop === true && open && (
          <ResidentFlopPanel
            draft={draft}
            disabled={busy}
            onOpen={onOpenResident}
          />
        )}
        {residentFlop === "driver" && (
          <span>GPU 研究需 NVIDIA 驱动与 NVML</span>
        )}
        {residentFlop === "python" && (
          <span>GPU 研究需已注册的官方 Python 3.11–3.14 x64</span>
        )}
        {compactStart ? (
          <CompactControls draft={draft} boardSize={board.length} busy={busy} onSave={onSave} />
        ) : (
          <>
            <div role="status">
              {/failed to fetch|networkerror/i.test(message)
                ? "本地计算服务连接中断。确认服务已启动后，重新预检；无需重填当前输入。"
                : /invalid bet size:\s*@[1-4]:/i.test(message)
                  ? residentFlop === true && board.length === 3
                    ? "当前引擎不支持指定加注次数。已保留设置。每街至多一次普通加注时，可选择「GPU 研究」单独预检。"
                    : "当前引擎不支持指定加注次数。已保留原设置。可在「行动树与计算」选择「33% / 75%，不加注」后重新预检。"
                  : /action-depth bound|reachable action depth/i.test(message)
                    ? "行动树太深。请减少加注尺度或将加注上限设为 0 次，再重新预检。"
                    : /bounded (public|action) skeleton|conservative (public|action) skeleton/i.test(
                          message,
                        )
                      ? "行动分支太多。先减少加注轮数或加注尺度，再重新预检。"
                      : message}
            </div>
            <button disabled={busy} onClick={onSave}>
              保存研究草稿
            </button>
            <button disabled={busy} onClick={onPreflight}>
              保存输入并预检
            </button>
            <button disabled={busy || !treeCheck} onClick={onAnalyze}>
              开始分析
            </button>
          </>
        )}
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
