import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useProductLocale } from "../../i18n/product-locale";
import { Dialog } from "../../shared/ui";
import { call } from "./compact-api";
import { connectAnalysis } from "./client";
import { residentRequest, type ResidentKey } from "./gpu-adapter";
import { ObservedFocus, PublishFocusIssue } from "./research-focus";
import {
  existingReduced,
  focusReasons,
  registeredStudy,
  type ArchiveMode,
  type FocusIssue,
} from "./node-availability";
import { readArchive } from "./archive-query";
import {
  locateArchiveNode,
  type SourcePosition,
} from "./resident-archive-route";
import { url } from "./study-file-info";

export function NodeAvailability({
  issue,
  source,
  position,
}: {
  issue: FocusIssue;
  source?: ResidentKey;
  position?: SourcePosition;
}) {
  const { locale } = useProductLocale(),
    en = locale === "en";
  const focus = useContext(ObservedFocus),
    publish = useContext(PublishFocusIssue);
  useLayoutEffect(() => {
    publish(issue);
    return () => publish("choose");
  }, [publish, issue]);
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const reason = focusReasons[issue][en ? 1 : 0];
  const state = focus
    ? en
      ? "AI · Node connected"
      : "AI · 节点已绑定"
    : en
      ? "AI · No node"
      : "AI · 节点未绑定";
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        title={
          focus ? (en ? "Built-in AI context" : "内置 AI 节点信息") : reason
        }
        onClick={() => setOpen(true)}
      >
        {state}
      </button>
      {open && (
        <Dialog
          title={en ? "Built-in AI · Current node" : "内置 AI · 当前节点"}
          onClose={() => {
            if (!writing) setOpen(false);
          }}
        >
          <section className="resident-tools">
            <strong>{state}</strong>
            <p>
              {focus
                ? [
                    focus.seat ? "IP" : "OOP",
                    focus.path.length
                      ? focus.path.join(" → ")
                      : en
                        ? "Root"
                        : "根节点",
                    focus.hand,
                    focus.combo,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : reason}
            </p>
            <small>
              {en
                ? "External MCP access is separate. Leave it off unless connecting another client."
                : "外部 MCP 只用于连接其他客户端。使用内置 AI 不用开启。"}
            </small>
            {!focus && source && position && issue === "raw" && (
              <ConvertPolicy
                key={source.id + source.manifest}
                source={source}
                position={position}
                onWriting={setWriting}
              />
            )}
          </section>
        </Dialog>
      )}
    </>
  );
}

// Conversion is explicit because it creates a new, independently registered study on disk.
export function ConvertPolicy({
  source,
  position,
  onWriting,
  managedOnly = false,
}: {
  source: ResidentKey;
  position: SourcePosition;
  onWriting: (value: boolean) => void;
  managedOnly?: boolean;
}) {
  const { locale } = useProductLocale(),
    en = locale === "en";
  const [mode, setMode] = useState<ArchiveMode>("standard");
  const [caps, setCaps] = useState<{ full: boolean; reduced: boolean }>();
  const can = mode === "full" ? caps?.full : caps?.reduced;
  const [root, setRoot] = useState<string>();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const live = useRef(true),
    lock = useRef(false),
    navigating = useRef<AbortController | null>(null);
  useEffect(() => {
    live.current = true;
    let active = true;
    void connectAnalysis().then(
      (x) => {
        if (active) {
          setCaps({
            full: x.residentDirectFull === true,
            reduced: x.residentReducedSave === true,
          });
          if (!managedOnly && !x.residentReducedSave && x.residentDirectFull)
            setMode("full");
        }
      },
      () => {
        if (active) setCaps({ full: false, reduced: false });
      },
    );
    return () => {
      active = false;
      live.current = false;
      navigating.current?.abort();
    };
  }, [managedOnly]);
  async function open() {
    if (!can || lock.current) return;
    lock.current = true;
    onWriting(true);
    setBusy(true);
    setMessage("");
    try {
      const book = await call("list");
      if (!live.current) return;
      const cached = existingReduced(book, source.manifest, mode);
      const study =
        cached ??
        registeredStudy(
          await residentRequest(
            {
              ...source,
              op: "archive",
              ...(mode === "full" ? {} : { storageMode: mode }),
            },
            (progress) => {
              if (live.current)
                setMessage(
                  progress.rounds === progress.limit
                    ? en
                      ? "Verifying and registering…"
                      : "正在校验并登记…"
                    : (en ? "Writing archive: " : "正在写入：") +
                        progress.rounds +
                        " / " +
                        progress.limit,
                );
            },
          ),
        );
      if (!live.current) return;
      const ctrl = new AbortController();
      navigating.current = ctrl;
      try {
        const path = await locateArchiveNode(study, position, (p) =>
          readArchive(
            { study: "study-" + study, profile: "solutions", path: p },
            ctrl.signal,
          ),
        );
        if (live.current)
          window.location.assign(
            url(study) +
              "&offlinePath=" +
              encodeURIComponent(path) +
              "&offlineSeat=" +
              position.seat,
          );
      } catch {
        if (live.current) {
          setRoot(study);
          setMessage(
            en
              ? "Study saved, but the original node could not be verified. No other node was substituted."
              : "研究档已保存，但原节点未能核对，没有替换为其他节点。",
          );
        }
      }
    } catch (e) {
      if (live.current)
        setMessage(
          e instanceof Error
            ? e.message
            : en
              ? "Conversion failed. The source was retained."
              : "转存失败，原始策略保留。",
        );
    } finally {
      lock.current = false;
      if (live.current) {
        setBusy(false);
        onWriting(false);
      }
    }
  }
  return (
    <div>
      <label>
        {en ? "Study format " : "研究档格式 "}
        <select
          value={mode}
          disabled={busy}
          onChange={(e) => {
            setMode(e.target.value as ArchiveMode);
            setRoot(undefined);
            setMessage("");
          }}
        >
          <option value="standard" disabled={!caps?.reduced}>
            {en ? "Standard" : "标准"}
          </option>
          <option value="compact" disabled={!caps?.reduced}>
            {en ? "Compact" : "精简"}
          </option>
          {!managedOnly && (
            <option value="full" disabled={!caps?.full}>
              {en ? "Full" : "完整 Full"}
            </option>
          )}
        </select>
      </label>
      <p>
        {en
          ? "Keeps the source; no retraining. Reopens the same verified board and action line. Full may require several GiB."
          : "保留原始策略，不重新求解。核对后回到相同牌面和行动线。Full 可能额外占用数 GiB。"}
      </p>
      <button
        type="button"
        disabled={!can || busy || !!root}
        onClick={() => void open()}
      >
        {busy
          ? en
            ? "Converting…"
            : "转存中…"
          : en
            ? "Convert and open study"
            : "转存并打开研究档"}
      </button>
      {root && (
        <a href={url(root)}>
          {en
            ? "Open verified study root instead"
            : "改为从已登记研究的根节点打开"}
        </a>
      )}
      <p role="status">
        {message ||
          (can === false
            ? en
              ? "This installation has no archive converter; open an existing study from the library."
              : "本机未提供转存组件，请从研究库打开已有研究档。"
            : "")}
      </p>
    </div>
  );
}
