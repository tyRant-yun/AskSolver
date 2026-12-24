import { useState, useEffect } from "react";
import { gameRules } from "../../../contracts/solver/game-spec";
import { call } from "./compact-api";
import { size, url } from "./study-file-info";
import { cpuRequest, reasons, stages, type State } from "./cpu-adapter";
import type { StudyDraft } from "./study-templates";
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
  const street = boardSize === 5 ? "河牌" : boardSize === 4 ? "转牌" : "翻牌";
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
    void Promise.all([call("list"), call("status", { owner: "desktop" })])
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
        if (!id || st.id !== id) throw Error("计算作业身份不符，正在重连");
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
      const st = await cpuRequest(action, draft, mode, bits, workers, street, audit);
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
        <label>
          存储模式
          <select
            disabled={disabled}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="compact">精简</option>
            <option value="standard">标准</option>
            <option value="full">完整</option>
          </select>
        </label>
        <label>
          训练表
          <select
            disabled={disabled}
            value={bits}
            onChange={(e) => setBits(Number(e.target.value))}
          >
            <option value={16}>16 位</option>
            <option value={32}>32 位</option>
            <option value={8}>8 位 · 实验</option>
          </select>
        </label>
        <label>
          线程数
          <input
            type="number"
            min={1}
            max={boardSize === 5 ? 1 : max}
            disabled={disabled || !max || boardSize === 5}
            value={workers}
            onChange={(e) => setThreads(Number(e.target.value))}
          />
        </label>
      </div>
      <small data-rule-profile={gameRules.compact.id}>
        新研究最低下注 {gameRules.compact.minBetCbb / 100} bb；不合法尺度会被过滤。
        CPU 按菜单添加加注和全下，不自动加入低 SPR 全下。
      </small>
      {bits === 8 && <p>8 位会使小概率行动舍入为零，可能影响收敛。</p>}
      {err && <p role="alert">{err}</p>}
      {checked === signature && p && (
        <dl className="resource-plan">
          <dt>公共节点</dt>
          <dd>{p.nodes.toLocaleString()}</dd>
          <dt>峰值内存 / 可用</dt>
          <dd>
            {size(p.ram)} / {size(p.room)}
          </dd>
          <dt>预计档案大小</dt>
          <dd>{size(p.estimate)}</dd>
          <dt>临时磁盘峰值</dt>
          <dd>{size(p.disk)}</dd>
        </dl>
      )}
      {(active || checked === signature) && (
        <div role="status">
          <strong className={ok ? "plan-ok" : undefined}>{status}</strong>
          {active && s?.data?.iteration && (
            <span>
              　{s.data.iteration} / {s.roundsLimit} 轮
            </span>
          )}
          {active && s?.data?.half_cbb && (
            <span>　半 NashConv {Number(s.data.half_cbb).toFixed(3)} cbb</span>
          )}
          {active && s?.phaseStartedAt !== undefined &&
            !["running", "iteration", "quality"].includes(s.stage) && (
            <span title="当前阶段已过去的时间，不是预计剩余时间">
              当前阶段 {Math.max(0, Math.floor((Date.now() - s.phaseStartedAt) / 1000))} 秒
            </span>
          )}
          {active && (
            <progress
              max={s?.stage === "saving" ? s.total : s?.roundsLimit}
              value={
                s?.stage === "saving"
                  ? s.done
                  : s?.stage === "iteration"
                    ? Number(s.data?.iteration)
                    : undefined
              }
            />
          )}
          {p?.blocked.map((x) => (
            <p role="alert" key={x}>
              {reasons[x] || x}
            </p>
          ))}
        </div>
      )}
      <div className="cs-row">
        {!active && (
          <label className="cpu-audit" title="额外读取存档，复核策略与 EV。耗时和内存计入预检。">
            <input type="checkbox" disabled={disabled} checked={audit} onChange={(e) => setAudit(e.target.checked)} />
            独立复核存档
          </label>
        )}
        {active ? (
          <button
            onClick={() =>
              void call("cancel", { id: s?.id }).then(
                () => error("已请求取消，等待引擎退出"),
                (e) => error(String(e)),
              )
            }
          >
            取消计算
          </button>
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
            >
              预检资源
            </button>
            <button
              className="cc-primary"
              disabled={!ok || disabled}
              onClick={() => void act("run")}
            >
              开始分析并保存
            </button>
          </>
        )}
      </div>
    </section>
  );
}
