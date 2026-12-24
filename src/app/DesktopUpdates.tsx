import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./desktop-updates.css";

type Host = {
  postMessage(message: string): void;
  addEventListener(name: "message", fn: (event: MessageEvent) => void): void;
  removeEventListener(name: "message", fn: (event: MessageEvent) => void): void;
};
const desktop = window as unknown as {
  riverlineUpdates?: boolean;
  chrome?: { webview?: Host };
};
const host = desktop.riverlineUpdates ? desktop.chrome?.webview : undefined;
let legacyManualCheckUntil = 0;
const tag = /^v\d+\.\d+\.\d+(?:-(?:preview|rc)\.\d+)?$/;
type Offer = {
  version: string;
  kind?: "delta" | "full";
  bytes?: number;
  changes?: string[];
  manual?: boolean;
  seen?: boolean;
};
// Keep notes strictly textual and bounded, including older bridge versions.
export function updateNotes(values: unknown, legacy: unknown): string[] {
  const clean = (value: unknown) => {
    if (typeof value !== "string") return "";
    const text = value.trim();
    if (!text || /[<>\[\]`|\p{Cc}\p{Cf}]/u.test(text) || text.includes("://"))
      return "";
    const chars = [...text];
    return chars.length > 120 ? chars.slice(0, 119).join("") + "…" : text;
  };
  const result: string[] = [];
  if (Array.isArray(values)) {
    for (const item of values.slice(0, 20)) {
      const text = clean(item);
      if (text && !result.includes(text)) result.push(text);
      if (result.length === 5) break;
    }
  }
  const fallback = clean(legacy);
  return result.length ? result : fallback ? [fallback] : [];
}
function decode(message: string): Offer | undefined {
  if (message.startsWith("offer:") && tag.test(message.slice(6)))
    return {
      version: message.slice(6),
      manual: Date.now() < legacyManualCheckUntil,
    };
  if (!message.startsWith("offer2:")) return;
  try {
    const value: unknown = JSON.parse(message.slice(7));
    if (
      !value ||
      typeof value !== "object" ||
      !("version" in value) ||
      typeof value.version !== "string" ||
      !tag.test(value.version)
    )
      return;
    const kind =
      "kind" in value && (value.kind === "delta" || value.kind === "full")
        ? value.kind
        : undefined;
    return {
      version: value.version,
      kind,
      bytes:
        kind &&
        "bytes" in value &&
        typeof value.bytes === "number" &&
        Number.isSafeInteger(value.bytes) &&
        value.bytes > 0
          ? value.bytes
          : undefined,
      changes: updateNotes(
        "changes" in value ? value.changes : undefined,
        "notes" in value ? value.notes : undefined,
      ),
      seen: "seen" in value && value.seen === true,
      manual: "manual" in value && value.manual === true,
    };
  } catch {
    return;
  }
}

export function UpdateActions() {
  if (!host) return null;
  return (
    <>
      <button
        onClick={() => {
          legacyManualCheckUntil = Date.now() + 30_000;
          host.postMessage("check");
        }}
      >
        检查更新
      </button>
      <button onClick={() => host.postMessage("offline")}>自动更新设置</button>
      <button onClick={() => host.postMessage("revert")}>回退版本</button>
    </>
  );
}

function DownloadMark() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v11m-4-4 4 4 4-4M4.5 15v3.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V15" />
    </svg>
  );
}

export function DesktopUpdates() {
  const [offer, setOffer] = useState<Offer>();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const seen = useRef(new Set<string>());
  const entry = useRef<HTMLButtonElement>(null);
  const later = useRef<HTMLButtonElement>(null);
  const manualFocus = useRef(false);
  const restore = useRef<HTMLElement | null>(null);
  const close = () => {
    setOpen(false);
    if (manualFocus.current)
      requestAnimationFrame(() => {
        if (restore.current?.isConnected) restore.current.focus();
        else entry.current?.focus();
      });
    manualFocus.current = false;
  };
  useEffect(() => {
    if (!host) return;
    // An automatic offer should not overlay a task the player has already begun.
    let interacted = false;
    const markActive = () => {
      interacted = true;
    };
    document.addEventListener("pointerdown", markActive, true);
    document.addEventListener("keydown", markActive, true);
    const receive = (event: MessageEvent) => {
      if (typeof event.data !== "string" || !event.data.startsWith("update:"))
        return;
      const message = event.data.slice(7);
      if (message === "clear-offer") {
        setOpen(false);
        setOffer(undefined);
        return;
      }
      if (!message.startsWith("offer")) {
        setStatus(message);
        return;
      }
      const next = decode(message);
      if (!next) return;
      legacyManualCheckUntil = 0;
      setStatus("");
      setOffer(next);
      const idle =
        !interacted &&
        document.visibilityState === "visible" &&
        !document.activeElement?.matches(
          "input, textarea, select, [contenteditable=true]",
        ) &&
        !document.querySelector(
          "[data-solve-active=true], [aria-modal=true], dialog[open]",
        );
      if (
        !next.manual &&
        (!idle || next.seen || seen.current.has(next.version))
      )
        return;
      manualFocus.current = !!next.manual;
      restore.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      seen.current.add(next.version);
      if (message.startsWith("offer2:"))
        host.postMessage("notice-seen:" + next.version);
      setOpen(true);
    };
    host.addEventListener("message", receive);
    // Navigation alone does not guarantee that the editor mounted.
    const report = () => {
      if (!document.querySelector(".study-editor.input-design [role=tabpanel]"))
        return;
      observer.disconnect();
      host.postMessage("riverline-ready");
    };
    const observer = new MutationObserver(report);
    observer.observe(document.body, { subtree: true, childList: true });
    report();
    return () => {
      observer.disconnect();
      host.removeEventListener("message", receive);
      document.removeEventListener("pointerdown", markActive, true);
      document.removeEventListener("keydown", markActive, true);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    if (manualFocus.current) later.current?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open]);
  if (!host || (!status && !offer)) return null;
  return createPortal(
    <div className="as-update">
      {open && offer ? (
        <section
          className="as-update-card"
          role="dialog"
          aria-labelledby="as-update-title"
          aria-describedby="as-update-hint"
        >
          <div className="as-update-identity">
            <span className="as-update-mark">
              <DownloadMark />
            </span>
            <span>AskSolver</span>
          </div>
          <h2 id="as-update-title">
            发现新版本 <span>{offer.version}</span>
          </h2>
          {!!offer.changes?.length && (
            <div className="as-update-changelog">
              <h3>本次更新</h3>
              <ul>
                {offer.changes.map((note) => {
                  const match = /^(新增|修复|体验|性能)[：:]\s*(.+)$/.exec(
                    note,
                  );
                  return (
                    <li key={note}>
                      {match ? (
                        <>
                          <b>{match[1]}</b>
                          {match[2]}
                        </>
                      ) : (
                        note
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {!offer.changes?.length && (
            <p className="as-update-no-notes">暂未提供本版更新说明。</p>
          )}
          <p id="as-update-hint">
            现在下载，下次启动时更新。当前工作不会中断。
          </p>
          <div className="as-update-foot">
            <small>
              {offer.bytes
                ? (offer.kind === "delta" ? "增量包" : "完整包") +
                  " · " +
                  (offer.bytes / 1048576).toFixed(2) +
                  " MiB"
                : "下载前可确认大小"}
            </small>
            <div className="as-update-actions">
              <button ref={later} onClick={close}>
                稍后
              </button>
              <button
                className="as-update-install"
                onClick={() => {
                  close();
                  host.postMessage("download");
                }}
              >
                立即更新
              </button>
            </div>
          </div>
        </section>
      ) : (
        <aside className="as-update-entry">
          {offer && (
            <button
              ref={entry}
              onClick={() => {
                manualFocus.current = true;
                restore.current = entry.current;
                seen.current.add(offer.version);
                host.postMessage("notice-seen:" + offer.version);
                setOpen(true);
              }}
            >
              <DownloadMark />
              更新 {offer.version}
            </button>
          )}
          {status && (
            <>
              <span role="status">{status}</span>
              <button aria-label="关闭更新消息" onClick={() => setStatus("")}>
                ×
              </button>
            </>
          )}
        </aside>
      )}
    </div>,
    document.body,
  );
}
