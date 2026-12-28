import {useProductLocale} from "../../i18n/product-locale";
import { createPortal } from "react-dom";
import {
  useEffect, useMemo,
  useRef,
  useState,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { z } from "zod";
import { connectAnalysis } from "./client";
import type { FocusIssue } from "./node-availability";
import { PublishFocusIssue, ObservedFocus, PublishFocus, type Focus } from "./research-focus";
import { ArchiveWork, ArchiveWorkContext } from "./archive-work";
import { ResearchBubble } from "./ResearchBubble";
import { ArchiveWorkspace } from "./ArchiveWorkspace";
import { useLocation } from "react-router-dom";
import type { Display } from "./agent-client";
import {VisibleArchive, canTakeOverPresentation, previousPresentationValues, matchesProofFocus,type ActualPresentation,type Presentation} from "./presentation";
import s from "./RealAnalysisPage.module.css";

const reply = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), lease: z.string().uuid().optional() }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

function useViewer() {
  const [focus, publish] = useState<Focus | null>(null);
  const [issue, report] = useState<FocusIssue>("choose");
  const archive = useRef<Presentation["previousValues"]>(undefined);
  return { focus, publish, issue, report, archive };
}
type Panel = { slot: 0 | 1; view: Presentation };

export function ResearchFrame({ children }: { children: ReactNode }) {
  const {locale}=useProductLocale();
  const route = useLocation();
  const work = useMemo(() => new ArchiveWork(), [route.key]);
  const [originalIssue, setOriginalIssue] = useState<FocusIssue>("choose");
  const [original, set] = useState<Focus | null>(null);
  // At most one previous presentation stays mounted during a transition.
  // Each panel owns its focus and values. Unmount cleanup from one panel
  // must never clear the other panel's authenticated selection.
  const viewers = [useViewer(), useViewer()] as const;
  const [panels, show] = useState<Panel[]>([]);
  const screen = panels.at(-1);
  const viewer = screen && viewers[screen.slot];
  const focus = viewer ? viewer.focus : original;
  const [sharing, share] = useState(false);
  const [notice, say] = useState("");
  const current = useRef(focus);
  const selectionVersion = useRef(0);
  const notifyChange = useRef<(() => void) | null>(null);
  const visibleArchive = useRef<Presentation["previousValues"]>(undefined);
  const mounted = useRef<Panel | undefined>(undefined);
  const afterRollback = useRef<(() => void) | null>(null);
  const lastRendered=useRef<{id:string;actual:ActualPresentation}|null>(null);
  const [,bumpProof]=useState(0);
  function clearProof(id?:string){
    if(lastRendered.current&&(!id||lastRendered.current.id===id)){lastRendered.current=null;bumpProof(v=>v+1);}
  }
  useLayoutEffect(() => {
    const changed = JSON.stringify(current.current) !== JSON.stringify(focus);
    current.current = focus;
    if (changed) {
      selectionVersion.current++;
      notifyChange.current?.();
    }
    mounted.current = screen;
    const complete = afterRollback.current;
    afterRollback.current = null;
    complete?.();
    if(lastRendered.current&&!matchesProofFocus(focus,lastRendered.current.actual))clearProof();
  }, [focus, panels]);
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
    let sending = false;
    async function run() {
      if (closed || sending) return;
      clearTimeout(timer);
      sending = true;
      const sequence = selectionVersion.current;
      try {
        token ??= (await connectAnalysis()).token;
        if (closed) return;
        const result = await post(
          lease
            ? { action: "update", lease, focus: current.current, sequence }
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
        timer = window.setTimeout(run, result.lease || sequence !== selectionVersion.current ? 0 : 240);
      } catch {
        if (!closed) {
          share(false);
          say("共享失败，请检查桌面连接和 AI 接入权限。");
        }
      } finally {
        sending = false;
      }
    }
    notifyChange.current = () => void run();
    window.addEventListener("pagehide", close);
    void run();
    return () => { notifyChange.current = null; close(); };
  }, [sharing]);
  // Keep the player's own editor / archive mounted, including unsaved inputs.
  // The embedded view is local to this tab, independent of external grants.
  const pending = useRef<(() => void) | null>(null);
  const takeOver = useRef<(() => void) | null>(null);
  const manualRevision = useRef(0);
  useLayoutEffect(() => {
    show([]);clearProof();
    return () => { pending.current?.(); afterRollback.current?.(); afterRollback.current = null; };
  }, [route.key]);
  const display: Display = {
    current: () => current.current,
    manualRevision: () => manualRevision.current,
    renderedProof: id=>{
      const r=lastRendered.current;
      return r?.id===id&&matchesProofFocus(current.current,r.actual)?r.actual:null;
    },
    show(command, signal, expectedPath) {
      return new Promise((resolve) => {
        if (signal.aborted || pending.current) {
          resolve(null);
          return;
        }
        clearProof();
        const previous = mounted.current;
        const slot = previous?.slot === 0 ? 1 : 0;
        const archive = previous ? viewers[previous.slot].archive : visibleArchive;
        const retained: Presentation = {
          ...command,
          expectedPath,
          previousValues: previousPresentationValues(archive.current, current.current, command),
          invalidateProof: () => clearProof(command.id),
        };
        const fail = () => finish("failed");
        const timer = window.setTimeout(fail, 15500);
        function finish(status: "shown" | "failed",proof?:ActualPresentation) {
          if (pending.current !== fail) return;
          pending.current = null;
          takeOver.current = null;
          clearTimeout(timer);
          signal.removeEventListener("abort", fail);
          const f=status==="shown"?current.current:null;
          const proven=!!proof&&!!command.proofTarget&&JSON.stringify(proof)===JSON.stringify(command.proofTarget)&&matchesProofFocus(f,proof);
          const actual=command.proofTarget&&!proven?null:f;
          if(proven&&actual&&proof)lastRendered.current={id:command.id,actual:proof};
          if (actual) {
            show([{slot, view:retained}]);
            resolve(actual);
          } else {
            // Keep AgentThread in navigation mode until the previous panel
            // is committed. A failed ACK must not look like a manual switch.
            afterRollback.current = () => resolve(null);
            show(previous ? [previous] : []);
          }
        }
        // If a player acts in the newly visible candidate before its paint
        // receipt, leave their panel mounted. Neither ACK nor roll it back.
        takeOver.current = () => {
          if (pending.current !== fail || !canTakeOverPresentation(viewers[slot].archive.current, retained)) return;
          manualRevision.current++;
          pending.current = null;
          takeOver.current = null;
          clearTimeout(timer);
          signal.removeEventListener("abort", fail);
          show([{slot,view:retained}]);
          resolve(null);
        };
        pending.current = fail;
        signal.addEventListener("abort", fail, { once: true });
        viewers[slot].publish(null);
        const candidate = {slot, view:{ ...retained, finish }} satisfies Panel;
        show(previous ? [previous, candidate] : [candidate]);
      });
    },
  };
  return (
    <ArchiveWorkContext.Provider value={work}>
      <PublishFocusIssue.Provider value={setOriginalIssue}><ObservedFocus.Provider value={original}><PublishFocus.Provider value={set}>
        <VisibleArchive.Provider value={screen ? null : visibleArchive}>
          <div style={{ display: screen ? "none" : "contents" }}>{children}</div>
        </VisibleArchive.Provider>
      </PublishFocus.Provider></ObservedFocus.Provider></PublishFocusIssue.Provider>
      {panels.map(({slot, view}) => (
        <div key={view.id} style={{display:screen?.slot === slot ? "contents" : "none"}}
          onClickCapture={event=>{
            if (view.finish && event.target instanceof Element && event.target.closest(".hu-research-workbench button, .hu-research-workbench select, .hu-research-workbench input"))
              takeOver.current?.();
          }}>
        <PublishFocusIssue.Provider value={viewers[slot].report}><ObservedFocus.Provider value={viewers[slot].focus}><PublishFocus.Provider value={viewers[slot].publish}>
          <VisibleArchive.Provider value={viewers[slot].archive}>
          <ArchiveWorkspace
            workspaceKey={view.id}
            study={view.study}
            profile="solutions"
            initialPath={view.initialPath}
            presentation={view}
            navigation={
              <div className="hu-nav-controls rl-present-controls">
                <strong>{locale==="en"?"AI explanation":"AI 讲解"}</strong>
                <button
                  type="button"
                  onClick={() => {
                    manualRevision.current++;
                    pending.current?.();clearProof();
                    show([]);
                  }}
                >
                  {locale==="en"?"Back to original view":"返回原画面"}
                </button>
              </div>
            }
          />
          </VisibleArchive.Provider>
        </PublishFocus.Provider></ObservedFocus.Provider></PublishFocusIssue.Provider>
        </div>
      ))}
      {createPortal(
        <div
          style={{ display: "contents" }}
          className={
            s.page +
            " riverline-study riverline-hu-product hu-compact-mode rl-study-reader"
          }
        >
          <ResearchBubble
            issue={viewer ? viewer.issue : originalIssue}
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
    </ArchiveWorkContext.Provider>
  );
}
