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
  const [docked, dock] = useState(false);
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
    docked,
  );
  const button = useRef<HTMLButtonElement>(null);
  const minimize = useRef<HTMLButtonElement>(null);
  const mark = (
    <svg className="rl-brand" viewBox="0 0 40 40" aria-hidden="true">
      <path
        fill="currentColor"
        d="M18 4C14 12 3 15 3 24c0 8 9 10 14 4-.6 4-2 6-5 8h13c-3-2-5-4-5-8 6 6 14 3 14-4 0-2-.5-4-2-6-3 2-7 2-10-1S19 9 18 4Z"
      />
      <path fill="#91ffe1" d="M29 1q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9Z" />
      <path
        d="M8 25c6-10 12 4 20-3"
        fill="none"
        stroke="#006d66"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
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
      data-docked={open && docked}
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
        title="AI教练"
        className="rl-tutor-launch rl-tutor-primary"
        aria-label={sharing ? "AI 研究助手，正在共享" : "AI 研究助手"}
        onClick={(e) => {
          if (e.detail && moved.current) return;
          setOpen(true);
          requestAnimationFrame(() => minimize.current?.focus());
        }}
      >
        <svg className="rl-coach-mark" viewBox="0 0 32 32" aria-hidden="true">
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18.5 6H8a3.5 3.5 0 0 0-3.5 3.5v10A3.5 3.5 0 0 0 8 23h1v4l5.2-4H24a3.5 3.5 0 0 0 3.5-3.5v-5.8" />
            <path d="M9.5 12.8H18m-8.5 4.6h11.7" />
          </g>
          <path
            fill="currentColor"
            d="M25 2.5c.7 3 1.9 4.2 4.9 4.9-3 .7-4.2 1.9-4.9 4.9-.7-3-1.9-4.2-4.9-4.9 3-.7 4.2-1.9 4.9-4.9Z"
          />
        </svg>
        {sharing && <span>共享中</span>}
      </button>
      <div className="rl-tutor-panel" hidden={!open}>
        <div className="rl-tutor-row rl-tutor-bar">
          <strong tabIndex={0} {...handle} onDoubleClick={reset}>
            {mark} 研究助手
          </strong>
          <button
            type="button"
            onClick={flip}
            disabled={docked}
            title="移到另一侧"
            aria-label="换边"
          >
            ⇄
          </button>
          <button
            type="button"
            className="rl-pin"
            aria-pressed={docked}
            onClick={() => dock(!docked)}
          >
            {docked ? "浮动" : "靠右"}
          </button>
          <button
            type="button"
            disabled={confirming || (settings && profiles.busy)}
            onClick={() => configure(!settings)}
          >
            {settings ? "返回问答" : "模型设置"}
          </button>
          <button
            type="button"
            aria-label="收起研究助手"
            ref={minimize}
            onClick={collapse}
          >
            −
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
        (docked ? ["w"] : ["n", "s", "e", "w", "ne", "nw", "se", "sw"]).map(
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
