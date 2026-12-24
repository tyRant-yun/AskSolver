import { brandIcon } from "../../shared/brand";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { agentConfig, agentEndpoint } from "../../../contracts/research-agent";
import { AgentProfiles, useAgentProfiles } from "./AgentProfiles";
import { useAssistantPosition } from "./use-assistant-position";
import { CardText } from "./AgentCards";
import type { Display } from "./agent-client";
import { AgentThread } from "./AgentThread";
import { tutorReply } from "../../../contracts/research-tutor";
import { archiveNumber, cardName, lockAction } from "./archive-display";
import { resultEv, resultFrequency as frequency } from "./result-display";
import { connectAnalysis } from "./client";
import type { Focus } from "./research-focus";
import "./research-bubble.css";

type Reply = z.infer<typeof tutorReply>;
type Facts = Extract<Reply, { ok: true }>["facts"];
type Props = {
  focus: Focus | null;
  display: Display;
  sharing: boolean;
  toggle: () => void;
  notice: string;
};

async function query(focus: Focus, signal: AbortSignal): Promise<Reply> {
  try {
    const { token } = await connectAnalysis();
    signal.throwIfAborted();
    const response = await fetch("/api/research/tutor", {
      method: "POST",
      mode: "same-origin",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "x-riverline-session": token,
      },
      body: JSON.stringify({ focus }),
      signal,
    });
    const reply = tutorReply.parse(await response.json());
    if (!response.ok && reply.ok) throw Error();
    return reply;
  } catch {
    return { ok: false, message: "无法读取研究服务的回复，请检查本机连接。" };
  }
}

const panels: Record<string, string> = {
  strategy: "策略",
  ranges: "详情",
  composition: "策略分组",
  report: "公共牌报告",
  ev: "EV 构成",
};
const player = (seat: 0 | 1) => (seat === 0 ? "OOP" : "IP");

const dockPreference = "riverline.assistant.mode.v1";
function initialDockPreference() {
  try {
    return localStorage.getItem(dockPreference) === "docked";
  } catch {
    return false;
  }
}

function NodeFacts({ focus, facts }: { focus: Focus; facts: Facts }) {
  const { actor, combo, hand } = facts;
  const available =
    !combo?.blocked && (combo?.jointMass ?? hand?.jointMass ?? 0) > 0;
  const selected = available && actor === focus.seat;
  const frequencies = combo ? combo.strategy : hand?.frequencies;
  return (
    <div className="rl-tutor-facts">
      <div className="rl-tutor-row">
        <strong>
          <CardText text={facts.board.join("")} />
        </strong>
        <span>底池 {archiveNumber(facts.potBb, " bb")}</span>
        {actor !== null && <span>{player(actor)} 行动</span>}
      </div>
      <div>
        <CardText text={facts.line.join(" → ") || "根节点"} />
      </div>
      <div>
        查看 {player(focus.seat)} · {panels[focus.panel] ?? focus.panel}{" "}
        <b>
          {focus.hand} <CardText text={focus.combo ?? ""} />
        </b>
      </div>
      {facts.actions.length > 0 && actor !== null && (
        <table aria-label="当前节点策略">
          <thead>
            <tr>
              <th>动作</th>
              <th>{player(actor)} 整体</th>
              {selected && (
                <th>
                  <CardText text={focus.combo ?? focus.hand ?? ""} />
                </th>
              )}
              {selected && combo && <th>EV (bb)</th>}
            </tr>
          </thead>
          <tbody>
            {facts.actions.map((action, i) => (
              <tr key={action}>
                <td>{lockAction(action)}</td>
                <td>{frequency(facts.frequencies?.[i])}</td>
                {selected && <td>{frequency(frequencies?.[i])}</td>}
                {selected && combo && <td>{resultEv(combo.actionEv?.[i])}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {combo &&
        (available ? (
          <div>
            组合权益 {frequency(combo.eq)} · EV{" "}
            {resultEv(combo.ev, undefined, " bb")}
          </div>
        ) : (
          <div>
            {combo.blocked ? "该组合被公共牌阻断" : "该组合未到达当前节点"}
          </div>
        ))}
      {!combo && focus.hand && !available && (
        <div>{hand ? "该牌类未到达当前节点" : "当前范围没有该牌类数据"}</div>
      )}
      {available && actor !== null && actor !== focus.seat && (
        <div>查看席未行动，仅显示行动席的整体策略。</div>
      )}
      <div className="rl-tutor-muted">
        本机档案 · {facts.quality} · — 表示无可用数据
      </div>
    </div>
  );
}

const toolbarPaths = {
  swap: "M3 7h14m-4-4 4 4-4 4M17 15H3m4-4-4 4 4 4",
  dock: "M3 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm10 0v12M15 7h1m-1 3h1",
  floating: "M3 5V3h14v12h-2M2 7h11v10H2z",
  settings: "M3 5h14M3 10h14M3 15h14M7 3v4m6 1v4m-5 1v4",
  back: "m8 4-6 6 6 6M2 10h15",
  minimize: "M4 10h12",
  table: "M4 5h12v10H4zM1 10h3m-1-2-2 2 2 2M7 8h6m-6 4h6",
};
function AssistantIcon({ name }: { name: keyof typeof toolbarPaths }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={toolbarPaths[name]} />
    </svg>
  );
}

export function ResearchBubble({
  focus,
  display,
  sharing,
  toggle,
  notice,
}: Props) {
  const [open, setOpen] = useState(false);
  const [settings, configure] = useState(false);
  const profiles = useAgentProfiles();
  const { config } = profiles;
  const [docked, dock] = useState(initialDockPreference);
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1100);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 1099px)");
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const pinned = docked && !narrow;
  const parsed = agentConfig.safeParse(config);
  const destination = parsed.success
    ? new URL(agentEndpoint(parsed.data)).host
    : "";
  const [confirming, setConfirming] = useState(false);
  const [snapshot, setSnapshot] = useState<{ focus: Focus; reply: Reply }>();
  const local = snapshot?.focus === focus ? snapshot.reply : undefined;
  const active = open && !settings;
  useEffect(() => {
    if (!active || !focus || local) return;
    const controller = new AbortController();
    void query(focus, controller.signal).then((reply) => {
      if (!controller.signal.aborted) setSnapshot({ focus, reply });
    });
    return () => controller.abort();
  }, [focus, active, local]);

  const { root, handle, moved, flip, gesture, reset } = useAssistantPosition(
    open,
    pinned,
  );
  const button = useRef<HTMLButtonElement>(null);
  const minimize = useRef<HTMLButtonElement>(null);
  const mark = (
    <img
      className="rl-coach-mark"
      src={brandIcon}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
  function toggleDock() {
    const next = !docked;
    dock(next);
    try {
      localStorage.setItem(dockPreference, next ? "docked" : "floating");
    } catch {
      /* Layout mode remains available without storage. */
    }
  }
  function collapse() {
    setOpen(false);
    configure(false);
    requestAnimationFrame(() => button.current?.focus());
  }
  return (
    <aside
      id="rl-research-assistant"
      className="rl-tutor"
      aria-label="研究问答"
      ref={root}
      data-open={open}
      data-docked={open && pinned}
      data-narrow={open && narrow}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          collapse();
        }
      }}
    >
      <button
        type="button"
        hidden={open}
        ref={button}
        {...handle}
        title="AI 教练 · 点击打开，拖动移动"
        className="rl-tutor-launch rl-tutor-primary"
        aria-label={sharing ? "AI 研究助手，正在共享" : "AI 研究助手"}
        onClick={(e) => {
          if (e.detail && moved.current) return;
          setOpen(true);
          requestAnimationFrame(() => minimize.current?.focus());
        }}
      >
        {mark}
        {sharing && <span>共享中</span>}
      </button>
      <div className="rl-tutor-panel" hidden={!open}>
        <div className="rl-tutor-row rl-tutor-bar">
          <strong
            tabIndex={narrow ? undefined : 0}
            {...(narrow ? {} : handle)}
            onDoubleClick={narrow ? undefined : reset}
          >
            {mark} 研究助手
          </strong>
          <button
            type="button"
            onClick={flip}
            hidden={narrow}
            disabled={pinned}
            className="rl-header-control"
            title="移到另一侧"
            aria-label="换边"
          >
            <AssistantIcon name="swap" />
          </button>
          <button
            type="button"
            hidden={narrow}
            className="rl-pin rl-header-control"
            aria-label={docked ? "浮动" : "靠右"}
            title={docked ? "浮动" : "靠右"}
            aria-pressed={pinned}
            onClick={toggleDock}
          >
            <AssistantIcon name={docked ? "floating" : "dock"} />
          </button>
          <button
            type="button"
            className="rl-header-control"
            aria-label={settings ? "返回问答" : "模型设置"}
            title={settings ? "返回问答" : "模型设置"}
            data-active={settings}
            disabled={confirming || (settings && profiles.busy)}
            onClick={() => configure(!settings)}
          >
            <AssistantIcon name={settings ? "back" : "settings"} />
          </button>
          <button
            type="button"
            className="rl-header-control"
            aria-label={narrow ? "返回牌桌" : "收起研究助手"}
            title={narrow ? "返回牌桌" : "收起研究助手"}
            ref={minimize}
            onClick={collapse}
          >
            <AssistantIcon name={narrow ? "table" : "minimize"} />
          </button>
        </div>
        {settings && (
          <div className="rl-tutor-settings rl-tutor-scroll">
            <AgentProfiles profiles={profiles} disabled={confirming} />
          </div>
        )}
        <AgentThread
          key={config.provider + ":" + (config.endpoint ?? "")}
          destination={destination}
          settings={() => configure(true)}
          sharing={sharing}
          toggle={toggle}
          notice={notice}
          cards={local?.ok ? local.facts.board : undefined}
          active={active}
          focus={focus}
          line={local?.ok ? local.facts.line.join(" → ") : ""}
          board={local?.ok ? local.facts.board.map(cardName).join(" ") : ""}
          panel={focus ? (panels[focus.panel] ?? focus.panel) : ""}
          config={config}
          display={display}
          setConfirming={setConfirming}
        >
          {focus &&
            (local?.ok ? (
              <NodeFacts focus={focus} facts={local.facts} />
            ) : (
              <div role="status" className="rl-tutor-row">
                {local?.message ?? "正在读取本机档案…"}
                {local && (
                  <button type="button" onClick={() => setSnapshot(undefined)}>
                    重试
                  </button>
                )}
              </div>
            ))}
        </AgentThread>
      </div>
      {open &&
        !narrow &&
        (pinned ? ["w"] : ["n", "s", "e", "w", "ne", "nw", "se", "sw"]).map(
          (edge) => (
            <span
              aria-hidden="true"
              className="rl-resize"
              key={edge}
              data-resize={edge}
              title="拖动调整大小，双击恢复默认尺寸"
              {...gesture}
              onDoubleClick={reset}
            />
          ),
        )}
    </aside>
  );
}
