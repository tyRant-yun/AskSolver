import { AgentServiceNotice } from "./AgentServiceNotice";
import { addGoal } from "./coach-drill";
import { useProductLocale } from "../../i18n/product-locale";
import { aiUi } from "../../i18n/ai-messages";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type {
  Notebook,
  Conversation,
  SavedTurn,
} from "../../../contracts/research-notebook";
import { readNotebook, writeNotebook } from "./notebook-client";
import "./agent-notebook.css";

function failure(e: unknown) {
  return e instanceof Error ? e.message : aiUi("无法同步本机会话。");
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
        ? !old ||
          (!old.turns.length &&
            ["空会话", "Empty conversation"].includes(old.title))
          ? turns[0].question.slice(0, 60)
          : old.title
        : aiUi("空会话");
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
  recovery?: ReactNode;
  trainingGoal?: string;
  select: (chat?: Conversation | null) => void;
};

export function AgentNotebook({ data, scope, selected, select, recovery, trainingGoal }: Props) {
  const { book, error, change, reload } = data;
  const en=useProductLocale().locale==="en";
  const initial=book?.memory??"";
  const draft=trainingGoal?addGoal(initial,trainingGoal):initial;
  const [memory, setMemory] = useState(draft??initial);
  const editor=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{
    if(trainingGoal){
      editor.current?.focus({preventScroll:true});
      editor.current?.scrollIntoView({block:"center"});
      editor.current?.setSelectionRange(initial.length,draft?.length??initial.length);
    }
  },[]);
  const [title, setTitle] = useState(selected?.title ?? "");
  const [confirmDelete, confirm] = useState(false);
  const full = book && book.chats.length >= 80;

  return (
    <div className="rl-tutor-scroll rl-notebook">
      <div className="rl-notebook-page">
        <header className="rl-notebook-heading">
          <div>
            <span className="rl-notebook-eyebrow">{aiUi("研究助手")}</span>
            <h2>{aiUi("会话与记忆")}</h2>
          </div>
          {book && (
            <span className="rl-notebook-chip" data-enabled={book.useMemory}>
              {book.useMemory ? aiUi("记忆已启用") : aiUi("记忆未启用")}
            </span>
          )}
        </header>
        <div className="rl-notebook-summary">
          <div>
            <small>{aiUi("本机保存 · 当前接口")}</small>
            <strong title={scope}>
              {scope || aiUi("请先填写有效的接口地址")}
            </strong>
          </div>
          <div className="rl-notebook-actions">
            <button
              type="button"
              className="rl-tutor-primary"
              disabled={!book || !!error || full}
              onClick={() => select()}
            >
              {aiUi("新建会话")}
            </button>
            <button type="button" onClick={() => select(null)}>
              {aiUi("临时会话")}
            </button>
          </div>
        </div>
        {recovery}
        {error ? (
          <div role="alert" className="rl-notebook-alert">
            <AgentServiceNotice message={error} /> {aiUi("已停止保存。")}
            <button
              type="button"
              onClick={() => {
                select();
                reload();
              }}
            >
              {aiUi("放弃未保存更改并重新读取")}
            </button>
          </div>
        ) : !book ? (
          <div role="status">{scope && aiUi("正在读取会话…")}</div>
        ) : (
          <>
            {full && (
              <div role="alert" className="rl-notebook-alert">
                {aiUi("最多保存 80 个会话。请删除旧会话或使用临时会话。")}
              </div>
            )}
            <div className="rl-notebook-grid">
              <div className="rl-notebook-history">
                <fieldset className="rl-notebook-card">
                  <legend>
                    {aiUi("本机会话 ·")} {book.chats.length}
                  </legend>
                  {!book.chats.length && (
                    <div className="rl-notebook-empty">
                      {aiUi("收到第一条回答后保存在此处。")}
                    </div>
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
                          {c.turns.length} {aiUi("轮 ·")}{" "}
                          {new Date(c.updated).toLocaleString()}
                        </span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                {selected && (
                  <details className="rl-notebook-manage">
                    <summary>{aiUi("管理当前会话")}</summary>
                    <div className="rl-notebook-rename">
                      <input
                        aria-label={aiUi("会话标题")}
                        value={title}
                        maxLength={100}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                      <button
                        type="button"
                        disabled={
                          !title.trim() || title.trim() === selected.title
                        }
                        onClick={() =>
                          change((n) => ({
                            ...n,
                            chats: n.chats.map((c) =>
                              c.id === selected.id
                                ? { ...c, title: title.trim() }
                                : c,
                            ),
                          }))
                        }
                      >
                        {aiUi("重命名")}
                      </button>
                    </div>
                    <div className="rl-notebook-actions">
                      <button
                        type="button"
                        disabled={full || confirmDelete}
                        onClick={() => {
                          const copy = {
                            ...selected,
                            id: crypto.randomUUID(),
                            title: (
                              aiUi("分叉 ·") +
                              " " +
                              selected.title
                            ).slice(0, 100),
                            updated: Date.now(),
                          };
                          change((n) => ({ ...n, chats: [copy, ...n.chats] }));
                          select(copy);
                        }}
                      >
                        {aiUi("分叉会话")}
                      </button>
                      {confirmDelete && (
                        <button type="button" onClick={() => confirm(false)}>
                          {aiUi("保留会话")}
                        </button>
                      )}
                      <button
                        type="button"
                        data-danger={confirmDelete}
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
                        {confirmDelete ? aiUi("确认删除") : aiUi("删除会话")}
                      </button>
                    </div>
                  </details>
                )}
              </div>
              <fieldset className="rl-notebook-card rl-notebook-memory">
                <legend>{aiUi("偏好记忆")}</legend>
                <label className="rl-notebook-switch">
                  <input
                    type="checkbox"
                    checked={book.useMemory}
                    onChange={(e) =>
                      change((n) => ({ ...n, useMemory: e.target.checked }))
                    }
                  />
                  <span>{aiUi("使用偏好记忆")}</span>
                </label>
                <p className="rl-notebook-note">
                  {aiUi(
                    "开启后向当前接口发送已保存笔记；不会自动学习，请勿填写密钥。",
                  )}
                </p>
                {trainingGoal && draft===undefined&&<div role="alert">{en?"No space left. Goal was not added. ":"笔记空间不足，未加入目标。"}{trainingGoal}</div>}
                {trainingGoal&&memory!==book.memory&&<p role="status">{en?"Unsaved draft. Review it before saving.":"草稿未保存，请核对后再保存。"}</p>}
                <textarea ref={editor}
                  aria-label={aiUi("偏好笔记")}
                  maxLength={3000}
                  value={memory}
                  onChange={(e) => setMemory(e.target.value)}
                  placeholder={aiUi("例如，用中文解释策略，金额统一用 bb")}
                />
                <div className="rl-notebook-actions">
                  <button
                    type="button"
                    disabled={!memory && !book.memory}
                    onClick={() => {
                      setMemory("");
                      change((n) => ({ ...n, memory: "", useMemory: false }));
                    }}
                  >
                    {aiUi("清除记忆")}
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
                    {aiUi("保存记忆")}
                  </button>
                </div>
              </fieldset>
            </div>
          </>
        )}
        <details className="rl-notebook-rules">
          <summary>{aiUi("会话保存规则")}</summary>
          {aiUi(
            "普通会话按接口地址保存在本机。临时会话不保存、不使用记忆。切换会话会放弃未确认方案和草稿。",
          )}
        </details>
      </div>
    </div>
  );
}
