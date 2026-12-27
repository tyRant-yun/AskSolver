import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useProductLocale } from "../i18n/product-locale";
import {
  desktopIdentity,
  verifyInstallerTicket,
  type DesktopIdentity,
} from "./desktop-ticket";
import { mayShowStartupPrompt, startupPromptWindowMs } from "./startup-prompt";
import "./desktop-updates.css";

const eventName = "asksolver:desktop-update-help";
const installed = String.raw`%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`;
const releases = "https://github.com/tyRant-yun/AskSolver/releases";

export function UpdateActions({ onOpen }: { onOpen?: () => void }) {
  const { locale } = useProductLocale();
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let mounted = true;
    void desktopIdentity().then((id) => {
      if (mounted) setEnabled(!!id);
    });
    return () => {
      mounted = false;
    };
  }, []);
  if (!enabled) return null;
  return (
    <button
      type="button"
      onClick={() => {
        onOpen?.();
        window.dispatchEvent(new Event(eventName));
      }}
    >
      {locale === "en" ? "Updates and recovery" : "更新与恢复"}
    </button>
  );
}

type Action =
  | "auto"
  | "status"
  | "enable"
  | "disable"
  | "check"
  | "download"
  | "cancel"
  | "rollback"
  | "unqueue"
  | "shortcut"
  | "preview"
  | "stable"
  | "skip"
  | "unskip"
  | "later"
  | "now"
  | "reset";
type Snapshot = {
  phase: string;
  automatic: boolean;
  preview: boolean;
  previewReady: boolean;
  skipped?: boolean;
  later?: number;
  settingsIssue?: boolean;
  rollback: boolean;
  offer?: string;
  tag?: string;
  bytes?: number;
  delta?: boolean;
  fallback?: boolean;
  fullBytes?: number;
  rebuilt?: number;
  need?: number;
  available?: number;
  received?: number;
  pending?: "update" | "rollback";
};
const running = (state?: Snapshot) =>
  !!state &&
  ["checking", "waiting", "downloading", "rebuilding", "canceling"].includes(
    state.phase,
  );
type Send = (action: Action, offer?: string) => void;
function Controls({
  state,
  send,
  note,
}: {
  state: Snapshot;
  send: Send;
  note: string;
}) {
  const en = useProductLocale().locale === "en";
  const busy = running(state);
  const locked = busy || !!state.pending;
  const resumeTime =
    state.later &&
    new Date(state.later).toLocaleString(en ? "en" : "zh-CN", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  const status: Record<string, string> = {
    checking: en ? "Checking GitHub Releases…" : "正在检查 GitHub Releases…",
    available: en ? "A signed update is available." : "发现已签名的更新。",
    current: en ? "No newer eligible version." : "暂无适用的新版本。",
    canceled: en
      ? "Canceled. Your current version is unchanged."
      : "已取消，当前版本未变。",
    canceling: en ? "Canceling…" : "正在取消…",
    offline: en
      ? "Cannot reach the release service. Retry when online."
      : "无法连接发布服务，请联网后重试。",
    invalid: en
      ? "Update verification failed. The current version is unchanged."
      : "更新校验失败，当前版本未变。",
    storage: en
      ? "Cannot save the update. Check free space and retry."
      : "更新未能保存，请检查磁盘空间后重试。",
    waiting: en
      ? "Waiting for local resources. You can keep working."
      : "等待本机资源，可继续使用工作台。",
    rebuilding: en
      ? "Rebuilding and verifying the signed package…"
      : "正在利用本机文件还原并核对完整包…",
    resources: en
      ? "Local resources are in use. Check Activity and retry."
      : "本机资源不足，请查看任务与内存后重试。",
    space: en
      ? "Not enough free space on the installation drive."
      : "安装盘可用空间不足。",
    downloading: en
      ? "Downloading… Keep AskSolver open."
      : "正在下载，请保持应用打开。",
  };
  const mib = (n = 0) =>
    n > 0 && n < 104858 ? "<0.1" : (n / 1048576).toFixed(1);
  return (
    <>
      <label>
        <input
          type="checkbox"
          checked={state.automatic && !state.settingsIssue}
          disabled={state.settingsIssue}
          onChange={(e) => send(e.currentTarget.checked ? "enable" : "disable")}
        />
        {en
          ? " Check GitHub Releases at startup"
          : " 启动时自动检查 GitHub Releases"}
      </label>
      {state.settingsIssue ? (
        <div role="alert">
          <p>
            {en
              ? "Update preferences are unreadable. Automatic checks have paused. Resetting keeps the damaged file."
              : "更新偏好无法读取，已暂停自动检查。重置会保留损坏的文件。"}
          </p>
          <button disabled={locked} onClick={() => send("reset")}>
            {en ? "Reset to stable" : "重置为稳定版"}
          </button>
        </div>
      ) : (
        <>
          <label className="as-update-channel">
            {en ? "Channel" : "更新通道"}
            <select
              value={state.preview ? "preview" : "stable"}
              disabled={locked || !state.previewReady}
              onChange={(e) =>
                send(e.currentTarget.value === "preview" ? "preview" : "stable")
              }
            >
              <option value="stable">{en ? "Stable" : "稳定版"}</option>
              <option value="preview">
                {en ? "Stable and preview" : "稳定版和预览版"}
              </option>
            </select>
          </label>
          {!state.previewReady ? (
            <p>
              {en
                ? "Preview requires a compatible launcher. Close the app and open the complete signed installer for the current or a newer stable version."
                : "启用预览版需要兼容的启动器。请关闭应用，直接打开当前或更新稳定版的已签名完整安装包。"}
            </p>
          ) : (
            state.preview && (
              <p>
                {en
                  ? "Preview builds may be less reliable. Switching back to Stable keeps this version until a newer stable release is available."
                  : "预览版可能不稳定。切回稳定版通道后，当前安装会保留到有更新的稳定版为止。"}
              </p>
            )
          )}
          {resumeTime && (
            <div role="status">
              {en
                ? `Reminders paused until ${resumeTime}.`
                : `已推迟提醒至 ${resumeTime}。`}
              <button disabled={locked} onClick={() => send("now")}>
                {en ? "Resume reminders" : "恢复提醒"}
              </button>
            </div>
          )}
        </>
      )}
      <p role="status">
        {state.pending === "update"
          ? en
            ? "Verified. Installs on the next launch."
            : "更新已验证，将在下次启动时安装。"
          : state.pending === "rollback"
            ? en
              ? "Rollback scheduled for the next launch."
              : "将在下次启动时回退。"
            : state.skipped && !busy
              ? en
                ? "Reminders for this version are off."
                : "已跳过这个版本的提醒。"
              : status[state.phase]}
      </p>
      {state.phase === "space" && (
        <p>
          {en ? "Required" : "需要"} {mib(state.need)} MiB ·{" "}
          {en ? "Available" : "可用"} {mib(state.available)} MiB
        </p>
      )}
      {state.tag && state.offer && (
        <p>
          {state.tag} ·{" "}
          {state.delta
            ? en
              ? "File delta"
              : "文件增量"
            : en
              ? "Full package"
              : "完整包"}{" "}
          ·{" "}
          {state.received || state.phase === "downloading"
            ? mib(state.received) + " / "
            : ""}
          {mib(state.bytes)} MiB
        </p>
      )}
      {state.offer && state.delta && (
        <p>
          {en
            ? `If local files cannot be reused, the full ${mib(state.fullBytes)} MiB package will download automatically.`
            : `本机文件无法复用时会自动下载完整包（${mib(state.fullBytes)} MiB）。`}
        </p>
      )}
      {state.offer && state.fallback && (
        <p>
          {en
            ? "The delta could not be used. Switched to the signed full package."
            : "增量不可用，已转为下载已签名的完整包。"}
        </p>
      )}
      {state.phase === "rebuilding" && (
        <progress
          style={{ width: "100%" }}
          max={state.fullBytes}
          value={state.rebuilt ?? 0}
          aria-label={en ? "Rebuilt bytes" : "已还原字节"}
        />
      )}
      {state.phase === "downloading" && (
        <progress
          style={{ width: "100%" }}
          max={state.bytes}
          value={state.received ?? 0}
          aria-label={en ? "Downloaded bytes" : "已下载字节"}
        />
      )}
      <div className="as-update-actions" style={{ flexWrap: "wrap" }}>
        {busy ? (
          <button
            disabled={state.phase === "canceling"}
            onClick={() => send("cancel")}
          >
            {en ? "Cancel" : "取消"}
          </button>
        ) : state.pending ? (
          <button onClick={() => send("unqueue")}>
            {en ? "Undo scheduled change" : "撤销安排"}
          </button>
        ) : (
          <>
            <button onClick={() => send("check")}>
              {en ? "Check now" : "检查更新"}
            </button>
            {state.offer && !state.skipped && (
              <button
                className="as-update-install"
                onClick={() => send("download", state.offer)}
              >
                {state.received && state.received === state.bytes
                  ? en
                    ? "Verify and install next launch"
                    : "校验并在下次启动时安装"
                  : state.received
                    ? en
                      ? "Resume and install next launch"
                      : "继续下载并在下次启动时安装"
                    : en
                      ? "Download and install next launch"
                      : "下载并在下次启动时安装"}
              </button>
            )}
            {state.offer && !state.settingsIssue && (
              <>
                <button
                  onClick={() =>
                    send(state.skipped ? "unskip" : "skip", state.offer)
                  }
                >
                  {state.skipped
                    ? en
                      ? "Undo skip"
                      : "取消跳过"
                    : en
                      ? "Skip this version"
                      : "跳过此版本"}
                </button>
                {!state.skipped && !state.later && (
                  <button onClick={() => send("later", state.offer)}>
                    {en ? "Remind me in 24 hours" : "24 小时后提醒"}
                  </button>
                )}
              </>
            )}
            {state.rollback && (
              <button onClick={() => send("rollback")}>
                {en ? "Roll back next launch" : "下次启动回退"}
              </button>
            )}
          </>
        )}
      </div>
      <p>
        {en
          ? "Your work continues while downloading. No workspace files are sent."
          : "下载期间可以继续工作，不会上传工作区文件。"}
      </p>
      <button onClick={() => send("shortcut")}>
        {en ? "Create desktop shortcut" : "创建桌面快捷方式"}
      </button>
      {note && <p role="status">{note}</p>}
    </>
  );
}

function UpdateDialog({
  state,
  send,
  note,
  identity,
  close,
}: {
  identity: DesktopIdentity;
  state?: Snapshot;
  send: Send;
  note: string;
  close(): void;
}) {
  const { locale } = useProductLocale();
  const en = locale === "en";
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const [result, setResult] = useState<
    Awaited<ReturnType<typeof verifyInstallerTicket>> | "error" | "reading"
  >();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      request.current++;
      element.close();
    };
  }, []);
  async function inspect(file: File) {
    const seq = ++request.current;
    setResult("reading");
    try {
      const reply = await verifyInstallerTicket(identity, file);
      if (seq === request.current) setResult(reply);
    } catch {
      if (seq === request.current) setResult("error");
    }
  }
  return createPortal(
    <div className="as-update">
      <dialog
        className="as-update-card"
        style={{ margin: 0 }}
        ref={dialog}
        aria-labelledby="desktop-release-title"
        onCancel={close}
      >
        <div className="as-update-identity">AskSolver · {identity.tag}</div>
        <h2 id="desktop-release-title">
          {en ? "Updates and recovery" : "更新与恢复"}
        </h2>
        {state ? (
          <Controls state={state} send={send} note={note} />
        ) : (
          note && <p role="status">{note}</p>
        )}
        <details style={{ marginTop: 12 }} open={!state}>
          <summary>
            {en ? "Offline update and recovery" : "离线更新与恢复"}
          </summary>
          <p>
            {en
              ? "Get the Windows EXE and its installers.ticket from the same official release. Save your work and close AskSolver. Drag the new EXE onto the installed AskSolver.exe to verify and install it."
              : "从同一次正式发布下载 Windows EXE 和 installers.ticket。保存工作并关闭应用，再把新版 EXE 拖到已安装的 AskSolver.exe 上，启动器会先验签再安装。"}
          </p>
          <p>
            <code>{releases}</code>
          </p>
          <label>
            {en ? "Check installer ticket locally" : "在本机核对安装包票据"}
            <input
              type="file"
              accept=".ticket"
              style={{ display: "block", maxWidth: "100%" }}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void inspect(file);
              }}
            />
          </label>
          <div role="status">
            {result === "reading" && (
              <p>{en ? "Checking signature…" : "正在核对签名…"}</p>
            )}
            {result === "error" && (
              <p>
                {en
                  ? "Cannot verify this installer ticket. Do not run the download."
                  : "无法确认安装包票据，请勿运行下载的文件。"}
              </p>
            )}
            {result && typeof result === "object" && (
              <>
                <p>
                  {result.preview && (en ? "Preview · " : "预览版 · ")}
                  {result.name} · {(result.bytes / 1048576).toFixed(1)} MiB
                </p>
                <p>
                  {result.newer
                    ? en
                      ? "Signed ticket. The installed launcher will also check the EXE."
                      : "票据签名有效。已安装的启动器还会核对 EXE。"
                    : en
                      ? "Signed ticket for the same or an earlier release."
                      : "票据签名有效，版本相同或更早。"}
                </p>
                <p>
                  <code>{result.hash}</code>
                </p>
              </>
            )}
          </div>
          <p>
            {en
              ? "Installed launcher for reopening or updating"
              : "重开和更新使用此启动器"}
          </p>
          <p>
            <code>{installed}</code>
          </p>
          <p>
            {en
              ? "To return to a previously confirmed version, close the app and use Win + R. Your data stays in place."
              : "如有已确认的上一版本，可关闭应用，用 Win + R 运行以下命令回退。数据留在原目录。"}
          </p>
          <p>
            <code>"{installed}" --rollback</code>
          </p>
        </details>
        <div className="as-update-foot">
          <small>
            {en
              ? "Local ticket checks stay on this device."
              : "本地票据不会上传。"}
          </small>
          <button className="as-update-install" onClick={close}>
            {en ? "Close" : "关闭"}
          </button>
        </div>
      </dialog>
    </div>,
    document.body,
  );
}

export function DesktopUpdates() {
  const { locale } = useProductLocale();
  const en = locale === "en";
  const [identity, setIdentity] = useState<DesktopIdentity>();
  const [state, setState] = useState<Snapshot>();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState("");
  const sequence = useRef(0);
  const startupDeadline = useRef(Date.now() + startupPromptWindowMs);
  const prompted = useRef(new Set<string>());
  const send = useCallback(async (action: Action, offer?: string) => {
    const id = ++sequence.current;
    if (action !== "status") setNote("");
    try {
      const res = await fetch("/_host/updates", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, offer }),
        signal: AbortSignal.timeout(5000),
      });
      if (id !== sequence.current) return;
      if (!res.ok) {
        if (action === "shortcut" && res.status === 409) {
          setNote("exists");
          return;
        }
        throw Error("bridge unavailable");
      }
      const data: Snapshot = await res.json();
      if (id !== sequence.current) return;
      setState(data);
      if (action === "shortcut") setNote("created");
    } catch {
      if (id !== sequence.current) return;
      if (action === "auto" || action === "status") delete document.documentElement.dataset.startupUpdate;
      if (action !== "auto") setNote("error");
      if (action === "status") setState(undefined);
    }
  }, []);
  useEffect(() => {
    let active = true;
    document.documentElement.dataset.startupUpdate = "waiting";
    void desktopIdentity().then((info) => {
      if (!active) return;
      if (!info) {
        delete document.documentElement.dataset.startupUpdate;
        return;
      }
      setIdentity(info);
      void send("auto");
    });
    const show = () => {
      setOpen(true);
      void send("status");
    };
    window.addEventListener(eventName, show);
    return () => {
      active = false;
      delete document.documentElement.dataset.startupUpdate;
      sequence.current++;
      window.removeEventListener(eventName, show);
    };
  }, [send]);
  useEffect(() => {
    if (!running(state)) return;
    const timer = window.setTimeout(() => void send("status"), 550);
    return () => window.clearTimeout(timer);
  }, [state, send]);
  useEffect(() => {
    if (!state?.later || running(state) || state.pending) return;
    const timer = window.setTimeout(
      () => void send("auto"),
      Math.max(100, state.later - Date.now() + 100),
    );
    return () => window.clearTimeout(timer);
  }, [state, send]);
  useEffect(() => {
    if (!identity || !state) return;
    if (state.phase === "checking") return;
    if (state.phase !== "available" || !state.offer ||
      state.pending || state.skipped || state.later || !state.automatic ||
      state.settingsIssue) {
      delete document.documentElement.dataset.startupUpdate;
      return;
    }
    const offer = state.offer;
    let timer: number | undefined;
    const tick = () => {
      if (open) prompted.current.add(offer);
      if (prompted.current.has(offer) || Date.now() >= startupDeadline.current) {
        delete document.documentElement.dataset.startupUpdate;
        return;
      }
      if (mayShowStartupPrompt("update")) {
        prompted.current.add(offer);
        delete document.documentElement.dataset.startupUpdate;
        setOpen(true);
        return;
      }
      timer = window.setTimeout(tick, 400);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [identity, state, open]);
  if (!identity) return null;
  const message =
    note === "exists"
      ? en
        ? "An existing shortcut was left unchanged."
        : "已有同名快捷方式，未覆盖。"
      : note === "created"
        ? en
          ? "Desktop shortcut created."
          : "已创建桌面快捷方式。"
        : note === "error"
          ? en
            ? "Could not complete the action. Reopen this panel or use offline update."
            : "操作未完成，请重新打开面板或使用离线更新。"
          : "";
  const id = state?.pending || state?.offer;
  if (open)
    return (
      <UpdateDialog
        identity={identity}
        state={state}
        note={message}
        send={send}
        close={() => setOpen(false)}
      />
    );
  if (
    !id ||
    id === dismissed ||
    (!state?.pending && !running(state) && (state?.skipped || state?.later))
  )
    return null;
  const label = state?.pending
    ? state.pending === "update"
      ? en
        ? "Update ready"
        : "更新已就绪"
      : en
        ? "Rollback scheduled"
        : "已安排回退"
    : state?.phase === "rebuilding"
      ? en
        ? "Verifying update"
        : "正在核对更新"
      : state?.phase === "downloading"
        ? en
          ? "Downloading"
          : "正在下载"
        : (en ? "Update" : "更新") + " " + state?.tag;
  return createPortal(
    <div className="as-update">
      <aside className="as-update-entry">
        <button onClick={() => setOpen(true)}>{label}</button>
        <button
          aria-label={en ? "Later" : "稍后"}
          onClick={() => setDismissed(id)}
        >
          ×
        </button>
      </aside>
    </div>,
    document.body,
  );
}
