import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArchiveWorkspace } from "./ArchiveWorkspace";
import {
  currentViewer,
  startPresentation,
  type Presentation,
  type PresentationCommand,
} from "./presentation";
import "./research-presentation.css";

const historyLimit = 20;

export function ResearchPresentation() {
  const navigate = useNavigate();
  const route = useLocation();
  const [viewer] = useState(currentViewer);
  const [reason, stop] = useState(
    viewer ? "" : "请从「打开研究」中的「AI 接入」进入演示。",
  );
  const session = useRef<ReturnType<typeof startPresentation> | undefined>(
    undefined,
  );
  const [pending, receive] = useState<PresentationCommand>();
  const [history, setHistory] = useState<PresentationCommand[]>([]);
  const [index, select] = useState(0);
  const [failed, fail] = useState(false);

  useEffect(() => {
    if (!viewer) return;
    // React StrictMode may unmount the first effect before the first poll.
    const timer = window.setTimeout(() => {
      session.current = startPresentation(viewer, receive, (message) => {
        setHistory([]);
        select(0);
        receive(undefined);
        fail(false);
        stop(message);
      });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      session.current?.close();
    };
  }, [viewer]);
  function exit() {
    session.current?.close();
    if (route.state?.presentationEntry) navigate(-1);
    else navigate("/solver/real", { replace: true });
  }

  const presentation = useMemo<Presentation | undefined>(() => {
    if (reason) return;
    if (!pending) return history[index];
    return {
      ...pending,
      finish(status) {
        if (!session.current?.acknowledge(pending.id, status)) return;
        if (status === "shown") {
          const next = [...history, pending].slice(-historyLimit);
          setHistory(next);
          select(next.length - 1);
        }
        fail(status === "failed");
        receive(undefined);
      },
    };
  }, [reason, pending, history, index]);

  const controls = (
    <div
      className="hu-nav-controls rl-present-controls"
      role="group"
      aria-label="AI 演示"
    >
      <strong>AI 演示</strong>
      <span role="status">
        {pending
          ? "定位中…"
          : failed
            ? "定位失败"
            : history.length ? index + 1 + " / " + history.length : ""}
      </span>
      <button
        type="button"
        disabled={!!pending || index === 0}
        onClick={() => {
          fail(false);
          select(index - 1);
        }}
      >
        上一个
      </button>
      <button
        type="button"
        disabled={!!pending || index + 1 >= history.length}
        onClick={() => {
          fail(false);
          select(index + 1);
        }}
      >
        下一个
      </button>
      <button type="button" onClick={exit}>退出演示</button>
    </div>
  );

  if (!presentation)
    return (
      <main className="rl-present-idle">
        <header>{controls}</header>
        <section aria-live="polite">
          <h1>
            {reason ? "演示未连接" : failed ? "无法展示该节点" : "等待 AI 讲解"}
          </h1>
          <p>
            {reason || (failed
              ? "请让 AI 检查研究档案、行动路径和手牌后重新定位。"
              : "在已接入的 AI 客户端提问，让 AI 在这里打开对应的研究节点。")}
          </p>
        </section>
      </main>
    );

  return (
    <ArchiveWorkspace
      workspaceKey={presentation.id}
      study={presentation.study}
      profile="solutions"
      initialPath={presentation.initialPath}
      navigation={controls}
      presentation={presentation}
    />
  );
}
