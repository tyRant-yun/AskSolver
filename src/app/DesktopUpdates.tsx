import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useProductLocale } from "../i18n/product-locale";
import {
  desktopIdentity,
  verifyInstallerTicket,
  type DesktopIdentity,
} from "./desktop-ticket";
import "./desktop-updates.css";

const eventName = "asksolver:desktop-update-help";
const installed = String.raw`%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`;
const releases = "https://github.com/tyRant-yun/AskSolver/releases";

export function UpdateActions() {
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
    <button onClick={() => window.dispatchEvent(new Event(eventName))}>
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
  | "shortcut";
type Snapshot = {
  phase: string;
  automatic: boolean;
  rollback: boolean;
  offer?: string;
  tag?: string;
  bytes?: number;
  received?: number;
  pending?: "update" | "rollback";
};
const running = (state?: Snapshot) =>
  !!state && ["checking", "downloading", "canceling"].includes(state.phase);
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
    downloading: en
      ? "Downloading… Keep AskSolver open."
      : "正在下载，请保持应用打开。",
  };
  const mib = (n = 0) => (n / 1048576).toFixed(1);
  return (
    <>
      <label>
        <input
          type="checkbox"
          checked={state.automatic}
          onChange={(e) => send(e.currentTarget.checked ? "enable" : "disable")}
        />
        {en
          ? " Check GitHub Releases at startup"
          : " 启动时自动检查 GitHub Releases"}
      </label>
      <p role="status">
        {state.pending === "update"
          ? en
            ? "Verified. Installs on the next launch."
            : "更新已验证，将在下次启动时安装。"
          : state.pending === "rollback"
            ? en
              ? "Rollback scheduled for the next launch."
              : "将在下次启动时回退。"
            : status[state.phase]}
      </p>
      {state.tag && state.offer && (
        <p>
          {state.tag} · {en ? "Full package" : "完整包"} ·{" "}
          {state.phase === "downloading" ? mib(state.received) + " / " : ""}
          {mib(state.bytes)} MiB
        </p>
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
            {state.offer && (
              <button
                className="as-update-install"
                onClick={() => send("download", state.offer)}
              >
                {en
                  ? "Download and install next launch"
                  : "下载并在下次启动时安装"}
              </button>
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
      if (action !== "auto") setNote("error");
      if (action === "status") setState(undefined);
    }
  }, []);
  useEffect(() => {
    let active = true;
    void desktopIdentity().then((info) => {
      if (!active || !info) return;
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
      sequence.current++;
      window.removeEventListener(eventName, show);
    };
  }, [send]);
  useEffect(() => {
    if (!running(state)) return;
    const timer = window.setTimeout(() => void send("status"), 550);
    return () => window.clearTimeout(timer);
  }, [state, send]);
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
  if (!id || id === dismissed) return null;
  const label = state?.pending
    ? state.pending === "update"
      ? en
        ? "Update ready"
        : "更新已就绪"
      : en
        ? "Rollback scheduled"
        : "已安排回退"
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
