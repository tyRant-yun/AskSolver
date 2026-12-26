import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useProductLocale } from "../../i18n/product-locale";
import { practiceStreet } from "../../i18n/practice-messages";
import { gameCall } from "./client";
import { connectAnalysis } from "../analysis/client";
import { z } from "zod";
import type { HandView, ResearchSource } from "./domain";
import {
  practiceSnapshotSchema,
  type PracticeSnapshot,
} from "./practice-snapshot";
import { practiceReviewSchema, type PracticeReview } from "./practice-evidence";
import { practiceGradeSchema } from "./practice-progress";
import {
  PracticeDecision,
  actualText,
  seatLabel,
  verdictText,
  type Row,
} from "./PracticeDecision";
import { PracticeFocus, type Drill } from "./PracticeProgress";
import s from "./PracticeReview.module.css";

const coachSupport = z.object({
  ok: z.literal(true),
  data: z.object({
    version: z.literal("coach-source/1"),
    practice: z.literal(true),
  }),
});
async function teachingAvailable() {
  // Only ask about the capability here. The coach will independently reload
  // the requested step after navigation and before an explicit send.
  const { token } = await connectAnalysis();
  const reply = await fetch("/api/research/agent", {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      "X-Riverline-Session": token,
    },
    body: JSON.stringify({ action: "source-capabilities" }),
  });
  return reply.ok && coachSupport.safeParse(await reply.json()).success;
}

function nodeUrl(r: PracticeReview) {
  if (
    !r.study ||
    r.indexPath === null ||
    !["exact", "off-tree"].includes(r.coverage)
  )
    return;
  return (
    "/solver/real?" +
    new URLSearchParams({
      offlineStudy: "study-" + r.study.studyId,
      offlineProfile: "solutions",
      offlinePath: r.indexPath,
      offlineSeat: String(r.seat),
    })
  );
}

async function readStep(
  snapshot: PracticeSnapshot,
  decision: number,
  cancellationId: string,
  signal: AbortSignal,
): Promise<Row> {
  const input = { handId: snapshot.handId, decision, cancellationId };
  const a = snapshot.actions[decision];
  const grade =
    a.actor === snapshot.hero && snapshot.root.study && !snapshot.repeat;
  const row = grade
    ? practiceGradeSchema.parse(
        await gameCall("game_practice_grade", input, 0, signal),
      )
    : {
        review: practiceReviewSchema.parse(
          await gameCall("game_practice_review", input, 0, signal),
        ),
      };
  const r = row.review;
  if (
    r.decision !== decision ||
    r.handId !== snapshot.handId ||
    r.revision !== snapshot.revision ||
    r.rootHash !== snapshot.rootHash ||
    r.seat !== a.actor ||
    r.hero !== snapshot.hero ||
    r.combo !== snapshot.combos[a.actor] ||
    JSON.stringify(a) !== JSON.stringify(r.actual) ||
    r.board.join() !== snapshot.board.slice(0, a.street + 2).join() ||
    JSON.stringify(r.prefix) !==
      JSON.stringify(snapshot.actions.slice(0, decision))
  )
    throw Error("Review does not match the hand / 复盘数据与原手不一致");
  return row;
}

type Controls = {
  en: boolean;
  locked: boolean;
  repeat: (id: Drill, fresh?: boolean) => void;
  command: (task: () => Promise<void>) => Promise<void>;
};
function HandReview({
  target,
  locked,
  command,
  repeat,
  en,
}: Controls & { target: Drill }) {
  const [snapshot, setSnapshot] = useState<PracticeSnapshot>(),
    [selected, select] = useState(target.decision);
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [failure, setFailure] = useState(""),
    [paused, pause] = useState(false),
    [attempt, retry] = useState(0);
  const controller = useRef<AbortController | null>(null),
    active = useRef<HTMLButtonElement>(null);
  const saved = useRef<{ snapshot?: PracticeSnapshot; rows: Map<number, Row> }>(
    { rows: new Map() },
  );
  const navigate = useNavigate();
  const { handId, decision: first } = target;
  useEffect(() => {
    const job = new AbortController();
    controller.current = job;
    const signal = job.signal;
    const cache = saved.current;
    let key: string | undefined;
    const cancel = () => {
      if (key)
        void gameCall("game_practice_cancel", {
          handId,
          cancellationId: key,
        }).catch(() => {
          if (controller.current === job)
            setFailure(
              en
                ? "Cancellation could not be confirmed."
                : "未能确认取消，可重新读取进度。",
            );
        });
    };
    signal.addEventListener("abort", cancel, { once: true });
    pause(false);
    setFailure("");
    void (async () => {
      const snap =
        cache.snapshot ??
        practiceSnapshotSchema.parse(
          await gameCall("game_practice_snapshot", { handId }, 0, signal),
        );
      signal.throwIfAborted();
      if (snap.handId !== handId || !snap.actions[first])
        throw Error(en ? "Decision missing" : "原决定不存在");
      cache.snapshot = snap;
      setSnapshot(snap);
      // Always show the requested decision first. Walk the actual line in
      // order after it. One outstanding evaluation per hand keeps CPU bounded.
      const order = [
        first,
        ...snap.actions.map((_, i) => i).filter((i) => i !== first),
      ];
      for (const i of order) {
        if (cache.rows.has(i)) continue;
        signal.throwIfAborted();
        key = crypto.randomUUID();
        const row = await readStep(snap, i, key, signal);
        key = undefined;
        signal.throwIfAborted();
        cache.rows.set(i, row);
        setRows((previous) => ({ ...previous, [i]: row }));
      }
    })().catch((e: unknown) => {
      key = undefined;
      if (!signal.aborted)
        setFailure(
          e instanceof Error
            ? e.message
            : en
              ? "Review unavailable."
              : "无法读取复盘。",
        );
    });
    return () => {
      job.abort();
      controller.current = null;
    };
  }, [attempt, handId, first, en]);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [selected, snapshot]);
  const row = rows[selected],
    r = row?.review,
    origin = r && nodeUrl(r);
  const hero = snapshot?.actions[selected].actor === snapshot?.hero;
  const done = Object.keys(rows).length;
  const pending =
    snapshot && done < snapshot.actions.length && !failure && !paused;
  const targetStep = { handId, decision: selected };
  function interrupt() {
    controller.current?.abort();
    pause(true);
  }
  function askCoach() {
    void command(async () => {
      if (!(await teachingAvailable()))
        throw Error(
          en
            ? "Coaching is not enabled on this host. The local review is still available."
            : "当前主机尚未启用练习讲解。仍可查看本机复盘。",
        );
      if (controller.current)
        navigate("/solver/real", { state: { coachTeaching: targetStep } });
    });
  }
  function rebuild() {
    interrupt();
    void command(async () => {
      const source = await gameCall<ResearchSource>(
        "game_research",
        targetStep,
      );
      if (
        !source.eligible ||
        source.handId !== handId ||
        source.sequence !== selected
      )
        throw Error(en ? "The hand does not match." : "研究与原牌局不符。");
      if (!controller.current) return;
      navigate(
        "/solver/real?" +
          new URLSearchParams({ source: source.id, from: "hu-practice" }),
      );
    });
  }
  return (
    <>
      <div className={s.status}>
        <span role="status">
          {snapshot
            ? "#" +
              snapshot.number +
              " · " +
              done +
              " / " +
              snapshot.actions.length
            : en
              ? "Opening hand…"
              : "正在读取原手…"}
          {paused ? (en ? " · Paused" : " · 已暂停") : ""}
        </span>
        {failure && (
          <span role="alert" title={failure}>
            {failure}
          </span>
        )}
        {pending ? (
          <button onClick={interrupt} disabled={locked}>
            {en ? "Pause review" : "暂停复盘"}
          </button>
        ) : (
          (failure || paused) && (
            <button disabled={locked} onClick={() => retry((n) => n + 1)}>
              {en ? "Resume review" : "继续复盘"}
            </button>
          )
        )}
        <small>
          {en
            ? "Eligible decisions count locally. Gaps are never added across steps."
            : "可评分决定计入本机进度。各步 EV 差不相加。"}
        </small>
      </div>
      {snapshot ? (
        <div className={s.body}>
          <nav
            aria-label={en ? "Hand decisions" : "复盘行动线"}
            className={s.steps}
          >
            {snapshot.actions.map((a, i) => (
              <button
                key={i}
                ref={i === selected ? active : undefined}
                disabled={locked}
                aria-pressed={i === selected}
                aria-label={
                  (en ? "Step " + (i + 1) : "第 " + (i + 1) + " 步") +
                  " · " +
                  seatLabel(a.actor) +
                  " · " +
                  actualText(a, en)
                }
                onClick={() => select(i)}
              >
                <small>
                  {i + 1}　{practiceStreet(a.street)} · {seatLabel(a.actor)}{" "}
                  {a.actor === snapshot.hero ? (en ? " · You" : " · 你") : ""}
                </small>
                <b>{actualText(a, en)}</b>
                <span data-loss={rows[i]?.review.verdict === "loss"}>
                  {rows[i] ? verdictText(rows[i].review, en) : "…"}
                </span>
              </button>
            ))}
          </nav>
          <section
            key={selected}
            className={s.detail}
            aria-label={en ? "Decision evidence" : "决策依据"}
          >
            <PracticeDecision
              snapshot={snapshot}
              decision={selected}
              row={row}
              en={en}
            />
          </section>
        </div>
      ) : (
        <div className={s.body} />
      )}
      <footer className={s.footer}>
        <button
          disabled={locked || !origin}
          onClick={() => {
            if (origin) navigate(origin);
          }}
        >
          {en ? "Open original node" : "打开原研究"}
        </button>
        <button disabled={locked || !snapshot} onClick={rebuild}>
          {en ? "Rebuild & check" : "预检重建"}
        </button>
        <button disabled={locked || !r || !hero} onClick={askCoach}>
          {en ? "Ask coach" : "请教练讲解"}
        </button>
        <button
          disabled={locked || !snapshot}
          onClick={() => {
            interrupt();
            repeat(targetStep, true);
          }}
        >
          {en ? "Fresh deal" : "同范围新发牌"}
        </button>
        <button
          disabled={locked || !snapshot || !hero}
          className={s.main}
          onClick={() => {
            interrupt();
            repeat(targetStep);
          }}
        >
          {en ? "Replay from here" : "从这一步重练"}
        </button>
      </footer>
    </>
  );
}
export function PracticeReviewDialog({
  initial,
  onClose,
  onStart,
}: {
  initial?: Drill;
  onClose: () => void;
  onStart: (hand: HandView) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { locale } = useProductLocale(),
    en = locale === "en";
  const [locked, setLocked] = useState(false),
    [error, setError] = useState("");
  const [target, setTarget] = useState(initial),
    [focus, setFocus] = useState(!initial);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  async function command(task: () => Promise<void>) {
    if (locked) return;
    setLocked(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : en
            ? "Operation failed."
            : "操作失败。",
      );
    } finally {
      setLocked(false);
    }
  }
  function repeat({ handId, decision }: Drill, fresh = false) {
    void command(async () => {
      const next = await gameCall<HandView>(
        "game_practice_repeat",
        fresh
          ? { handId, mode: "fresh" }
          : { handId, mode: "decision", decision },
      );
      if (ref.current?.open) onStart(next);
    });
  }
  function switchTab(toFocus: boolean) {
    setFocus(toFocus);
    setError("");
  }
  return (
    <dialog
      className={s.dialog}
      ref={ref}
      aria-label={en ? "Decision review" : "逐步复盘"}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) onClose();
      }}
    >
      <header>
        {target && (
          <button
            disabled={locked}
            aria-pressed={!focus}
            onClick={() => switchTab(false)}
          >
            {en ? "Decision review" : "逐步复盘"}
          </button>
        )}
        <button
          disabled={locked}
          aria-pressed={focus}
          onClick={() => switchTab(true)}
        >
          {en ? "Training focus" : "练习重点"}
        </button>
        <span role="status">
          {locked ? (en ? "Please wait…" : "处理中…") : ""}
        </span>
        <button disabled={locked} onClick={onClose}>
          {en ? "Close" : "关闭"}
        </button>
      </header>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      {focus || !target ? (
        <PracticeFocus
          en={en}
          onReview={(id) => {
            setTarget(id);
            switchTab(false);
          }}
          onRepeat={repeat}
          locked={locked}
          setLocked={setLocked}
        />
      ) : (
        <HandReview
          key={target.handId}
          target={target}
          en={en}
          locked={locked}
          repeat={repeat}
          command={command}
        />
      )}
    </dialog>
  );
}
