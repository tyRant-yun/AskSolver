import {useProductLocale} from "../../i18n/product-locale";
import { createPortal } from "react-dom";
import {
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { z } from "zod";
import { connectAnalysis } from "./client";
import type { FocusIssue } from "./node-availability";
import { PublishFocusIssue, ObservedFocus, PublishFocus, type Focus } from "./research-focus";
import { ResearchBubble } from "./ResearchBubble";
import { ArchiveWorkspace } from "./ArchiveWorkspace";
import { useLocation } from "react-router-dom";
import type { Display } from "./agent-client";
import {VisibleArchive, previousPresentationValues, matchesProofFocus,type ActualPresentation,type Presentation} from "./presentation";
import s from "./RealAnalysisPage.module.css";

const reply = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), lease: z.string().uuid().optional() }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

export function ResearchFrame({ children }: { children: ReactNode }) {
  const {locale}=useProductLocale();
  const route = useLocation();
  const [originalIssue, setOriginalIssue] = useState<FocusIssue>("choose");
  const [shownIssue, setShownIssue] = useState<FocusIssue>("choose");
  const [original, set] = useState<Focus | null>(null);
  const [shown, setShown] = useState<Focus | null>(null);
  const [screen, show] = useState<Presentation>();
  const focus = screen ? shown : original;
  const [sharing, share] = useState(false);
  const [notice, say] = useState("");
  const current = useRef(focus);
  const visibleArchive = useRef<Presentation["previousValues"]>(undefined);
  const lastRendered=useRef<{id:string;actual:ActualPresentation}|null>(null);
  const [,bumpProof]=useState(0);
  function clearProof(id?:string){
    if(lastRendered.current&&(!id||lastRendered.current.id===id)){lastRendered.current=null;bumpProof(v=>v+1);}
  }
  useLayoutEffect(() => {
    current.current = focus;
    if(lastRendered.current&&!matchesProofFocus(focus,lastRendered.current.actual))clearProof();
  }, [focus]);
  useEffect(() => {
    if (!sharing) return;
    let closed = false,
      lease: string | undefined,
      token: string | undefined,
      timer: number | undefined;
    async function post(body: unknown, leaving = false) {
      const response = await fetch("/api/research/context", {
        method: "POST",
        headers: {
          "x-riverline-session": token ?? "",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        keepalive: leaving,
        signal: AbortSignal.timeout(3200),
      });
      return reply.parse(await response.json());
    }
    function stop() {
      if (!lease) return;
      void post({ action: "stop", lease }, true).catch(() =>
        console.warn("共享会话将在心跳过期时结束。"),
      );
      lease = undefined;
    }
    function close() {
      closed = true;
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", close);
      stop();
    }
    async function run() {
      try {
        token ??= (await connectAnalysis()).token;
        if (closed) return;
        const result = await post(
          lease
            ? { action: "update", lease, focus: current.current }
            : { action: "start" },
        );
        if (result.ok && result.lease) lease = result.lease;
        if (closed) {
          stop();
          return;
        }
        if (!result.ok) {
          share(false);
          say(result.message);
          return;
        }
        if (!lease) throw Error();
        say("已连接本机 Agent 接口，仅共享当前研究选择。");
        timer = window.setTimeout(run, result.lease ? 0 : 240);
      } catch {
        if (!closed) {
          share(false);
          say("共享失败，请检查桌面连接和 AI 接入权限。");
        }
      }
    }
    window.addEventListener("pagehide", close);
    void run();
    return close;
  }, [sharing]);
  // Keep the player's own editor / archive mounted, including unsaved inputs.
  // The embedded view is local to this tab, independent of external grants.
  const pending = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    show(undefined);clearProof();
    return () => pending.current?.();
  }, [route.key]);
  const display: Display = {
    current: () => current.current,
    renderedProof: id=>{
      const r=lastRendered.current;
      return r?.id===id&&matchesProofFocus(current.current,r.actual)?r.actual:null;
    },
    show(command, signal) {
      return new Promise((resolve) => {
        if (signal.aborted || pending.current) {
          resolve(null);
          return;
        }
        clearProof();
        const retained: Presentation = {
          ...command,
          previousValues: previousPresentationValues(visibleArchive.current, current.current, command),
          invalidateProof: () => clearProof(command.id),
        };
        const fail = () => finish("failed");
        const timer = window.setTimeout(fail, 15500);
        function finish(status: "shown" | "failed",proof?:ActualPresentation) {
          if (pending.current !== fail) return;
          pending.current = null;
          clearTimeout(timer);
          signal.removeEventListener("abort", fail);
          const f=status==="shown"?current.current:null;
          const proven=!!proof&&!!command.proofTarget&&JSON.stringify(proof)===JSON.stringify(command.proofTarget)&&matchesProofFocus(f,proof);
          const actual=command.proofTarget&&!proven?null:f;
          if(proven&&actual&&proof)lastRendered.current={id:command.id,actual:proof};
          show(actual ? retained : undefined);
          resolve(actual);
        }
        pending.current = fail;
        signal.addEventListener("abort", fail, { once: true });
        setShown(null);
        show({ ...retained, finish });
      });
    },
  };
  return (
    <>
      <PublishFocusIssue.Provider value={setOriginalIssue}><ObservedFocus.Provider value={original}><PublishFocus.Provider value={set}>
        <VisibleArchive.Provider value={screen ? null : visibleArchive}>
          <div style={{ display: screen ? "none" : "contents" }}>{children}</div>
        </VisibleArchive.Provider>
      </PublishFocus.Provider></ObservedFocus.Provider></PublishFocusIssue.Provider>
      {screen && (
        <PublishFocusIssue.Provider value={setShownIssue}><ObservedFocus.Provider value={shown}><PublishFocus.Provider value={setShown}>
          <VisibleArchive.Provider value={visibleArchive}>
          <ArchiveWorkspace
            workspaceKey={screen.id}
            study={screen.study}
            profile="solutions"
            initialPath={screen.initialPath}
            presentation={screen}
            navigation={
              <div className="hu-nav-controls rl-present-controls">
                <strong>{locale==="en"?"AI explanation":"AI 讲解"}</strong>
                <button
                  type="button"
                  onClick={() => {
                    pending.current?.();clearProof();
                    show(undefined);
                  }}
                >
                  {locale==="en"?"Back to original view":"返回原画面"}
                </button>
              </div>
            }
          />
          </VisibleArchive.Provider>
        </PublishFocus.Provider></ObservedFocus.Provider></PublishFocusIssue.Provider>
      )}
      {createPortal(
        <div
          style={{ display: "contents" }}
          className={
            s.page +
            " riverline-study riverline-hu-product hu-compact-mode rl-study-reader"
          }
        >
          <ResearchBubble
            issue={screen ? shownIssue : originalIssue}
            display={display}
            focus={focus}
            sharing={sharing}
            notice={notice}
            toggle={() => {
              say(sharing ? "已停止共享。" : "正在连接…");
              share(!sharing);
            }}
          />
        </div>,
        document.body,
      )}
    </>
  );
}
