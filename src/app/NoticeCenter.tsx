import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  noticePath,
  noticeResponse,
  type NoticeCommand,
  type NoticeResponse,
} from "../../contracts/notices";
import { useProductLocale } from "../i18n/product-locale";
import { noticeTopic } from "../../contracts/notice-audience";
import { taskLabel, useDesktopActivity } from "./DesktopActivity";
import { showComputations, useDesktopComputeJobs } from "./ComputeJobs";
import { UpdateActions } from "./DesktopUpdates";
import { notificationView } from "./notification-view";
import { mayShowStartupPrompt, startupPromptWindowMs } from "./startup-prompt";
import "./notice-center.css";

async function request(command: NoticeCommand) {
  // Product-global, not the read-only sample study session.
  const connection = await fetch("/api/analysis/session", {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!connection.ok)
    throw Object.assign(Error(), { status: connection.status });
  const { token } = await connection.json();
  const response = await fetch(noticePath, {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      "X-Riverline-Session": token,
    },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw Object.assign(Error(), { status: response.status });
  return noticeResponse.parse(await response.json());
}
const wording = {
  en: {
    title: "Notifications",
    close: "Close notifications",
    announcements: "Announcements",
    tasks: "Local tasks",
    history: "Expired or historical",
    read: "Mark read",
    seen: "Read",
    refresh: "Check now",
    enabled: "Automatic announcements",
    disabled: "Announcements off",
    unconfigured: "Remote announcements are not configured in this build.",
    empty: "No current announcements.",
    noJobs: "No completed local tasks.",
    busy: "Checking announcements…",
    stale: "Cached information may be outdated.",
    rejected: "Unable to verify announcements. The app remains usable.",
    "trust-blocked":
      "Announcement history cannot be verified. Remote checks paused; local tasks are unaffected.",
    offline: "Unable to reach announcements.",
    known: "Known issues and recovery",
    important: "Important",
    product: "Product",
    security: "Security",
    compatibility: "Compatibility",
    cpu: "CPU solver",
    gpu: "GPU solver",
    saved: "Saved",
    recovery: "Save incomplete · source retained",
    issue: "Known issue",
    recall: "Release recalled",
    release: "What's new",
    showRead: "Show read",
    allRead: "All caught up.",
    computations: "View computations",
    downloaded: "Update package verified",
    solver: "Solver",
    research: "Research",
    completed: "Completed",
    succeeded: "Completed",
    failed: "Failed",
    interrupted: "Interrupted",
    cancelled: "Cancelled",
    error: "Notifications unavailable. Try again.",
  },
  "zh-CN": {
    title: "通知中心",
    close: "关闭通知中心",
    announcements: "产品公告",
    tasks: "本机任务",
    history: "已过期或历史公告",
    read: "标为已读",
    seen: "已读",
    refresh: "检查公告",
    enabled: "自动获取公告",
    disabled: "公告已关闭",
    unconfigured: "此版本尚未配置远端公告。",
    empty: "暂无新公告。",
    noJobs: "暂无已结束任务。",
    busy: "正在检查公告…",
    stale: "缓存信息可能已过时。",
    rejected: "公告验证未成功，产品仍可正常使用。",
    "trust-blocked": "公告信任记录无法验证，已暂停远端检查。本机任务不受影响。",
    offline: "暂时无法连接公告。",
    known: "已知问题与恢复指引",
    important: "重要",
    product: "产品",
    security: "安全",
    compatibility: "兼容性",
    cpu: "CPU 求解",
    gpu: "GPU 求解",
    saved: "已保存",
    recovery: "未完成保存，已保留源策略",
    issue: "已知问题",
    recall: "版本撤回",
    release: "新版功能",
    showRead: "显示已读",
    allRead: "已全部读完。",
    computations: "查看计算任务",
    downloaded: "更新包已校验",
    solver: "求解",
    research: "研究",
    completed: "已完成",
    succeeded: "已完成",
    failed: "失败",
    interrupted: "已中断",
    cancelled: "已取消",
    error: "暂时无法读取通知，请重试。",
  },
} as const;

export function NoticeCenter() {
  const { locale } = useProductLocale(),
    w = wording[locale];
  const [raw, setData] = useState<NoticeResponse>();
  const [showRead, setShowRead] = useState(false);
  const desktop = useDesktopActivity();
  const jobs = useDesktopComputeJobs();
  const { data, activity, unread, important } = notificationView(
    raw,
    locale,
    jobs?.online ? jobs.jobs : [],
    desktop?.online ? desktop.snapshot : undefined,
  );
  const [ack, setAck] = useState(false);
  async function acknowledge(id: string) {
    if (!desktop?.online || ack) return;
    setAck(true);
    try {
      await desktop.command("read", id);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setAck(false);
    }
  }
  const [startupOpen, setStartupOpen] = useState(false);
  const [open, setOpen] = useState(false),
    [error, setError] = useState(false);
  const [available, setAvailable] = useState(true),
    [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const sequence = useRef(0),
    root = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const fetchNotice = useCallback(async (command: NoticeCommand) => {
    const mutation = command.op !== "get";
    // A background snapshot must not supersede a durable user preference write.
    if (writing.current) return;
    if (mutation) {
      writing.current = true;
      setSaving(true);
    }
    const current = ++sequence.current;
    try {
      const next = await request(command);
      if (current === sequence.current) {
        setData(next);
        setError(false);
        setAvailable(true);
      }
    } catch (e) {
      if (current === sequence.current) {
        const status = (e as { status?: number }).status;
        // Never leave a previously authorized local receipt or active badge
        // on screen after authority is removed or the runtime is unavailable.
        if (status === 403 || status === 404) {
          setData(undefined);
          setOpen(false);
          setAvailable(false);
        } else {
          if (command.op === "get") setData(undefined);
          setError(true);
        }
      }
    } finally {
      if (mutation) {
        writing.current = false;
        setSaving(false);
      }
    }
  }, []);
  const dataRef = useRef<NoticeResponse | undefined>(undefined);
  dataRef.current = data;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined,
      stopped = false;
    const tick = async () => {
      if (document.visibilityState === "visible")
        await fetchNotice({ op: "get" });
      if (!stopped)
        timer = setTimeout(
          tick,
          dataRef.current?.status === "busy" ? 1500 : 15_000,
        );
    };
    const visible = () => {
      if (document.visibilityState === "visible")
        void fetchNotice({ op: "get" });
    };
    timer = setTimeout(tick, 1200);
    document.addEventListener("visibilitychange", visible);
    return () => {
      stopped = true;
      ++sequence.current;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [fetchNotice]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        (startupOpen || root.current?.contains(document.activeElement))
      ) {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open, startupOpen]);
  useEffect(() => { if (!open) setStartupOpen(false); }, [open]);
  // A verified, unread announcement can open the existing non-modal center once
  // during desktop startup. Read/disabled/untrusted announcements stay quiet.
  const startupDeadline = useRef(Date.now() + startupPromptWindowMs);
  const startupShown = useRef(false);
  const startupUnread = data?.configured && data.enabled && data.status === "fresh" &&
    data.remote.some((n) => !n.read && !n.startupSeen);
  useEffect(() => {
    if (!startupUnread || !document.querySelector('script[src="/host.js"]')) return;
    let timer: number | undefined;
    const tick = () => {
      if (open) startupShown.current = true;
      if (startupShown.current || Date.now() >= startupDeadline.current) return;
      if (mayShowStartupPrompt("notice")) {
        startupShown.current = true;
        setStartupOpen(true);
        setOpen(true);
        const notices = data?.remote.filter(n => !n.read && !n.startupSeen)
          .map(({id, revision}) => ({id, revision})) ?? [];
        void fetchNotice({op:"markPrompted", notices});
        return;
      }
      timer = window.setTimeout(tick, 400);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [startupUnread, open, data, fetchNotice]);
  if (!available) return null;
  const show = (item: { read: boolean; severity?: string }) =>
    showRead || !item.read || item.severity === "important";
  const hasLocal = !!data?.local.length || activity.length > 0;
  const hasRead =
    activity.some((n) => n.read) ||
    data?.local.some((n) => n.read) ||
    data?.remote.some((n) => n.read && n.severity !== "important");
  const knownUrl =
    locale === "en"
      ? "https://tyrant-yun.github.io/AskSolver/en/known-issues/"
      : "https://tyrant-yun.github.io/AskSolver/known-issues/";
  function openKnown(event: MouseEvent<HTMLAnchorElement>) {
    const host = window as unknown as {
      asksolverKnownIssuesBridge?: boolean;
      chrome?: { webview?: { postMessage(message: string): void } };
    };
    if (
      host.asksolverKnownIssuesBridge &&
      host.chrome?.webview &&
      event.nativeEvent.isTrusted
    ) {
      host.chrome.webview.postMessage("asksolver-known-issues:" + locale);
      event.preventDefault();
    }
  }
  return (
    <div className="as-notice" ref={root}>
      <button
        ref={button}
        type="button"
        className="as-notice-trigger"
        aria-expanded={open}
        aria-label={w.title}
        title={w.title}
        data-important={important || undefined}
        onClick={() => {
          setStartupOpen(false);
          setOpen((v) => !v);
          void fetchNotice({ op: "get" });
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {unread > 0 && (
          <span className="as-notice-count">{Math.min(99, unread)}</span>
        )}
      </button>
      {open && (
        <section className="as-notice-panel" data-startup={startupOpen || undefined} aria-label={w.title}>
          <header className="as-notice-head">
            <h2>{w.title}</h2>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                button.current?.focus();
              }}
              aria-label={w.close}
            >
              ×
            </button>
          </header>
          <div className="as-notice-body">
            {(hasRead || showRead) && (
              <label className="as-notice-preference">
                <input
                  type="checkbox"
                  checked={showRead}
                  onChange={(e) => setShowRead(e.currentTarget.checked)}
                />
                {w.showRead}
              </label>
            )}
            <div className="as-notice-sectionhead">
              <h3>{w.announcements}</h3>
              <button
                type="button"
                disabled={
                  saving ||
                  !data?.enabled ||
                  !data.configured ||
                  data.status === "busy" ||
                  data.status === "trust-blocked"
                }
                onClick={() => void fetchNotice({ op: "refresh" })}
              >
                {w.refresh}
              </button>
            </div>
            <label className="as-notice-preference">
              <input
                type="checkbox"
                checked={!!data?.enabled}
                disabled={saving || !data}
                onChange={(e) =>
                  void fetchNotice({
                    op: "setEnabled",
                    enabled: e.currentTarget.checked,
                  })
                }
              />
              {w.enabled}
            </label>
            {data?.status &&
              [
                "unconfigured",
                "disabled",
                "stale",
                "rejected",
                "trust-blocked",
                "offline",
                "busy",
              ].includes(data.status) && (
                <p className="as-notice-status">
                  {
                    w[
                      data.status as
                        | "unconfigured"
                        | "disabled"
                        | "stale"
                        | "rejected"
                        | "trust-blocked"
                        | "offline"
                        | "busy"
                    ]
                  }
                </p>
              )}
            {error && (
              <p className="as-notice-status" role="status">
                {w.error}
              </p>
            )}
            {data?.remote.filter(show).map((n) => (
              <article
                className="as-notice-item"
                key={n.id}
                data-important={n.severity === "important"}
                data-unread={!n.read}
              >
                <div className="as-notice-meta">
                  <span>
                    {n.severity === "important" ? w.important + " · " : ""}
                    {noticeTopic(n.id) === "recall"
                      ? w.recall
                      : noticeTopic(n.id) === "release"
                        ? w.release
                        : noticeTopic(n.id) === "issue"
                          ? w.issue
                          : w[n.category]}
                  </span>
                  {n.read && <span>{w.seen}</span>}
                  <time dateTime={n.publishedAt}>
                    {n.publishedAt.slice(0, 10)}
                  </time>
                </div>
                <h4>{n.text[locale].title}</h4>
                <p>{n.text[locale].summary}</p>
                {noticeTopic(n.id) === "recall" && (
                  <UpdateActions onOpen={() => setOpen(false)} />
                )}
                {!n.read && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void fetchNotice({
                        op: "markRead",
                        id: n.id,
                        revision: n.revision,
                      })
                    }
                  >
                    {w.read}
                  </button>
                )}
              </article>
            ))}
            {data?.configured &&
              data.enabled &&
              !data.remote.some(show) &&
              data.status === "fresh" && (
                <p className="as-notice-empty">
                  {data.remote.length ? w.allRead : w.empty}
                </p>
              )}
            {!!data?.history.length && (
              <details className="as-notice-history">
                <summary>{w.history}</summary>
                {data.history.map((n) => (
                  <article className="as-notice-item" key={n.id}>
                    <h4>{n.text[locale].title}</h4>
                    <p>{n.text[locale].summary}</p>
                  </article>
                ))}
              </details>
            )}
            <div className="as-notice-sectionhead">
              <h3>{w.tasks}</h3>
              {jobs?.available && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    showComputations();
                  }}
                >
                  {w.computations}
                </button>
              )}
            </div>
            {!hasLocal && <p className="as-notice-empty">{w.noJobs}</p>}
            {hasLocal && !data?.local.some(show) && !activity.some(show) && (
              <p className="as-notice-empty">{w.allRead}</p>
            )}
            {data?.local.filter(show).map((j) => (
              <article className="as-notice-task" key={j.source + ":" + j.id}>
                <span data-unread={!j.read}>
                  {w[j.source]} · {w[j.status]}
                </span>
                <small>{j.id.slice(-8)}</small>
                {!j.read && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void fetchNotice({
                        op: "markLocalRead",
                        source: j.source,
                        id: j.id,
                        status: j.status,
                      })
                    }
                  >
                    {w.read}
                  </button>
                )}
              </article>
            ))}
            {activity.filter(show).map((j) => (
              <article className="as-notice-task" key={j.id}>
                <span data-unread={!j.read}>
                  {j.kind === "update" && j.status === "succeeded"
                    ? w.downloaded
                    : taskLabel(j, locale)}
                </span>
                {j.kind === "update" ? (
                  <UpdateActions onOpen={() => setOpen(false)} />
                ) : (
                  <small>{j.id.slice(-8)}</small>
                )}
                {!j.read && (
                  <button
                    type="button"
                    disabled={ack}
                    onClick={() => void acknowledge(j.id)}
                  >
                    {w.read}
                  </button>
                )}
              </article>
            ))}
          </div>
          <footer>
            <a
              href={knownUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openKnown}
            >
              {w.known} ↗
            </a>
          </footer>
        </section>
      )}
    </div>
  );
}
