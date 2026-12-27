import { useCallback, useEffect, useRef, useState } from "react";
import {
  recentPath,
  recentResponse,
  type RecentCommand,
  type RecentResponse,
} from "../../contracts/desktop-workspace";
import { useProductLocale } from "../i18n/product-locale";
import { url } from "../modules/analysis/study-file-info";

async function send(command: RecentCommand, signal: AbortSignal) {
  const session = await fetch("/api/analysis/session", {
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!session.ok) throw Error();
  const { token, desktopComputeJobs } = await session.json();
  if (!desktopComputeJobs || typeof token !== "string" || !token) throw Error();
  const r = await fetch(recentPath, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Riverline-Session": token,
    },
    body: JSON.stringify(command),
  });
  if (r.status === 403) return "restricted" as const;
  if (!r.ok) throw Error();
  return recentResponse.parse(await r.json());
}

export function RecentStudies({ beforeOpen }: { beforeOpen: () => void }) {
  const { locale } = useProductLocale(),
    zh = locale === "zh-CN";
  const root = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | undefined>(undefined);
  const [state, setState] = useState<
    RecentResponse | "busy" | "failed" | "restricted" | "closed"
  >("busy");
  const request = useCallback((command: RecentCommand) => {
    active.current?.abort();
    const ctrl = (active.current = new AbortController());
    setState("busy");
    void send(
      command,
      AbortSignal.any([ctrl.signal, AbortSignal.timeout(6000)]),
    )
      .then((next) => {
        if (!ctrl.signal.aborted) setState(next);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setState("failed");
      });
  }, []);
  useEffect(() => {
    request({ op: "list" });
    // Do not leave a previously authorized list visible when play resumes.
    function clear(e: Event) {
      // Native accessibility can refocus a tab just before invoking the
      // shortcut. It is still within the same authorized panel.
      const panel = root.current?.closest(".as-compute-panel");
      if (e.target instanceof Node && panel?.contains(e.target)) return;
      if (e.type === "visibilitychange" && !document.hidden) return;
      active.current?.abort();
      setState("closed");
    }
    document.addEventListener("pointerdown", clear, true);
    document.addEventListener("focusin", clear, true);
    document.addEventListener("visibilitychange", clear);
    return () => {
      active.current?.abort();
      document.removeEventListener("pointerdown", clear, true);
      document.removeEventListener("focusin", clear, true);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [request]);
  const data = typeof state === "object" ? state : undefined;
  return (
    <div className="as-compute-items as-activity-view" ref={root}>
      {state === "busy" ? (
        <p role="status">
          {zh ? "正在读取最近研究…" : "Loading recent studies…"}
        </p>
      ) : (
        <>
          {state === "restricted" ? (
            <p role="status">
              {zh
                ? "请先完成当前作答。"
                : "Finish your current decision first."}
            </p>
          ) : state === "failed" || data?.mode === "offline" ? (
            <p role="alert">
              {zh
                ? "无法更新最近研究。请检查工作区后再试。"
                : "Recent studies are unavailable. Check the workspace and retry."}
            </p>
          ) : state === "closed" ? (
            <p>{zh ? "最近研究已隐藏。" : "Recent studies hidden."}</p>
          ) : (
            <>
              {data?.mode === "backup" && (
                <p role="status">
                  {zh
                    ? "工作区只读。以下记录来自上次备份。"
                    : "Read-only workspace. Showing the last backup."}
                </p>
              )}
              {!data?.entries.length ? (
                <p>
                  {zh
                    ? "还没有可重开的研究。"
                    : "No recent studies are available."}
                </p>
              ) : (
                <p>
                  {zh
                    ? "从列表移除会保留研究档。"
                    : "Removing a shortcut keeps the study file."}
                </p>
              )}
              {data?.entries.map((row) => (
                <article key={row.digest} className="as-compute-item">
                  <strong>{row.title}</strong>
                  <small>
                    {new Date(row.at).toLocaleString(locale)} ·{" "}
                    {row.digest.slice(0, 10)}
                  </small>
                  <div className="as-compute-actions">
                    <button
                      type="button"
                      onClick={() => {
                        beforeOpen();
                        location.assign(url(row.digest));
                      }}
                    >
                      {zh ? "打开研究" : "Open study"}
                    </button>
                    {data.mode === "ready" && (
                      <button
                        type="button"
                        onClick={() =>
                          request({ op: "forget", digest: row.digest })
                        }
                      >
                        {zh ? "从列表移除" : "Remove shortcut"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </>
          )}
          <div className="as-compute-actions">
            <button type="button" onClick={() => request({ op: "list" })}>
              {zh ? "刷新列表" : "Refresh list"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
