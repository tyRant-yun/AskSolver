import { useEffect, useRef, useState } from "react";
import type {
  Notebook,
  Conversation,
  SavedTurn,
} from "../../../contracts/research-notebook";
import { readNotebook, writeNotebook } from "./notebook-client";

function failure(e: unknown) {
  return e instanceof Error ? e.message : "无法同步本机会话。";
}

// One instance per endpoint. While a CAS write is in flight newer edits
// coalesce into the next snapshot. Stop the queue on the first error.
export function useAgentNotebook(scope: string, active: boolean) {
  const [book, setBook] = useState<Notebook>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const current = useRef<Notebook | undefined>(undefined);
  const writing = useRef(false);
  const stopped = useRef(false);
  useEffect(() => {
    if (!active || !scope || book || error) return;
    let live = true;
    void readNotebook(scope).then(
      (next) => {
        if (!live) return;
        current.current = next;
        stopped.current = false;
        setBook(next);
      },
      (e) => {
        if (live) setError(failure(e));
      },
    );
    return () => {
      live = false;
    };
  }, [scope, active, book, error]);

  function reload() {
    if (writing.current) return;
    current.current = undefined;
    setBook(undefined);
    setError("");
  }
  async function flush() {
    if (writing.current || !current.current) return;
    writing.current = true;
    setSaving(true);
    try {
      while (current.current) {
        const sent: Notebook = current.current;
        const saved = await writeNotebook(scope, sent);
        if (current.current === sent) {
          current.current = saved;
          setBook(saved);
          break;
        }
        current.current = { ...current.current, revision: saved.revision };
      }
    } catch (e) {
      stopped.current = true;
      setError(failure(e));
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }
  function change(edit: (data: Notebook) => Notebook) {
    if (stopped.current || !current.current) return;
    const next = edit(current.current);
    if (next === current.current) return;
    current.current = next;
    setBook(next);
    void flush();
  }
  function record(id: string, turns: SavedTurn[]) {
    change((data) => {
      const old = data.chats.find((c) => c.id === id);
      if (!old && (!turns.length || data.chats.length >= 80)) return data;
      // Only a new exchange or a job status transition needs a disk write.
      if (
        old &&
        old.turns.length === turns.length &&
        old.turns.every(
          ({ task }, i) =>
            task?.jobId === turns[i].task?.jobId &&
            task?.status === turns[i].task?.status &&
            task?.studyId === turns[i].task?.studyId,
        )
      )
        return data;
      const title = turns.length
        ? !old || old.title === "空会话"
          ? turns[0].question.slice(0, 60)
          : old.title
        : "空会话";
      const chat = { id, title, turns, updated: Date.now() };
      return {
        ...data,
        chats: [chat, ...data.chats.filter((c) => c.id !== id)],
      };
    });
  }
  return { book, error, saving, reload, change, record };
}

type Props = {
  data: ReturnType<typeof useAgentNotebook>;
  scope: string;
  selected?: Conversation;
  select: (chat?: Conversation | null) => void;
};

export function AgentNotebook({ data, scope, selected, select }: Props) {
  const { book, error, change, reload } = data;
  const [memory, setMemory] = useState(book?.memory ?? "");
  const [title, setTitle] = useState(selected?.title ?? "");
  const [confirmDelete, confirm] = useState(false);
  const full = book && book.chats.length >= 80;

  return (
    <div className="rl-tutor-scroll rl-notebook">
      <div className="rl-tutor-muted">{scope || "请先填写有效的接口地址"}</div>
      <div className="rl-tutor-row">
        <button
          type="button"
          className="rl-tutor-primary"
          disabled={!book || !!error || full}
          onClick={() => select()}
        >
          新建会话
        </button>
        <button type="button" onClick={() => select(null)}>
          临时会话
        </button>
      </div>
      <div className="rl-tutor-muted">
        普通会话在本机按接口地址保存。临时会话不保存、不使用记忆。切换会话会放弃未确认方案和草稿。
      </div>
      {error ? (
        <div role="alert">
          {error} 已停止保存。
          <button
            type="button"
            onClick={() => {
              select();
              reload();
            }}
          >
            放弃未保存更改并重新读取
          </button>
        </div>
      ) : !book ? (
        <div role="status">{scope && "正在读取会话…"}</div>
      ) : (
        <>
          {full && (
            <div role="alert">
              最多保存 80 个会话。请删除旧会话或使用临时会话。
            </div>
          )}
          {selected && (
            <fieldset>
              <legend>当前会话</legend>
              <div className="rl-tutor-row">
                <input
                  aria-label="会话标题"
                  value={title}
                  maxLength={100}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <button
                  type="button"
                  disabled={!title.trim() || title.trim() === selected.title}
                  onClick={() => {
                    change((n) => ({
                      ...n,
                      chats: n.chats.map((c) =>
                        c.id === selected.id
                          ? { ...c, title: title.trim() }
                          : c,
                      ),
                    }));
                  }}
                >
                  重命名
                </button>
              </div>
              <div className="rl-tutor-row">
                <button
                  type="button"
                  disabled={full || confirmDelete}
                  onClick={() => {
                    const copy = {
                      ...selected,
                      id: crypto.randomUUID(),
                      title: ("分叉 · " + selected.title).slice(0, 100),
                      updated: Date.now(),
                    };
                    change((n) => ({ ...n, chats: [copy, ...n.chats] }));
                    select(copy);
                  }}
                >
                  分叉会话
                </button>
                {confirmDelete && (
                  <button type="button" onClick={() => confirm(false)}>
                    保留会话
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmDelete) {
                      confirm(true);
                      return;
                    }
                    change((n) => ({
                      ...n,
                      chats: n.chats.filter((c) => c.id !== selected.id),
                    }));
                    select();
                  }}
                >
                  {confirmDelete ? "确认删除" : "删除会话"}
                </button>
              </div>
            </fieldset>
          )}
          <fieldset>
            <legend>本机会话 · {book.chats.length}</legend>
            {!book.chats.length && (
              <div className="rl-tutor-muted">收到第一条回答后保存在此处。</div>
            )}
            <div className="rl-notebook-list">
              {book.chats.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  aria-current={c.id === selected?.id}
                  onClick={() => select(c)}
                >
                  <strong>{c.title}</strong>
                  <span>
                    {c.turns.length} 轮 · {new Date(c.updated).toLocaleString()}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>偏好记忆</legend>
            <label>
              <input
                type="checkbox"
                checked={book.useMemory}
                onChange={(e) =>
                  change((n) => ({ ...n, useMemory: e.target.checked }))
                }
              />
              使用偏好记忆
            </label>
            <div className="rl-tutor-muted">
              只在开启后向此接口发送你保存的笔记，适用于该接口的普通会话。不会自动学习。请勿填写密钥。
            </div>
            <textarea
              aria-label="偏好笔记"
              maxLength={3000}
              value={memory}
              onChange={(e) => setMemory(e.target.value)}
              placeholder="例如，用中文解释策略，金额统一用 bb"
            />
            <div className="rl-tutor-row">
              <button
                type="button"
                disabled={!memory && !book.memory}
                onClick={() => {
                  setMemory("");
                  change((n) => ({ ...n, memory: "", useMemory: false }));
                }}
              >
                清除记忆
              </button>
              <button
                type="button"
                className="rl-tutor-primary"
                disabled={memory.trim() === book.memory || !memory.trim()}
                onClick={() => {
                  setMemory(memory.trim());
                  change((n) => ({ ...n, memory: memory.trim() }));
                }}
              >
                保存记忆
              </button>
            </div>
          </fieldset>
        </>
      )}
    </div>
  );
}
