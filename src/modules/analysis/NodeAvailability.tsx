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
import type { ResidentKey } from "./gpu-adapter";
import { ObservedFocus, PublishFocusIssue } from "./research-focus";
import {
  existingReduced,
  focusReasons,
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

// Name retained for callers: legacy raw RLP is now read/export only. We may
// reopen a previously authenticated linked study, never generate a new valued archive.
export function ConvertPolicy({
  source,
  position,
  onWriting,
}: {
  source: ResidentKey;
  position: SourcePosition;
  onWriting: (value: boolean) => void;
  managedOnly?: boolean;
}) {
  const { locale } = useProductLocale(),
    en = locale === "en";
  const [root, setRoot] = useState<string>();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const live = useRef(true),
    lock = useRef(false),
    navigating = useRef<AbortController | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      navigating.current?.abort();
    };
  }, []);
  async function open() {
    if (lock.current) return;
    lock.current = true;
    onWriting(true);
    setBusy(true);
    setMessage("");
    try {
      const book = await call("list");
      if (!live.current) return;
      const study = existingReduced(book,source.manifest,"standard") ??
        existingReduced(book,source.manifest,"compact");
      if(!study){setMessage(en?"No linked study is registered. Open another supported study from the library; the legacy source is retained.":"没有已登记的关联研究。请从研究库打开受支持的研究，历史策略源仍保留。");return;}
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
              ? "The registered study exists, but the original node could not be verified. No other node was substituted."
              : "关联研究已登记，但原节点未能核对，没有替换为其他节点。",
          );
        }
      }
    } catch (e) {
      if (live.current)
        setMessage(
          e instanceof Error
            ? e.message
            : en
              ? "Open failed. The source was retained."
              : "打开失败，原始策略保留。",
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
      <p>{en?"Legacy conversion is retired; you can reopen a previously registered linked study without creating a new archive.":"旧值档转存已退役，只能重开已登记的关联研究，不会创建新存档。"}</p>
      <button type="button" disabled={busy||!!root} onClick={()=>void open()}>{busy?(en?"Opening…":"正在打开…"):(en?"Open existing linked study":"打开已关联的研究")}</button>
      {root && (
        <a href={url(root)}>
          {en
            ? "Open verified study root instead"
            : "改为从已登记研究的根节点打开"}
        </a>
      )}
      <p role="status">{message}</p>
    </div>
  );
}
