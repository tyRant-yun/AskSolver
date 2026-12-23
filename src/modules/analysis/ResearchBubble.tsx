import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { z } from "zod";
import {
  agentConfig,
  agentEndpoint,
  type AgentConfig,
} from "../../../contracts/research-agent";
import type { Display } from "./agent-client";
import { AgentThread } from "./AgentThread";
import { tutorReply } from "../../../contracts/research-tutor";
import {
  archiveNumber,
  cardName,
  frequency,
  lockAction,
} from "./archive-display";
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
        <strong>{facts.board.map(cardName).join(" ")}</strong>
        <span>底池 {archiveNumber(facts.potBb, " bb")}</span>
        {actor !== null && <span>{player(actor)} 行动</span>}
      </div>
      <div>{facts.line.join(" → ") || "根节点"}</div>
      <div>
        查看 {player(focus.seat)} · {panels[focus.panel] ?? focus.panel}{" "}
        <b>
          {focus.hand} {focus.combo}
        </b>
      </div>
      {facts.actions.length > 0 && actor !== null && (
        <table aria-label="当前节点策略">
          <thead>
            <tr>
              <th>动作</th>
              <th>{player(actor)} 整体</th>
              {selected && <th>{focus.combo ?? focus.hand}</th>}
              {selected && combo && <th>EV (bb)</th>}
            </tr>
          </thead>
          <tbody>
            {facts.actions.map((action, i) => (
              <tr key={action}>
                <td>{lockAction(action)}</td>
                <td>{frequency(facts.frequencies?.[i])}</td>
                {selected && <td>{frequency(frequencies?.[i])}</td>}
                {selected && combo && (
                  <td>{archiveNumber(combo.actionEv?.[i])}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {combo &&
        (available ? (
          <div>
            组合权益 {frequency(combo.eq)} · EV {archiveNumber(combo.ev, " bb")}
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
  const [config, setConfig] = useState<AgentConfig>({
    provider: "openai",
    model: "",
    key: "",
  });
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

  const root = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const minimize = useRef<HTMLButtonElement>(null);
  const [position, place] = useState({ right: 16, bottom: 16 });
  const drag = useRef<
    | { id: number; x: number; y: number; right: number; bottom: number }
    | undefined
  >(undefined);
  const moved = useRef(false);

  function move(right: number, bottom: number) {
    const box = root.current!.getBoundingClientRect();
    place({
      right: Math.max(8, Math.min(innerWidth - box.width - 8, right)),
      bottom: Math.max(8, Math.min(innerHeight - box.height - 8, bottom)),
    });
  }
  const handle = {
    title: "拖动或按方向键移动",
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || !e.isPrimary) return;
      const box = root.current!.getBoundingClientRect();
      e.currentTarget.setPointerCapture(e.pointerId);
      moved.current = false;
      drag.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        right: innerWidth - box.right,
        bottom: innerHeight - box.bottom,
      };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const from = drag.current;
      if (from?.id !== e.pointerId) return;
      const dx = from.x - e.clientX,
        dy = from.y - e.clientY;
      if (!moved.current && Math.hypot(dx, dy) < 4) return;
      moved.current = true;
      move(from.right + dx, from.bottom + dy);
    },
    onLostPointerCapture() {
      drag.current = undefined;
    },
    onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
      const delta: Record<string, number[]> = {
        ArrowLeft: [24, 0],
        ArrowRight: [-24, 0],
        ArrowUp: [0, 24],
        ArrowDown: [0, -24],
      };
      if (!Object.hasOwn(delta, e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const box = root.current!.getBoundingClientRect();
      move(
        innerWidth - box.right + delta[e.key][0],
        innerHeight - box.bottom + delta[e.key][1],
      );
    },
  };
  function collapse() {
    setOpen(false);
    configure(false);
    requestAnimationFrame(() => button.current?.focus());
  }
  return (
    <aside
      className="rl-tutor"
      aria-label="研究问答"
      ref={root}
      data-open={open}
      style={{
        right: "min(" + position.right + "px, 100vw - var(--width) - 8px)",
        bottom: "min(" + position.bottom + "px, 100dvh - var(--height) - 8px)",
      }}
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
        className="rl-tutor-launch rl-tutor-primary"
        aria-label={sharing ? "AI 研究助手，正在共享" : "AI 研究助手"}
        onClick={(e) => {
          if (e.detail && moved.current) return;
          setOpen(true);
          requestAnimationFrame(() => minimize.current?.focus());
        }}
      >
        AI{sharing && <span>共享中</span>}
      </button>
      <div className="rl-tutor-panel" hidden={!open}>
        <div className="rl-tutor-row rl-tutor-bar">
          <strong tabIndex={0} {...handle}>
            ⠿ AI 研究助手
          </strong>
          <button
            type="button"
            title="移到另一侧，查看下方手牌"
            onClick={() => {
              const box = root.current!.getBoundingClientRect();
              move(
                box.left + box.width / 2 > innerWidth / 2
                  ? innerWidth - box.width - 16
                  : 16,
                innerHeight - box.bottom,
              );
            }}
          >
            换边
          </button>
          <button type="button" onClick={() => configure(!settings)}>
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
        <div className="rl-tutor-row rl-tutor-sharing">
          <span role="status">
            {notice || "在「AI 接入」授权后，可向本机客户端共享节点和选牌。"}
          </span>
          <button
            type="button"
            aria-pressed={sharing}
            onClick={toggle}
            disabled={!focus && !sharing}
          >
            {sharing ? "停止共享" : "共享当前视图"}
          </button>
        </div>
        {settings && (
          <div className="rl-tutor-settings rl-tutor-scroll">
            <label>
              服务商
              <select
                value={config.provider}
                disabled={confirming}
                onChange={(e) =>
                  setConfig({
                    provider:
                      e.target.value === "compatible"
                        ? "compatible"
                        : e.target.value === "deepseek"
                          ? "deepseek"
                          : "openai",
                    key: "",
                    model: "",
                  })
                }
              >
                <option value="openai">OpenAI</option>
                <option value="deepseek">DeepSeek</option>
                <option value="compatible">自定义（OpenAI 兼容）</option>
              </select>
            </label>
            {config.provider === "compatible" && (
              <>
                <label>
                  接口地址
                  <input
                    type="url"
                    maxLength={512}
                    value={config.endpoint ?? ""}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={confirming}
                    placeholder="https://example.com/v1/chat/completions"
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        endpoint: e.target.value,
                        key: "",
                      })
                    }
                  />
                </label>
                <p className="rl-tutor-muted">
                  填写以 /chat/completions 结尾的完整 HTTPS
                  地址，不含账号、查询参数或片段。本机回环地址可使用带端口的
                  HTTP，也可留空密钥。仅连接你信任且支持工具调用的服务。
                </p>
              </>
            )}
            <label>
              模型名
              <input
                maxLength={128}
                value={config.model}
                spellCheck={false}
                placeholder="输入服务商提供的模型 ID"
                onChange={(e) =>
                  setConfig({ ...config, model: e.target.value })
                }
              />
            </label>
            <label>
              API Key
              <input
                type="password"
                maxLength={1024}
                value={config.key}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setConfig({ ...config, key: e.target.value })}
              />
            </label>
            <div className="rl-tutor-row">
              <span className="rl-tutor-muted">
                密钥只保留在本页内存中。更换服务商或接口地址会清除密钥，并开始新会话。本机已保存的对话按接口地址隔离，已提交的作业继续运行。
              </span>
              <button
                type="button"
                disabled={!config.key}
                onClick={() => setConfig({ ...config, key: "" })}
              >
                清除密钥
              </button>
            </div>
            <p role="status">
              {destination ? (
                <>
                  请求将发送至 <strong>{destination}</strong>
                  ，该服务会收到密钥（如有）和研究数据。
                </>
              ) : (
                "请检查模型名、密钥和接口地址。"
              )}
            </p>
            <p>
              查看本机数据无需密钥。提问会发送问题、最近 8
              轮对话、早期摘要、已启用的偏好笔记、当前节点和工具查到的研究数据（含选牌、范围和策略）。每次提问可能多次调用模型并产生费用。助手可在工作台切换画面。求解、Node
              Lock 或取消作业都需要你确认。
            </p>
          </div>
        )}
        <AgentThread
          key={config.provider + ":" + (config.endpoint ?? "")}
          destination={destination}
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
    </aside>
  );
}
