import { useEffect, useRef, useState } from "react";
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

function UpdateDialog({
  identity,
  close,
}: {
  identity: DesktopIdentity;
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
        <div className="as-update-foot">
          <small>
            {en
              ? "Only the ticket is read. No upload."
              : "只读取票据，不上传文件。"}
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
  const [identity, setIdentity] = useState<DesktopIdentity>();
  useEffect(() => {
    const open = () => {
      void desktopIdentity().then(setIdentity);
    };
    window.addEventListener(eventName, open);
    return () => window.removeEventListener(eventName, open);
  }, []);
  return identity ? (
    <UpdateDialog identity={identity} close={() => setIdentity(undefined)} />
  ) : null;
}
