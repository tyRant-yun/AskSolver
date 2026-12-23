import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AgentConfig } from "../../../contracts/research-agent";
import {
  askAgent,
  confirmAgent,
  rejectAgent,
  type Display,
} from "./agent-client";
import { AgentProposal, JobProgress } from "./AgentProposal";
import type { Conversation } from "../../../contracts/research-notebook";
import { AgentNotebook, useAgentNotebook } from "./AgentNotebook";
import { notebookScope } from "./notebook-client";
import { history, restore, savedTurns, type Turn } from "./agent-history";
import type { Focus } from "./research-focus";

const providers = {
  openai: "OpenAI",
  deepseek: "DeepSeek",
  compatible: "自定义模型",
};
function Answer({ text }: { text: string }) {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => {
    if (index % 2 === 0) return part;
    return part.startsWith("**") ? (
      <strong key={index}>{part.slice(2, -2)}</strong>
    ) : (
      <code key={index}>{part.slice(1, -1)}</code>
    );
  });
}

function release(id: string) {
  void rejectAgent(id).catch(() =>
    console.warn("无法释放本机预览，将等待方案过期。"),
  );
}

type Props = {
  destination: string;
  active: boolean;
  focus: Focus | null;
  board: string;
  line: string;
  panel: string;
  config: AgentConfig;
  display: Display;
  children: ReactNode;
  setConfirming: (value: boolean) => void;
};

export function AgentThread({
  destination,
  active,
  focus,
  board,
  line,
  panel,
  config,
  display,
  children,
  setConfirming,
}: Props) {
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [nodeOnly, showNode] = useState(false);
  const scope = notebookScope(config);
  const notebook = useAgentNotebook(scope, active);
  const { book, error: storageError, saving } = notebook;
  const [chatId, setChatId] = useState<string | null>(() =>
    crypto.randomUUID(),
  );
  const [managing, manage] = useState(false);
  const selected = book?.chats.find((c) => c.id === chatId);
  const temporary = chatId === null;
  const memory = !temporary && book?.useMemory ? book.memory : "";
  const limit =
    selected && selected.turns.length >= 300
      ? "已达 300 轮，请新建会话"
      : !selected && book && book.chats.length >= 80
        ? "已达 80 个会话"
        : "";
  const status = temporary
    ? "临时会话 · 不保存"
    : !scope
      ? "接口地址无效"
      : storageError
        ? "未保存 · 查看会话错误"
        : !book
          ? "读取会话中…"
          : saving
            ? "正在保存…"
            : limit ||
              (selected?.title ?? "新会话") +
                " · " +
                (selected ? "已保存" : "自动保存");
  const persist = useEffectEvent(() => {
    if (chatId && book && !storageError)
      notebook.record(chatId, savedTurns(turns));
  });
  useEffect(() => {
    persist();
  }, [turns]);
  const sequence = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const preview = useRef<string | null>(null);
  const submitting = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const latest = turns.at(-1);
  const waiting = !!latest && !latest.error && !latest.outcome;
  const busy = waiting || latest?.decision?.type === "submitting";
  const { provider, model, key } = config;
  const ready =
    !!destination && (temporary || (!!book && !storageError && !limit));
  const snapshot = focus
    ? [
        board || focus.studyId.slice(0, 8),
        focus.seat === 0 ? "OOP" : "IP",
        panel,
        focus.combo ?? focus.hand,
      ]
        .filter(Boolean)
        .join(" · ")
    : "未选择节点";
  const location = focus
    ? [
        line || (focus.path.length ? JSON.stringify(focus.path) : "根节点"),
        focus.studyId,
      ].join(" · ")
    : "";
  const factsVisible = !!focus && (!latest || nodeOnly);

  useLayoutEffect(
    () => () => {
      pending.current?.abort();
      if (preview.current) release(preview.current);
    },
    [],
  );
  useLayoutEffect(() => {
    const list = log.current;
    if (!active || managing || !list || !latest || factsVisible) return;
    const last = list.lastElementChild;
    if (!last) return;
    if (latest.outcome?.proposal || (!latest.outcome && !latest.error))
      list.scrollTop = list.scrollHeight;
    else
      list.scrollTop +=
        last.getBoundingClientRect().top -
        list.getBoundingClientRect().top -
        10;
  }, [
    active,
    managing,
    latest?.id,
    latest?.outcome,
    latest?.error,
    factsVisible,
    latest?.decision?.type === "job"
      ? latest.decision.task.status
      : latest?.decision?.type,
  ]);

  function patch(id: number, update: Partial<Turn>) {
    setTurns((items) =>
      items.map((turn) => (turn.id === id ? { ...turn, ...update } : turn)),
    );
  }
  function dismiss() {
    if (!preview.current || !latest) return;
    release(preview.current);
    preview.current = null;
    patch(latest.id, { decision: { type: "closed", text: "已放弃方案" } });
  }
  function select(chat?: Conversation | null) {
    dismiss();
    setChatId(chat === null ? null : (chat?.id ?? crypto.randomUUID()));
    setTurns(chat?.turns.map((t) => restore(t, ++sequence.current)) ?? []);
    setDraft("");
    showNode(false);
    manage(false);
  }
  async function approve(decoded: boolean) {
    const proposal = latest?.outcome?.proposal;
    if (
      !latest ||
      !proposal ||
      preview.current !== proposal.id ||
      pending.current ||
      submitting.current
    )
      return;
    if (proposal.decoded && !decoded) return;
    if (Date.now() >= proposal.expires) {
      dismiss();
      return;
    }
    preview.current = null;
    submitting.current = true;
    setConfirming(true);
    patch(latest.id, { decision: { type: "submitting" } });
    try {
      const task = await confirmAgent(proposal.id, decoded);
      patch(latest.id, { decision: { type: "job", task } });
    } catch (e) {
      patch(latest.id, {
        decision: {
          type: "closed",
          text:
            (e instanceof Error ? e.message : "未收到提交结果。") +
            " 请先查询作业，避免重复提交。",
        },
      });
    } finally {
      submitting.current = false;
      setConfirming(false);
    }
  }
  async function send(question: string, resultJobId?: string) {
    if (!question || !ready || pending.current || submitting.current) return;
    dismiss();
    showNode(false);
    const controller = new AbortController();
    pending.current = controller;
    const id = ++sequence.current;
    const source = providers[provider] + " · " + model.trim();
    const steps: string[] = [];
    setTurns((items) => [
      ...items,
      { id, question, source, snapshot, location, steps: [] },
    ]);
    try {
      const outcome = await askAgent(
        {
          config: {
            ...config,
            model: model.trim(),
            key: key.trim(),
            endpoint: config.endpoint?.trim(),
          },
          focus,
          question,
          ...history(turns),
          memory: memory || undefined,
          resultJobId,
        },
        controller.signal,
        (text) => {
          if (controller.signal.aborted) return;
          steps.push(text);
          patch(id, { steps: [...steps] });
        },
        display,
      );
      if (controller.signal.aborted) {
        if (outcome.proposal) release(outcome.proposal.id);
        return;
      }
      preview.current = outcome.proposal?.id ?? null;
      patch(id, { outcome });
    } catch (e) {
      if (!controller.signal.aborted)
        patch(id, {
          error: e instanceof Error ? e.message : "未收到回答，请重试。",
        });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }
  function submit() {
    if (!draft.trim() || !ready || busy) return;
    void send(draft.trim());
    setDraft("");
  }
  function stop() {
    if (!pending.current || !latest) return;
    pending.current.abort();
    pending.current = null;
    patch(latest.id, { error: "已停止等待。" });
  }
  function edit(text: string) {
    setDraft(text);
    input.current?.focus();
  }

  return (
    <div className="rl-tutor-thread" hidden={!active}>
      <div className="rl-tutor-row rl-tutor-session">
        <button
          type="button"
          disabled={busy}
          aria-expanded={managing}
          onClick={() => manage(!managing)}
        >
          {managing ? "返回对话" : "会话与记忆"}
        </button>
        <span role="status" title={storageError || status}>
          {status}
        </span>
        <button
          type="button"
          disabled={
            !latest || busy || managing || (!!storageError && !temporary)
          }
          title="清空当前会话，已提交的作业继续运行"
          onClick={() => {
            dismiss();
            setTurns([]);
            showNode(false);
            setDraft("");
          }}
        >
          清空历史
        </button>
      </div>
      {managing && (
        <AgentNotebook
          key={book ? "loaded" : "loading"}
          data={notebook}
          scope={scope}
          selected={selected}
          select={select}
        />
      )}
      <div className="rl-tutor-row rl-tutor-context" hidden={managing}>
        <div>
          <strong>{snapshot}</strong>
          {focus && (
            <span title={line}>
              {line || (focus.path.length ? "正在读取行动…" : "根节点")}
            </span>
          )}
        </div>
        {focus && latest && (
          <button type="button" onClick={() => showNode(!nodeOnly)}>
            {nodeOnly ? "返回对话" : "节点数据"}
          </button>
        )}
      </div>
      <div className="rl-tutor-scroll" hidden={managing || !factsVisible}>
        {children}
      </div>
      <div
        className="rl-tutor-scroll"
        hidden={managing || factsVisible}
        ref={log}
        aria-label="对话记录"
      >
        {!latest && (
          <div className="rl-tutor-start">
            <strong>想研究哪一手牌？</strong>
            <div>
              可以从本机解库挑一手牌，也可以给出牌面、底池和范围，规划一次求解。
            </div>
            <button
              type="button"
              onClick={() =>
                edit("请查找本机已有的研究档案，选一手展示并讲解根节点策略。")
              }
            >
              从本机解库开始
            </button>
            <button
              type="button"
              onClick={() =>
                edit(
                  "我想新建一次求解，请逐步询问需要的参数，并在计算前展示计划和成本。",
                )
              }
            >
              规划新求解
            </button>
          </div>
        )}
        {turns.map(
          ({
            id,
            question,
            source,
            snapshot,
            location,
            steps,
            outcome,
            error,
            decision,
          }) => (
            <article className="rl-tutor-turn" key={id}>
              <div className="rl-tutor-question">
                <div>{question}</div>
                {location ? (
                  <details className="rl-tutor-muted">
                    <summary>提问时 · {snapshot}</summary>
                    {location}
                  </details>
                ) : (
                  <div className="rl-tutor-muted">提问时 · {snapshot}</div>
                )}
              </div>
              <div className="rl-tutor-muted">{source}</div>
              {!!steps.length && (
                <details className="rl-tutor-steps" aria-live="polite">
                  <summary>
                    {outcome || error
                      ? "研究过程 · " + steps.length + " 步"
                      : steps.at(-1)}
                  </summary>
                  <ol>
                    {steps.map((step, index) => (
                      <li key={index}>{step}</li>
                    ))}
                  </ol>
                </details>
              )}
              <div className="rl-tutor-answer" role="status">
                {error ||
                  (outcome?.answer && <Answer text={outcome.answer} />) ||
                  (!steps.length && !outcome ? "等待回答…" : "")}
              </div>
              {error && (
                <button type="button" onClick={() => edit(question)}>
                  重新编辑
                </button>
              )}
              {outcome?.unverified && (
                <details>
                  <summary>查看含未核对数字的模型原文</summary>
                  <div className="rl-tutor-answer">
                    <Answer text={outcome.unverified} />
                  </div>
                </details>
              )}
              {!outcome?.proposal && decision?.type === "job" && (
                <JobProgress
                  task={decision.task}
                  onUpdate={(task) =>
                    patch(id, { decision: { type: "job", task } })
                  }
                  canAsk={ready && !busy}
                  explain={send}
                />
              )}
              {outcome?.proposal && (
                <AgentProposal
                  proposal={outcome.proposal}
                  decision={decision}
                  accept={approve}
                  reject={dismiss}
                  onUpdate={(task) =>
                    patch(id, { decision: { type: "job", task } })
                  }
                  canAsk={ready && !busy}
                  explain={send}
                />
              )}
            </article>
          ),
        )}
      </div>
      <div className="rl-tutor-compose" hidden={managing}>
        <textarea
          aria-label="研究问题"
          maxLength={2000}
          value={draft}
          ref={input}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={
            ready
              ? "提问或追问，Shift + Enter 换行"
              : destination
                ? status
                : "请先检查模型设置"
          }
        />
        <div className="rl-tutor-row">
          <span className="rl-tutor-muted">
            {destination && <strong>{destination} · </strong>}
            发送对话、摘要{memory ? "、偏好记忆" : ""}
            和工具数据。可多次调用并切换画面，计算需确认。
          </span>
          {waiting ? (
            <button
              type="button"
              onClick={(e) => {
                if (e.detail < 2) stop();
              }}
            >
              停止等待
            </button>
          ) : (
            <button
              type="button"
              className="rl-tutor-primary"
              disabled={busy || !ready || !draft.trim()}
              onClick={submit}
            >
              发送给 {providers[provider]}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
