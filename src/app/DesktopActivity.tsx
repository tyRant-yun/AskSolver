import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { lockLimitText } from "../../contracts/solver/lock-budget";
import {
  desktopSnapshot,
  type DesktopSnapshot,
  type DesktopTask,
} from "../../contracts/desktop-platform";
import { useProductLocale } from "../i18n/product-locale";
import { activeTask, backgroundCpu, desktopRequest, size } from "./desktop-status";
import { Diagnostics } from "./DesktopDiagnostics";
import { RecentStudies } from "./RecentStudies";
import "./desktop-activity.css";

type Command = "pause" | "resume" | "cancel" | "read";
type Live = {
  snapshot: DesktopSnapshot;
  online: boolean;
  command: (op: Command, id: string) => Promise<void>;
  refresh: () => void;
};
const Context = createContext<Live | undefined>(undefined);
export const useDesktopActivity = () => useContext(Context);

export function ActivityProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const [data, setData] = useState<DesktopSnapshot>(),
    [online, setOnline] = useState(false);
  const poll = useRef<() => void>(() => {});
  const refresh = useCallback(() => poll.current(), []);
  useEffect(() => {
    if (!enabled || !document.querySelector('script[src="/host.js"]')) {
      setData(undefined);
      return;
    }
    let disposed = false,
      timer: ReturnType<typeof setTimeout> | undefined,
      request: AbortController | undefined;
    async function read() {
      clearTimeout(timer);
      request?.abort();
      const ctrl = (request = new AbortController());
      let ms = 2500;
      try {
        const result = desktopSnapshot.parse(
          await desktopRequest("status", undefined, ctrl.signal),
        );
        if (disposed || ctrl.signal.aborted) return;
        setData(result);
        setOnline(result.connected);
        if (result.tasks.some(activeTask)) ms = 800;
      } catch {
        if (disposed || ctrl.signal.aborted) return;
        setOnline(false);
        ms = 15000;
      }
      timer = setTimeout(wake, ms);
    }
    function wake() {
      if (!disposed && !document.hidden) void read();
    }
    poll.current = wake;
    window.addEventListener("focus", wake);
    window.addEventListener("asksolver-compute-refresh", wake);
    document.addEventListener("visibilitychange", wake);
    wake();
    return () => {
      disposed = true;
      clearTimeout(timer);
      request?.abort();
      poll.current = () => {};
      window.removeEventListener("focus", wake);
      window.removeEventListener("asksolver-compute-refresh", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [enabled]);
  const command = useCallback(
    async (op: Command, id: string) => {
      try {
        await desktopRequest(op, id);
      } finally {
        refresh();
      }
    },
    [refresh],
  );
  return (
    <Context.Provider
      value={
        enabled && data
          ? { snapshot: data, online, command, refresh }
          : undefined
      }
    >
      {children}
    </Context.Provider>
  );
}

const names = {
  "zh-CN": {
    cpu: "CPU 求解",
    gpu: "GPU 计算",
    policy: "读取策略",
    equity: "权益 EQ",
    values: "估值 EV",
    "node-lock": "锁定实验",
    research: "研究任务",
    practice: "练习",
    verify: "导入与校验",
    update: "应用更新",
  },
  en: {
    cpu: "CPU solver",
    gpu: "GPU computation",
    policy: "Strategy",
    equity: "Equity",
    values: "Expected value",
    "node-lock": "Node lock",
    research: "Research",
    practice: "Practice",
    verify: "Import and verify",
    update: "Application update",
  },
};
const statuses = {
  "zh-CN": {
    queued: "排队中",
    running: "执行中",
    paused: "已暂停排队",
    cancelling: "正在取消",
    cancelled: "已取消",
    interrupted: "运行中断",
    succeeded: "已完成",
    failed: "未完成",
  },
  en: {
    queued: "Queued",
    running: "Running",
    paused: "On hold",
    cancelling: "Cancelling",
    cancelled: "Cancelled",
    interrupted: "Interrupted",
    succeeded: "Completed",
    failed: "Failed",
  },
};
export function taskLabel(t: DesktopTask, locale: "zh-CN" | "en") {
  return names[locale][t.kind] + " · " + statuses[locale][t.status];
}
const reasons: Record<string, [string, string]> = {
  ram: [
    "可用物理内存接近安全余量。关闭不用的程序后重试。",
    "Physical memory is low. Close unused applications before retrying.",
  ],
  commit: [
    "系统提交额度不足。即使仍有可用内存，新分配也可能失败。请先结束占用较大的任务。",
    "System commit is low. Allocations may fail even with free RAM. Finish other memory-intensive work.",
  ],
  "process-commit": [
    "进程提交额度不足。检查单进程限额，或缩小本次计算范围。",
    "Process commit is limited. Check the per-process limit or narrow this calculation.",
  ],
  "job-commit": [
    "Windows 作业的提交额度不足。结束同一应用中占用较大的任务后重试。",
    "The Windows job commit limit is low. Finish other computations in this app.",
  ],
  reservation: [
    "其他任务仍持有预留，释放后自动重查。",
    "Waiting for another task to release its reservation.",
  ],
  ceiling: [
    "最低需求超过这次设置的上限。核对设置后重试。",
    "The requested cap is below the minimum for this operation.",
  ],
  vram: [
    "所选设备的可用显存不足。结束其他显卡计算后重试。",
    "Free VRAM on the selected device is low. Finish other GPU work before retrying.",
  ],
  disk: [
    "工作区磁盘空间不足。请释放空间后重试。",
    "Free some space on the workspace volume before retrying.",
  ],
  cpu: [
    "可用处理器线程不足。等其他任务结束或减少线程数。",
    "Not enough CPU threads are available. Wait for other work or choose fewer threads.",
  ],
  STORAGE_SAMPLE_FAILED: [
    "无法核实磁盘余量。请检查工作区的磁盘和目录权限后重试。",
    "Free disk space could not be measured. Check the workspace drive and folder permissions.",
  ],
  sample: [
    "未能确认设备或系统余量。稍后检查诊断。",
    "Device or system headroom could not be measured. Check Diagnostics.",
  ],
  restart: [
    "应用上次意外停止。先检查已有结果或恢复入口，再决定是否重试。",
    "The session stopped. Check for a result or recovery option before retrying.",
  ],
  dependency: [
    "需要先完成上游任务。",
    "Waiting for the prerequisite to complete.",
  ],
  capacity: ["等待可用执行位置。", "Waiting for a worker slot."],
  UPDATE_INVALID: [
    "更新包校验未通过。当前版本未变，请重新检查更新。",
    "Update verification failed. Your version is unchanged. Check again.",
  ],
  UPDATE_STORAGE: [
    "更新未能写入安装目录，请检查磁盘空间和写入权限。",
    "Check free space and write access to the installation folder.",
  ],
  UPDATE_DOWNLOAD: [
    "更新连接中断。请在更新与恢复中重试，已有进度会保留。",
    "The download stopped. Retry from Updates & recovery to resume.",
  ],
  LOCK_INVALID: [
    "锁定条件不可用。请核对所选行动、范围与调整后的频率后重新预览。",
    "Check the selected action, range and resulting frequencies, then preview again.",
  ],
  LOCK_UNAVAILABLE: [
    "当前原档或组件不支持这项锁定。请核对原始策略档和本机组件。",
    "Check that this original strategy and the installed components support this lock.",
  ],
  REFERENCE_REQUIRED: [
    "找不到原始策略。请先在研究库还原并核对原档。",
    "Restore and verify the original strategy in the library.",
  ],
  STALE_PREVIEW: [
    "参考档或实验条件已变化。请重新预览后再提交。",
    "The reference or experiment changed. Preview it again before submitting.",
  ],
  VALUE_LIMIT_GROUP_CELLS: [
    "单组访问量达到上限。释放内存不会改变这项上限。",
    "One group exceeded its work limit. Freeing RAM cannot change that limit.",
  ],
  VALUE_LIMIT_TOTAL_CELLS: [
    "累计计算量达到上限，保留已经可用的策略和权益。",
    "Total work exceeded its limit. Available strategy and equity remain usable.",
  ],
  VALUE_LIMIT_FRONTIER: [
    "前沿缓存达到上限，已完成的指标仍可查看。",
    "The frontier cache reached its limit. Completed metrics remain available.",
  ],
  VALUE_LIMIT_WORKSPACE: [
    "估值工作区预算不足。可先查看已完成指标。",
    "The evaluator workspace budget was exceeded. Check available metrics.",
  ],
  VALUE_LIMIT_HOST: [
    "估值时系统余量不足。下方显示当前读数，结束其它任务后重试。",
    "Low memory headroom during evaluation. The readings here are current. Retry after other jobs finish.",
  ],
  VALUE_LIMIT_RESULT: [
    "结果超出缓存上限。",
    "The result exceeded the cache limit.",
  ],
  VALUE_ALLOCATION_FAILED: [
    "分配失败。检查当前提交余量和其它任务，稍后重试。",
    "Allocation failed. Check commit headroom and other jobs, then retry.",
  ],
  VALUE_HOST_SAMPLE_FAILED: [
    "无法测量主机余量。",
    "Host memory could not be measured.",
  ],
  POLICY_VALUE_EVICTED: [
    "原估值缓存已释放，请重开对应研究后再查。",
    "The previous evaluation was evicted. Open the matching study and retry.",
  ],
  POLICY_VALUE_TIMEOUT: [
    "估值超时。等待其它任务结束后重试。",
    "Evaluation timed out. Retry after other jobs finish.",
  ],
  INFORMATION_RESTRICTED: [
    "当前练习期间不可读取。",
    "Unavailable during this practice session.",
  ],
  OFFLINE_ARCHIVE_INVALID: [
    "无法校验研究，检查原档后再试。",
    "Study verification failed. Check the original archive.",
  ],
};
export function MemorySummary({ state }: { state: DesktopSnapshot }) {
  const zh = useProductLocale().locale === "zh-CN";
  const { memory: m, usage: u, headroom: h } = state;
  const limiting =
    h &&
    {
      ram: "RAM",
      commit: zh ? "系统提交" : "Commit",
      "process-commit": zh ? "进程" : "Process",
      "job-commit": zh ? "作业" : "Job",
    }[h.limiting];
  return (
    <div className="as-activity-memory">
      {m.known ? (
        <>
          <div>
            <span>{zh ? "可用物理内存" : "Free RAM"}</span>
            <strong>
              {size(m.available)} / {size(m.physical)}
            </strong>
          </div>
          <div>
            <span>{zh ? "系统提交余量" : "Free commit"}</span>
            <strong>
              {size(m.commitFree)} / {size(m.commitLimit)}
            </strong>
          </div>
          {h && (
            <>
              <div>
                <span>
                  {zh ? "可分配内存" : "Allocatable"} · {limiting}
                </span>
                <strong>{size(h.bytes)}</strong>
              </div>
              <div>
                <span>{zh ? "可调度 CPU 线程" : "Free CPU threads"}</span>
                <strong>
                  {h.freeThreads} / {h.threads}
                </strong>
              </div>
              {!!(h.heldRAM || h.heldCommit) && (
                <div>
                  <span>
                    {zh ? "待用预留 RAM / 提交" : "Held RAM / commit"}
                  </span>
                  <strong>
                    {size(h.heldRAM)} / {size(h.heldCommit)}
                  </strong>
                </div>
              )}
              {h.workerLimit !== undefined && (
                <div>
                  <span>{zh ? "单进程上限" : "Per-process cap"}</span>
                  <strong>{size(h.workerLimit)}</strong>
                </div>
              )}
              {h.jobFree !== undefined && (
                <div>
                  <span>{zh ? "作业提交余量" : "Job commit left"}</span>
                  <strong>{size(h.jobFree)}</strong>
                </div>
              )}
            </>
          )}
          {m.processFree + 1048576 < m.commitFree && (
            <div>
              <span>{zh ? "宿主可提交" : "Process headroom"}</span>
              <strong>{size(m.processFree)}</strong>
            </div>
          )}
        </>
      ) : (
        <p>{zh ? "当前无法读取系统内存。" : "Memory readings unavailable."}</p>
      )}
      {u.known && (
        <div>
          <span>{zh ? "应用私有提交和峰值" : "App commit and peak"}</span>
          <strong>
            {size(u.private)} / {size(u.peakCommit)}
          </strong>
        </div>
      )}
    </div>
  );
}

function visibleRows(tasks: DesktopTask[]) {
  const recent = new Set<string>();
  const active = tasks.filter(activeTask);
  const history = tasks.filter((task) => {
    if (activeTask(task)) return false;
    if (task.status !== "succeeded" || task.updatedAt - task.queuedAt >= 750)
      return true;
    if (recent.has(task.kind)) return false;
    recent.add(task.kind);
    return true;
  });
  return [...active, ...history.slice(0, 12)];
}

function ActivityList({ state }: { state: Live }) {
  const { locale } = useProductLocale(),
    zh = locale === "zh-CN";
  const [error, setError] = useState(false);
  const { snapshot: s } = state;
  const rows = visibleRows(s.tasks);
  async function act(op: Command, id: string) {
    setError(false);
    try {
      await state.command(op, id);
    } catch {
      setError(true);
    }
  }
  return (
    <div className="as-compute-items as-activity-view">
      <MemorySummary state={s} />
      {s.history !== "ready" && (
        <p role="status">
          {s.history === "backup"
            ? zh
              ? "历史库异常，显示最近一次备份。本次任务只留在内存中。"
              : "History unavailable. Showing the last backup. New tasks remain in memory."
            : zh
              ? "无法保存任务历史，已保留原文件。"
              : "Task history unavailable. Original files preserved."}
        </p>
      )}
      {error && (
        <p role="alert">
          {zh
            ? "任务状态已变化，已重新读取。"
            : "Task status changed. List refreshed."}
        </p>
      )}
      {!rows.length && (
        <p>{zh ? "还没有桌面任务。" : "No desktop activity yet."}</p>
      )}
      {rows.map((row) => {
        const queued = row.status === "queued",
          paused = row.status === "paused";
        const reason = row.limitDetail
          ? lockLimitText(row.limitDetail, !zh)
          : row.reason && reasons[row.reason]?.[zh ? 0 : 1];
        const elapsed = Math.max(
          0,
          (activeTask(row) && state.online ? Date.now() : row.updatedAt) -
            row.queuedAt,
        );
        return (
          <article
            key={row.id}
            className="as-compute-item"
            data-status={row.status}
          >
            <div className="as-compute-line">
              <strong>{names[locale][row.kind]}</strong>
              <b>{statuses[locale][row.status]}</b>
            </div>
            <small>
              {zh
                ? { interactive: "交互", normal: "常规", background: "后台" }[
                    row.priority
                  ]
                : row.priority}{" "}
              ·{" "}
              {elapsed < 1000
                ? elapsed + " ms"
                : (elapsed / 1000).toFixed(1) + " s"}
              {row.reserveBytes > 0 &&
                " · " + (zh ? "授权 " : "Granted ") + size(row.reserveBytes)}
            </small>
            {reason ? (
              <p>{reason}</p>
            ) : (
              row.status === "failed" && (
                <p>
                  {zh
                    ? "请在原入口检查失败详情后重试。"
                    : "Review the failure in the original view before retrying."}
                </p>
              )
            )}
            {row.limit && row.reason !== "sample" && (
              <p>
                {zh ? "最低需求 " : "Required "}
                {row.reason === "cpu"
                  ? row.limit.required
                  : size(row.limit.required)}
                {zh ? " · 可用 " : " · Available "}
                {row.reason === "cpu"
                  ? row.limit.available
                  : size(row.limit.available)}
              </p>
            )}
            {row.reason && <small>{row.reason}</small>}
            {state.online &&
              (paused ||
                queued ||
                (row.status === "running" && row.interruptible)) && (
                <div className="as-compute-actions">
                  {(queued || paused) && (
                    <button
                      onClick={() =>
                        void act(paused ? "resume" : "pause", row.id)
                      }
                    >
                      {paused
                        ? zh
                          ? "恢复排队"
                          : "Resume"
                        : zh
                          ? "暂停排队"
                          : "Hold"}
                    </button>
                  )}
                  <button onClick={() => void act("cancel", row.id)}>
                    {zh ? "取消任务" : "Cancel task"}
                  </button>
                </div>
              )}
          </article>
        );
      })}
    </div>
  );
}

export function DesktopViews({
  children,
  empty,
  beforeOpen,
}: {
  children: ReactNode;
  empty: ReactNode;
  beforeOpen: () => void;
}) {
  const state = useDesktopActivity();
  const { locale } = useProductLocale(),
    zh = locale === "zh-CN";
  const [tab, setTab] = useState(0);
  if (!state) return <>{empty}{children}</>;
  const cpu = backgroundCpu(state.snapshot.tasks);
  const labels = zh
    ? ["求解记录", "最近研究", "任务与内存", "诊断"]
    : ["Solver", "Recent studies", "Activity", "Diagnostics"];
  return (
    <>
      <div className="as-activity-tabs">
        {labels.map((label, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === tab}
            onClick={() => {
              setTab(i);
              state.refresh();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {!state.online && (
        <p className="compute-muted" role="status">
          {zh
            ? "调度服务未连接，保留上次读数。"
            : "Scheduler disconnected. Showing the last readings."}
        </p>
      )}
      {tab === 0 ? (
        <>
          {cpu ? (
            <div className="as-compute-item">
              <div className="as-compute-line">
                <strong>{zh ? "后台 CPU 预检或求解" : "Background CPU preflight or solve"}</strong>
                <b>{statuses[locale][cpu.status]}</b>
              </div>
              <div className="as-compute-actions">
                <small>{new Date(cpu.updatedAt).toLocaleString(locale)}</small>
                <button type="button" onClick={() => { setTab(2); state.refresh(); }}>
                  {labels[2]}
                </button>
              </div>
            </div>
          ) : empty}
          {children}
        </>
      ) : tab === 1 ? (
        state.online ? (
          <RecentStudies beforeOpen={beforeOpen} />
        ) : null
      ) : tab === 2 ? (
        <ActivityList state={state} />
      ) : (
        <>
          <MemorySummary state={state.snapshot} />
          <Diagnostics snapshot={state.snapshot} />
        </>
      )}
    </>
  );
}
