import { setupDiagnostic, setupLabel } from "../../i18n/study-setup";
import { useState, useEffect } from "react";
import { gameRules } from "../../../contracts/solver/game-spec";
import { call } from "./compact-api";
import { size, url } from "./study-file-info";
import { cpuRequest, reasons, stages, type State } from "./cpu-adapter";
import type { CpuSaveProgress } from "../../../contracts/solver/cpu-save-progress";
import type { StudyDraft } from "./study-templates";
const savePhaseLabels: Record<CpuSaveProgress["phase"], Parameters<typeof setupLabel>[0]> = {
  "prepare-frozen": "准备冻结策略",
  "evaluate-bank": "计算档案数据",
  "encode-bank": "编码档案组",
  "wait-encode": "等待编码完成",
  "write-bank": "写入档案组",
  "quantize-policy": "压缩策略频率",
  "replay-quantized": "复算压缩策略",
  "encode-residual": "编码数值差量",
  "compress-policy": "压缩档案数据",
  "root-check": "核对根节点",
  "flush-manifest": "写入目录及落盘",
};

export function CpuArchiveProgress({ progress, stopped = false }: {
  progress: CpuSaveProgress;
  stopped?: boolean;
}) {
  const complete = progress.totalGroups !== null && progress.completedGroups === progress.totalGroups;
  const label = setupLabel("已写入档案组");
  return (
    <div data-save-progress-phase={progress.phase}>
      <span>{setupLabel(savePhaseLabels[progress.phase])}</span>
      {progress.totalGroups !== null && (
        <span> · {label} {progress.completedGroups}/{progress.totalGroups}</span>
      )}
      {!stopped && <span> · {setupLabel("编码线程")} {progress.encoderWorkers}</span>}
      {!stopped && !complete && progress.estimatedRemainingSeconds !== null && (
        <span> · {setupLabel("预计组写入剩余约 ")}{Math.ceil(progress.estimatedRemainingSeconds)}{setupLabel(" 秒")}</span>
      )}
      {!stopped && !complete && (
        <progress aria-label={label} max={progress.totalGroups ?? undefined}
          value={progress.totalGroups === null ? undefined : progress.completedGroups} />
      )}
    </div>
  );
}
export function CompactControls({
  draft,
  boardSize,
  busy,
  onBusy,
}: {
  draft: StudyDraft;
  boardSize: number;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [mode, setMode] = useState("compact"),
    [audit, setAudit] = useState(false),
    [bits, setBits] = useState(16),
    [threads, setThreads] = useState(0),
    [max, maxThreads] = useState(0),
    [s, set] = useState<State>(),
    [err, error] = useState(""),
    [checked, check] = useState(""),
    [wait, lock] = useState(false);
  const street = boardSize === 5 ? setupLabel("河牌") : boardSize === 4 ? setupLabel("转牌") : setupLabel("翻牌");
  const workers = boardSize === 5 ? 1 : threads;
  const signature = JSON.stringify([
    { ...draft, name: undefined },
    mode,
    bits,
    workers,
    audit,
  ]);
  const active =
    !!s && !["idle", "planned", "saved", "failed"].includes(s.stage);
  const disabled = busy || active || wait;
  useEffect(() => {
    onBusy(active || wait);
    return () => onBusy(false);
  }, [active, wait, onBusy]);
  useEffect(() => {
    let alive = true;
    void Promise.all([call("capabilities"), call("status", { owner: "desktop" })])
      .then(([c, st]) => {
        if (!alive) return;
        maxThreads(c.threads);
        setThreads(c.threads);
        if (!["idle", "planned", "saved", "failed"].includes(st.stage)) {
          set(st);
        }
      })
      .catch((e) => error(String(e)));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const id = s?.id;
    const poll = async () => {
      try {
        const st = await call("status", { id, owner: "desktop" });
        if (!live) return;
        if (!id || st.id !== id) throw Error(setupLabel("计算作业身份不符，正在重连"));
        error("");
        set(st);
        if (st.stage === "saved" && st.key) location.assign(url(st.key));
        if (["idle", "planned", "saved", "failed"].includes(st.stage)) return;
      } catch (e) {
        if (!live) return;
        // A transient disconnection cannot release the run button or replace
        // this job's identity. Keep polling this job, never another one.
        error(String(e));
      }
      if (live) timer = setTimeout(() => void poll(), 450);
    };
    timer = setTimeout(() => void poll(), 450);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [active, s?.id]);
  async function act(action: "plan" | "run") {
    lock(true);
    error("");
    set(undefined);
    try {
      const st = await cpuRequest(action, draft.name.trim() ? draft : { ...draft, name: setupLabel("未命名研究") }, mode, bits, workers, street, audit);
      check(signature);
      set(st);
    } catch (e) {
      error(String(e));
    } finally {
      lock(false);
    }
  }
  const p = s?.plan;
  const ok =
    checked === signature && s?.stage === "planned" && p && !p.blocked.length;
  const status =
    (s?.stage === "failed"
      ? reasons[s.message!] || s.message
      : stages[s?.stage ?? ""]) || "";
  return (
    <section className="compact-run">
      {active && <strong>{s?.name}</strong>}
      <div className="cc-options">
        <label>{setupLabel("存储模式")}<select
            disabled={disabled}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="compact">{setupLabel("精简")}</option>
            <option value="standard">{setupLabel("标准")}</option>
            <option value="full">{setupLabel("完整")}</option>
          </select>
        </label>
        <label>{setupLabel("训练表")}<select
            disabled={disabled}
            value={bits}
            onChange={(e) => setBits(Number(e.target.value))}
          >
            <option value={16}>{setupLabel("16 位")}</option>
            <option value={32}>{setupLabel("32 位")}</option>
            <option value={8}>{setupLabel("8 位 · 实验")}</option>
          </select>
        </label>
        <label>{setupLabel("线程数")}<input
            type="number"
            min={1}
            max={boardSize === 5 ? 1 : max}
            disabled={disabled || !max || boardSize === 5}
            value={workers}
            onChange={(e) => setThreads(Number(e.target.value))}
          />
        </label>
      </div>
      <small data-rule-profile={gameRules.compact.id}>{setupLabel("新研究最低下注 ")}{gameRules.compact.minBetCbb / 100}{setupLabel(" bb；不合法尺度会被过滤。 CPU 按菜单添加加注和全下，不自动加入低 SPR 全下。")}</small>
      {bits === 8 && <p>{setupLabel("8 位会使小概率行动舍入为零，可能影响收敛。")}</p>}
      {err && <p role="alert">{setupDiagnostic(err)}</p>}
      {checked === signature && p && (
        <dl className="resource-plan">
          <dt>{setupLabel("公共节点")}</dt>
          <dd>{p.nodes.toLocaleString()}</dd>
          <dt>{setupLabel("峰值内存 / 可用")}</dt>
          <dd>
            {size(p.ram)} / {size(p.room)}
          </dd>
          <dt>{setupLabel("预计档案大小")}</dt>
          <dd>{size(p.estimate)}</dd>
          <dt>{setupLabel("临时磁盘峰值")}</dt>
          <dd>{size(p.disk)}</dd>
          {p.encoderWorkers !== undefined && (
            <><dt>{setupLabel("预计编码线程")}</dt><dd>{p.encoderWorkers}</dd></>
          )}
        </dl>
      )}
      {(active || checked === signature || s?.stage === "failed") && (
        <div role="status">
          <strong className={ok ? "plan-ok" : undefined}>{setupDiagnostic(status)}</strong>
          {active && s?.cancelRequested && (
            <span>{setupLabel("已请求取消，等待引擎退出")}</span>
          )}
          {s?.stage === "failed" && s.failedPhase && (
            <span>{setupLabel("停止阶段：")}{setupDiagnostic(stages[s.failedPhase] ?? s.failedPhase)}
              {s.failedPhaseElapsedMs !== undefined && (
                <> · {setupLabel("本阶段已用时 ")}{Math.floor(s.failedPhaseElapsedMs / 1000)}{setupLabel(" 秒")}</>
              )}
            </span>
          )}
          {active && s?.saveResources && ["encoding", "saving"].includes(s.stage) && (
            <>
              {!(s.stage === "saving" && s.saveProgress) && (
                <span> · {setupLabel("编码线程")} {s.saveResources.encoderWorkers}</span>
              )}
              {s.saveResources.encoderFallback && <span>{setupLabel("内存余量不足，使用单线程编码")}</span>}
            </>
          )}
          {active && s?.saveProgress && s.stage === "saving" && (
            <CpuArchiveProgress progress={s.saveProgress} />
          )}
          {s?.stage === "failed" && s.failedPhase === "saving" && s.saveProgress && (
            <CpuArchiveProgress progress={s.saveProgress} stopped />
          )}
          {active && s?.data?.iteration && ["running", "iteration", "quality", "check"].includes(s.stage) && (
            <span>
              　{s.data.iteration} / {s.roundsLimit}{setupLabel(" 轮")}</span>
          )}
          {active && s?.data?.half_cbb && ["running", "iteration", "quality", "check"].includes(s.stage) && (
            <span>{setupLabel("　半 NashConv ")}{Number(s.data.half_cbb).toFixed(3)} cbb</span>
          )}
          {active && s?.phaseStartedAt !== undefined &&
            !["running", "iteration", "quality"].includes(s.stage) && (
            <span title={setupLabel("当前阶段已过去的时间，不是预计剩余时间")}>{setupLabel("当前阶段 ")}{Math.max(0, Math.floor((Date.now() - s.phaseStartedAt) / 1000))}{setupLabel(" 秒")}</span>
          )}
          {active && !(s?.stage === "saving" && s.saveProgress) && (
            <progress
              aria-label={setupLabel(s?.stage === "saving" ? "已写入档案块" : s?.stage === "iteration" ? "训练轮数" : "任务进度")}
              max={s?.stage === "saving" ? s.total : s?.stage === "iteration" ? s.roundsLimit : undefined}
              value={
                s?.stage === "saving" && s.total !== undefined && s.done !== undefined && s.done < s.total
                  ? s.done
                  : s?.stage === "iteration"
                    ? Number(s.data?.iteration)
                    : undefined
              }
            />
          )}
          {p?.blocked.map((x) => (
            <p role="alert" key={x}>
              {setupDiagnostic(reasons[x] || x)}
            </p>
          ))}
        </div>
      )}
      <div className="cs-row">
        {!active && (
          <label className="cpu-audit" title={setupLabel("额外读取存档，复核策略与 EV。耗时和内存计入预检。")}>
            <input type="checkbox" disabled={disabled} checked={audit} onChange={(e) => setAudit(e.target.checked)} />{setupLabel("独立复核存档")}</label>
        )}
        {active ? (
          <button
            disabled={s?.cancelRequested}
            onClick={() =>
              void call("cancel", { id: s?.id }).then(
                (st) => {
                  if (st.id !== s?.id) { error(setupLabel("计算作业身份不符，正在重连")); return; }
                  set((prev) =>
                    prev && prev.id === st.id &&
                    !["idle", "planned", "saved", "failed"].includes(prev.stage)
                      ? st : prev,
                  );
                  if (st.stage === "saved" && st.key) location.assign(url(st.key));
                },
                (e) => error(String(e)),
              )
            }
          >{setupLabel("取消计算")}</button>
        ) : (
          <>
            <button
              disabled={
                disabled ||
                !Number.isInteger(workers) ||
                workers < 1 ||
                workers > max
              }
              onClick={() => void act("plan")}
            >{setupLabel("预检资源")}</button>
            <button
              className="cc-primary"
              disabled={!ok || disabled}
              onClick={() => void act("run")}
            >{setupLabel("开始分析并保存")}</button>
          </>
        )}
      </div>
    </section>
  );
}
