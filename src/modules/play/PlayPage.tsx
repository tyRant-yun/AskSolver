import { useProductLocale } from "../../i18n/product-locale";
import { practiceUi, practiceStreet } from "../../i18n/practice-messages";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Board } from "../../shared/ui";
import { takePractice, type PracticeRangeInput } from "../analysis/studio-practice-transfer";
import { practiceEntry } from "./practice-links";
import { HistoryReview } from "./HistoryReview";
import type { HistorySeed } from "./history-record";
import { DailyPractice } from "./DailyPractice";
import { drillQuestionSchema, type DrillQuestion } from "./practice-drills";
import type { PracticeTuning } from "./practice";
import { PracticeSetup } from "./PracticeSetup";
import { opponentLabel } from "./PracticeOpponent";
import { CancelPracticeAction, PracticePause, StudySizes } from "./PracticePolicyControls";
import { PracticeReviewDialog } from "./PracticeReview";
import type { Drill } from "./PracticeProgress";
import { ReplayControls } from "./ReplayControls";
import { handResult, handTime } from "./hand-history";
import { gameCall, PracticeActionCancelled } from "./client";
import { downloadHandBackup, handImportLimit } from "./hand-backup";
import { positions } from "./domain";
import type {
  HandSummary,
  HandView,
  LegalAction,
  PublicFrame,
  ResearchSource,
} from "./domain";
import { optimisticAction } from "./optimistic-action";
import { usePlayback } from "./presentation";
import { canRetrySolverPause, solverPauseDescription } from "./solver-pause";
import { trainingDepths } from "./stack-profile";
import type { TrainingDepth } from "./stack-profile";
import s from "./HuPlay.module.css";
import { SixmaxPractice } from "./SixmaxPractice";
import { sixmaxUrl } from "./sixmax-practice";

const opponent = "baseline-heuristic/1";
const actionName = (kind: string) =>
  ({
    check: practiceUi("过牌"),
    fold: practiceUi("弃牌"),
    call: practiceUi("跟注"),
    raise: practiceUi("下注/加注至"),
  })[kind] ?? kind;
const amount = (n: number) => (n / 100).toFixed(n % 100 ? 2 : 0) + " bb";
const isHu = (hand: HandSummary | HandView) => hand.players === 2 && !hand.sng;
const unfinished = (hand: HandSummary | HandView) =>
  !hand.complete && !hand.stopped;
const position = (view: HandView, seat: number) =>
  view.practice
    ? ["OOP", "IP"][seat]
    : (view.session?.positions ?? positions(view.players))[seat];
const handUrl = (id: string, decision?: number) => {
  const params = new URLSearchParams({ hand: id });
  if (decision !== undefined) params.set("decision", String(decision));
  return "/play?" + params;
};
function parseAmount(text: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(text))
    throw Error(practiceUi("输入非负金额，最多两位小数。"));
  const [whole, fraction = ""] = text.split(".");
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(value)) throw Error(practiceUi("下注额无效。"));
  return value;
}
function playFrameLabel(frame?: PublicFrame) {
  if (!frame) return practiceUi("正在准备下一步");
  if (frame.kind === "player-acted") {
    const action = frame.view.events.at(-1);
    return action
      ? actionName(action.kind) +
          (frame.amount ? " " + amount(frame.amount) : "")
      : practiceUi("行动已确认");
  }
  return (
    (
      {
        "bets-collected": practiceUi("筹码收入底池"),
        "board-dealt": practiceStreet(frame.view.street) + practiceUi("发牌"),
        "cards-tabled": practiceUi("公开亮牌"),
        "uncalled-returned": practiceUi("退还未跟注筹码"),
        "pot-awarded": practiceUi("派发底池"),
        "hand-closed": practiceUi("本手结算"),
      } as Record<string, string>
    )[frame.kind] ?? practiceUi("牌局推进中")
  );
}

function HuPlayTable({
  view,
  replaying,
  acting,
  cue,
}: {
  view?: HandView;
  replaying: boolean;
  acting?: number;
  cue?: string;
}) {
  const { locale } = useProductLocale();
  const awarded = view?.complete && !replaying ? view.practice?.result?.awardedCbb : undefined;
  const potLabel = awarded !== undefined
    ? locale === "en" ? "Pot awarded" : "已分配底池"
    : replaying ? practiceUi("行动前底池") : practiceUi("总底池");
  return (
    <section
      className={s.table}
      aria-label={practiceUi("当前牌桌")}
      data-players="2"
    >
      <div className={s.felt} aria-hidden="true" />
      <div className={s.community}>
        <span className={s.potCaption}>
          {potLabel}
        </span>
        <strong
          aria-label={
            view
              ? potLabel + " " + amount(awarded ?? view.pot)
              : practiceUi("总底池待开局")
          }
        >
          {view ? amount(awarded ?? view.pot) : "—"}
        </strong>
        <div className={s.board} aria-label={practiceUi("公共牌")}>
          <Board cards={view?.board ?? []} />
          {Array.from(
            { length: Math.max(0, 5 - (view?.board.length ?? 0)) },
            (_, i) => (
              <i key={i} className={s.slot} aria-hidden="true" />
            ),
          )}
        </div>
        <span className={s.street}>
          {view
            ? practiceStreet(view.street)
            : replaying
              ? practiceUi("行动前状态待载入")
              : practiceUi("等待发牌")}
        </span>
      </div>
      {(["opponent", "hero"] as const).map((side) => {
        const user = side === "hero";
        const seat = view ? (user ? view.hero : 1 - view.hero) : undefined;
        const active =
          view && seat !== undefined ? view.active[seat] : undefined;
        const cards =
          view && seat !== undefined
            ? user
              ? view.heroCards
              : view.revealed[seat]
            : undefined;
        const isActing =
          seat !== undefined &&
          view &&
          !view.complete &&
          (acting ?? view.actor) === seat;
        return (
          <div
            className={s.seat}
            data-side={side}
            data-acting={!!isActing}
            key={side}
          >
            <div
              className={s.hole}
              aria-label={
                user ? practiceUi("你的底牌") : practiceUi("对手底牌")
              }
            >
              {cards?.length ? (
                <Board cards={cards} />
              ) : (
                <span
                  className={s.backs}
                  aria-label={
                    view ? practiceUi("底牌未公开") : practiceUi("待发底牌")
                  }
                >
                  <i />
                  <i />
                </span>
              )}
            </div>
            <div className={s.seatInfo}>
              <span className={s.seatName}>
                {user
                  ? practiceUi("你")
                  : view?.practice
                    ? view.practice.experiment && view.practice.opponent === "policy"
                      ? (locale === "en" ? "Experiment" : "偏差对手")
                      : opponentLabel(view.practice.opponent, locale === "en")
                    : practiceUi("练习对手")}
                <b>{view && seat !== undefined ? position(view, seat) : "—"}</b>
              </span>
              <strong>
                {view && seat !== undefined ? amount(view.stacks[seat]) : "—"}
              </strong>
              <small>
                {isActing
                  ? replaying
                    ? practiceUi("原手行动方")
                    : cue ||
                      (user ? practiceUi("轮到你") : practiceUi("正在行动"))
                  : active === false && !view?.complete
                    ? practiceUi("已弃牌")
                    : view && seat !== undefined && view.bets[seat] > 0
                      ? practiceUi("本街投入") + " " + amount(view.bets[seat])
                      : view?.complete
                        ? practiceUi("已结算")
                        : " "}
              </small>
            </div>
          </div>
        );
      })}
    </section>
  );
}

type SetupEntry =
  | { kind: "manual" }
  | { kind: "range"; input: PracticeRangeInput }
  | { kind: "history"; value: { seed: HistorySeed; combo: string } }
  | { kind: "teaching"; value: Extract<PracticeTuning, { kind: "teacher" }> };

export function PlayPage() {
  const location = useLocation();
  const q = new URLSearchParams(location.search);
  if (
    q.get("table") === "6" &&
    [...q.keys()].every(
      (key) =>
        ["table", "hand", "decision"].includes(key) && q.getAll(key).length === 1,
    )
  )
    return (
      <SixmaxPractice
        key={q.get("hand") ?? (q.has("decision") ? "invalid" : "latest")}
      />
    );
  return <HeadsUpPractice />;
}

function HeadsUpPractice() {
  const { locale } = useProductLocale();
  const helpRef = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate(),
    location = useLocation();
  const params = new URLSearchParams(location.search);
  const selected = params.get("hand");
  const rawDecision = params.get("decision");
  // A local dialog belongs to this navigation only. Never restore a consumed
  // ticket, previous history or training profile from another entry.
  const [local, setLocal] = useState<{ key: string; entry: SetupEntry }>();
  const setup = local?.key === location.key ? local.entry : undefined;
  function openSetup(entry: SetupEntry) {
    setLocal({ key: location.key, entry });
  }
  useEffect(() => {
    setLocal((v) => v?.key === location.key ? v : undefined);
  }, [location.key]);
  const [daily, setDaily] = useState<{ initial?: DrillQuestion }>();
  const [offline, setOffline] = useState(false);

  const [review, setReview] = useState<{ target?: Drill; route: string }>();
  const [confirmStop, setConfirmStop] = useState<string>();
  const [hand, setHand] = useState<HandView>();
  const [history, setHistory] = useState<HandSummary[]>([]);
  const [blockedLegacy, setBlockedLegacy] = useState<HandSummary>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [backupMessage, setBackupMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [timeline, setTimeline] = useState<"actions" | "hands">("actions");
  const [depth, setDepth] = useState<TrainingDepth>(100);
  const [seatChoice, setSeatChoice] = useState<"rotate" | "bb" | "sb">(
    "rotate",
  );
  const [raise, setRaise] = useState("");
  const [pending, setPending] = useState<{
    frame: PublicFrame;
    label: string;
    requestId?: string;
  }>();
  const [needsSync, setNeedsSync] = useState(false);
  const activeStep = useRef<HTMLButtonElement>(null);
  const [retrySnapshot, setRetrySnapshot] = useState(0);
  const reviewCache = useRef(new Map<string, HandView>());
  const [snap, setSnap] = useState<{ key: string; view: HandView }>();
  const [snapshotError, setSnapshotError] = useState("");
  const playback = usePlayback(setError);
  const mounted = useRef(false),
    inFlight = useRef(false),
    activeRoute = useRef(location.search);
  activeRoute.current = location.search;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    playback.cancel(false);
    let alive = true;
    setLoading(true);
    setError("");
    setNotice("");
    setNeedsSync(false);
    setPending(undefined);
    setHand((old) => (old?.id === selected ? old : undefined));
    void (async () => {
      const question = await gameCall("game_drill_get");
      if (!alive) return;
      if (question) {
        setHand(undefined);
        setHistory([]);
        setDaily({ initial: drillQuestionSchema.parse(question) });
        return;
      }
      const list = await gameCall<HandSummary[]>("game_list");
      if (!alive) return;
      const recent = list.filter(isHu);
      setHistory(recent);
      const newest = list[0];
      const legacy =
        newest && !isHu(newest) && unfinished(newest) ? newest : undefined;
      setBlockedLegacy(legacy);
      const activeHu = recent.find(unfinished);
      // A filtered record may be older than the 100 most recent hands.
      // game_get still enforces the active-hand restriction.
      if (activeHu && selected && selected !== activeHu.id) {
        setNotice(practiceUi("请先完成正在进行的 HU 手牌，再查看历史。"));
      }
      const id = activeHu?.id ?? selected ?? recent[0]?.id;
      if (
        legacy?.players === 6 &&
        selected === legacy.id &&
        !practiceEntry(params)
      ) {
        navigate(sixmaxUrl(legacy.id), { replace: true });
        return;
      }
      if (!id || legacy) return;
      const next = await gameCall<HandView>("game_get", { handId: id });
      if (!alive) return;
      if (!isHu(next)) {
        if (next.players === 6 && selected === id && !practiceEntry(params)) {
          navigate(
            sixmaxUrl(
              id,
              rawDecision && /^\d+$/.test(rawDecision)
                ? Number(rawDecision)
                : undefined,
            ),
            { replace: true },
          );
          return;
        }
        setNotice(practiceUi("这手不属于标准 HU 练习，记录仍保留。"));
        return;
      }

      setHand(next);
      setDepth(next.stackBb ?? 100);
      setSeatChoice(
        next.session?.mode === "fixed"
          ? next.session.fixedPosition === 0
            ? "bb"
            : "sb"
          : "rotate",
      );
      setRaise("");
    })()
      .catch((cause) => {
        if (alive)
          setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selected, refresh]);

  const seek = useCallback(
    (sequence: number) => {
      if (!hand?.complete) return;
      setTimeline("actions");
      navigate(handUrl(hand.id, hand.events[sequence] ? sequence : undefined), {
        replace: true,
        state: location.state,
      });
    },
    [hand, navigate, location.state],
  );
  const namedDecision =
    rawDecision !== null && /^\d+$/.test(rawDecision)
      ? Number(rawDecision)
      : undefined;
  const chosen =
    hand?.complete && namedDecision !== undefined && hand.events[namedDecision]
      ? namedDecision
      : undefined;
  const event = chosen !== undefined ? hand?.events[chosen] : undefined;
  const snapKey =
    chosen !== undefined && hand
      ? [hand.id, hand.revision, chosen].join(":")
      : undefined;
  useEffect(() => {
    reviewCache.current.clear();
  }, [hand?.id, hand?.revision]);
  useEffect(() => {
    setSnapshotError("");
    setSnap(undefined);
    if (!hand?.complete || chosen === undefined || !snapKey) return;
    const cached = reviewCache.current.get(snapKey);
    if (cached) {
      setSnap({ key: snapKey, view: cached });
      return;
    }
    let active = true;
    // Scrubbing can cross many actions before the rules engine replies.
    const timer = window.setTimeout(() => {
      void gameCall<HandView>("game_review", {
        handId: hand.id,
        decision: chosen,
      })
        .then((value) => {
          if (!active) return;
          reviewCache.current.set(snapKey, value);
          setSnap({ key: snapKey, view: value });
        })
        .catch((cause) => {
          if (active)
            setSnapshotError(
              cause instanceof Error ? cause.message : String(cause),
            );
        });
    }, 60);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [snapKey, chosen, hand?.id, hand?.complete, retrySnapshot]);
  useEffect(() => {
    activeStep.current?.scrollIntoView({ block: "nearest" });
  }, [snapKey, timeline]);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof Error ? cause.message : practiceUi("操作失败"),
        );
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const canOpen =
    !offline &&
    !daily &&
    !loading &&
    !busy &&
    !playback.playing &&
    !blockedLegacy &&
    (!hand || !unfinished(hand));
  const ticket = location.state?.rangePractice;
  const consumed = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (loading || typeof ticket !== "string" || consumed.current === ticket) return;
    consumed.current = ticket;
    const input = takePractice(ticket);
    // Only an explicit Range Studio jump to plain /play can use a ticket.
    // Pinned study and review links validate their own identity.
    if (location.search || error) return;
    if (input && canOpen && !review && !setup) {
      setLocal({ key: location.key, entry: { kind: "range", input } });
    } else {
      setNotice(!canOpen
        ? (locale === "en"
            ? "Finish the current hand or exercise before reopening Range Studio."
            : "有未完成的牌局或练习。完成后请从范围分析重新进入练习。")
        : (locale === "en"
            ? "The range selection expired. Reopen Range Studio."
            : "本次范围选择已失效，请从范围分析重新进入练习。"));
    }
  }, [ticket, loading, location.key, location.search, canOpen, error, locale, review, setup]);
  const link = practiceEntry(params);
  const linkedStudy = canOpen && !error && link?.kind === "study" ? link : undefined;
  const linkedStep = canOpen && !error && link?.kind === "review" && hand?.practice &&
    hand.complete && hand.id === link.handId && chosen === link.decision ? link : undefined;
  const linkProblem = !loading && !error && (link?.kind === "invalid" ||
    (link?.kind === "review" && canOpen && !linkedStep));
  // A freshly dealt hand is rendered before game_get revalidates the route.
  // Never let that response replace a player’s amount or a newer action.
  const canAct =
    !loading &&
    !!hand &&
    unfinished(hand) &&
    !hand.solverPause &&
    !hand.practice?.pause &&
    hand.actor === hand.hero &&
    !busy &&
    !playback.playing &&
    !needsSync;
  const updateHand = (next: HandView) => {
    setHand(next);
    setHistory((old) =>
      old.map((row) =>
        row.id === next.id
          ? {
              ...row,
              complete: next.complete,
              stopped: next.stopped,
              paused: !!next.solverPause || !!next.practice?.pause,
              ...(next.practice ? { practice: next.practice } : {}),
              decisions: next.decisions.length,
              marked: next.marks.length,
              net: next.complete ? handNet(next) : null,
            }
          : row,
      ),
    );
  };
  function handNet(h: HandView) {
    return h.practice?.result?.netCbb[h.hero] ?? h.payoffs[h.hero];
  }
  function openSpot(next: HandView) {
    setReview(undefined);
    setLocal(undefined);
    setTimeline("actions");
    setRaise("");
    setHand(next);
    if (next.id !== selected) setLoading(true);
    navigate(handUrl(next.id));
  }
  function dealNext(mode: "fresh" | "swap") {
    if (!hand?.practice || !canOpen) return;
    const route = activeRoute.current;
    void run(async () => {
      const next = await gameCall<HandView>("game_practice_repeat", {
        handId: hand.id,
        mode,
      });
      if (mounted.current && activeRoute.current === route) openSpot(next);
    });
  }
  async function openHand() {
    if (!canOpen) return;
    const prev = activeRoute.current;
    const positionMode = seatChoice === "rotate" ? "rotate" : "fixed";
    const fixedPosition = seatChoice === "sb" ? 1 : 0;
    const matches =
      hand?.complete &&
      history[0]?.id === hand.id &&
      hand.session?.botId === opponent &&
      hand.stackBb === depth &&
      hand.session.mode === positionMode &&
      hand.session.fixedPosition === fixedPosition;
    const next = matches
      ? await gameCall<HandView>("game_next", { handId: hand.id })
      : await gameCall<HandView>("game_create", {
          players: 2,
          mode: "practice",
          stackBb: depth,
          positionMode,
          fixedPosition,
          botId: opponent,
        });
    if (!mounted.current || activeRoute.current !== prev) return;
    setRaise("");
    setTimeline("actions");
    // Play the opening transition before navigation resets the playback hook.
    await playback.play(next, () => {
      if (mounted.current && activeRoute.current === prev) updateHand(next);
    });
    if (!mounted.current || activeRoute.current !== prev) return;
    if (next.id !== selected) setLoading(true);
    navigate(handUrl(next.id));
  }
  async function act(action: LegalAction) {
    if (!hand || !canAct) return;
    setConfirmStop(undefined);
    const before = hand;
    const route = activeRoute.current;
    const current = () => mounted.current && activeRoute.current === route;
    let value: number | undefined;
    if (action.kind === "raise") {
      if ((before.practice?.sizesCbb || before.practice?.riverChoicesCbb) && !raise.trim()) return;
      value = parseAmount(raise || String((action.min ?? 0) / 100));
      if (
        action.min === undefined ||
        action.max === undefined ||
        value < action.min ||
        value > action.max
      )
        throw Error(practiceUi("金额必须在当前合法的下注区间内。"));
    }
    const frame = optimisticAction(before, action, value);
    const requestId = before.practice && before.practice.origin !== "study"
      ? crypto.randomUUID()
      : undefined;
    setNotice("");
    setPending({
      frame,
      requestId,
      label:
        actionName(action.kind) +
        (frame.amount ? " " + amount(frame.amount) : ""),
    });
    try {
      const next = await gameCall<HandView>("game_act", {
        ...(requestId ? { requestId } : {}),
        handId: before.id,
        handRevision: before.revision,
        kind: action.kind,
        ...(value === undefined ? {} : { amount: value }),
      });
      if (!current()) return;
      setRaise("");
      const publish = () => {
        updateHand(next);
        setPending(undefined);
      };
      // Reduced-motion CSS can remove motion without skipping the readable action order.
      await playback.play(next, publish, {
        actor: before.hero,
        actionCount: before.events.length + 1,
      });
    } catch (cause) {
      if (!current()) return;
      setPending(undefined);
      setNeedsSync(true);
      try {
        const confirmed = await gameCall<HandView>("game_get", {
          handId: before.id,
        });
        if (current()) {
          updateHand(confirmed);
          setNeedsSync(false);
          if (cause instanceof PracticeActionCancelled && confirmed.revision === before.revision) {
            setNotice(locale === "en"
              ? "Action cancelled. Neither player’s chips have changed."
              : "已取消本次提交，双方筹码没有变化。");
            return;
          }
        }
      } catch {
        // The committed action must never be submitted again based on a lost reply.
      }
      if (current())
        throw Error(
          (cause instanceof Error
            ? cause.message
            : practiceUi("行动确认失败")) +
            (locale === "en"
              ? ". Check the current hand before continuing."
              : "。请核对当前手牌后继续。"),
        );
    }
  }
  async function sendToStudy() {
    if (
      !hand?.complete ||
      chosen === undefined ||
      !event ||
      event.street < 1 ||
      snap?.key !== snapKey
    )
      return;
    const route = activeRoute.current;
    const origin = await gameCall<ResearchSource>("game_research", {
      handId: hand.id,
      decision: chosen,
    });
    if (mounted.current && activeRoute.current === route) {
      if (origin.handId !== hand.id || origin.sequence !== chosen)
        throw Error(practiceUi("返回的研究来源与原手牌决定不一致。"));
      navigate(
        "/solver/real?" +
          new URLSearchParams({ source: origin.id, from: "hu-practice" }),
        { state: location.state?.fromRecords ? { viaRecords: true } : null },
      );
    }
  }
  async function exportHands() {
    setBackupMessage("");
    setBackupMessage(
      await downloadHandBackup("asksolver-hands-backup.json", locale),
    );
  }
  async function importHands(file: File) {
    setBackupMessage("");
    if (file.size > handImportLimit) throw Error(practiceUi("备份超过 1 MB。"));
    let backup: unknown;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      throw Error(
        locale === "en"
          ? "Cannot read this JSON backup. Choose another file."
          : "无法读取 JSON 备份，请重新选择文件。",
      );
    }
    const { importedHands, importedStudies } = await gameCall<{
      importedHands: number;
      importedStudies: number;
    }>("game_import", { backup });
    setBackupMessage(
      locale === "en"
        ? `Import complete · New hands ${importedHands} · New review sources ${importedStudies}`
        : `导入完成 · 新增 ${importedHands} 手牌谱、${importedStudies} 条复盘来源`,
    );
    setRefresh((value) => value + 1);
  }
  const hasSnapshot = !!snapKey && snap?.key === snapKey;
  const table = snapKey
    ? hasSnapshot
      ? snap.view
      : undefined
    : (playback.frame?.view ?? pending?.frame.view ?? hand);
  const timelineEvents = playback.playing
    ? (playback.frame?.view.events ?? pending?.frame.view.events ?? [])
    : (hand?.events ?? []);
  const raiseAction = hand?.legal.find((item) => item.kind === "raise");
  const mark = hand?.marks.includes(hand.events.length);
  const latestHu = history.find(unfinished);
  const researchReady = !!event && event.street >= 1 && hasSnapshot && !busy;
  const suggest =
    hand?.events.findIndex(
      (entry, index) => entry.street >= 1 && hand.marks.includes(index),
    ) ?? -1;
  const fallbackDecision =
    hand?.events.findIndex((entry) => entry.street >= 1) ?? -1;
  const preferred =
    suggest >= 0 ? suggest : fallbackDecision >= 0 ? fallbackDecision : 0;

  return (
    <main
      className={s.page}
      data-four-color
    >
      <header className={s.toolbar}>
        <div>
          <h1>{snapKey ? practiceUi("手牌回放") : practiceUi("单挑练习")}</h1>
          {hand?.practice?.repeatFrom !== undefined && (
            <small>
              {locale === "en" ? "Guided replay · ungraded" : "提示重练 · 不计分"}
            </small>
          )}
        </div>
        <div className={s.options} aria-label={practiceUi("开局与显示设置")}>
          <button
            disabled={busy || loading || playback.playing || !!latestHu || !!daily}
            onClick={() => navigate(sixmaxUrl())}
          >
            {locale === "en" ? "Six-max" : "六人桌"}
          </button>
          {location.state?.fromRecords && (
            <button disabled={busy} onClick={() => navigate(-1)}>
              {practiceUi("返回手牌记录")}
            </button>
          )}
          <span className={s.training}>
            {hand?.practice
              ? locale === "en"
                ? "Preflop setup"
                : "翻前开局设置"
              : practiceUi("虚拟筹码 · 0.5 / 1 bb")}
          </span>
          <label>
            {practiceUi("筹码")}
            <select
              aria-label={practiceUi("起始筹码")}
              disabled={!canOpen}
              value={depth}
              onChange={(e) =>
                setDepth(Number(e.target.value) as TrainingDepth)
              }
            >
              {trainingDepths.map((n) => (
                <option key={n} value={n}>
                  {n} bb
                </option>
              ))}
            </select>
          </label>
          <label>
            {practiceUi("位置")}
            <select
              aria-label={practiceUi("练习位置")}
              disabled={!canOpen}
              value={seatChoice}
              onChange={(e) =>
                setSeatChoice(e.target.value as typeof seatChoice)
              }
            >
              <option value="rotate">{practiceUi("每手轮换")}</option>
              <option value="sb">{practiceUi("固定 BTN / SB")}</option>
              <option value="bb">{practiceUi("固定 BB")}</option>
            </select>
          </label>
          <button
            className={s.primary}
            disabled={!canOpen}
            onClick={() => void run(openHand)}
          >
            {hand?.practice
              ? locale === "en"
                ? "Preflop"
                : "翻前新局"
              : hand?.complete
                ? practiceUi("下一手")
                : practiceUi("开始练习")}
          </button>
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={!canOpen}
            onClick={() => openSetup({ kind: "manual" })}
          >
            {locale === "en" ? "Practice a spot" : "指定局面"}
          </button>
        </div>
      </header>
      {error && (
        <p className={s.error} role="alert">
          {locale === "en" &&
          error === "规则环境未安装，请运行 npm run rules:setup"
            ? "Practice rules are not installed. Run npm run rules:setup."
            : error}
        </p>
      )}
      {linkProblem && (
        <p role="alert" className={s.notice}>
          {locale === "en" ? "Could not verify this practice link. Select the original study or hand again."
            : "无法核对练习链接，请重新选择原研究或原手牌。"}
        </p>
      )}
      {notice && (
        <p className={s.notice} role="status">
          {notice}
        </p>
      )}
      {blockedLegacy?.players === 6 && (
        <div className={s.notice} role="status">
          {locale === "en" ? "Your six-max hand is still active. " : "六人桌还有一手未结束。 "}
          <button disabled={busy || loading} onClick={() => navigate(sixmaxUrl())}>
            {locale === "en" ? "Resume six-max" : "继续六人练习"}
          </button>
        </div>
      )}
      {blockedLegacy && blockedLegacy.players !== 6 && (
        <div className={s.notice}>
          <p role="status">
            {practiceUi(
              "有一手旧格式牌局尚未结束。可保留原记录并归档，以开始 HU 练习。",
            )}
          </p>
          <details>
            <summary>{practiceUi("管理旧对局")}</summary>
            <p>{practiceUi("归档不会删除行动、代为弃牌或计入胜负。")}</p>
            <button
              disabled={busy || loading}
              onClick={() =>
                void run(async () => {
                  const current = await gameCall<HandView>("game_get", {
                    handId: blockedLegacy.id,
                  });
                  await gameCall("game_archive_legacy", {
                    handId: current.id,
                    handRevision: current.revision,
                  });
                  if (mounted.current) setRefresh((value) => value + 1);
                })
              }
            >
              {practiceUi("归档旧对局")}
            </button>
          </details>
        </div>
      )}
      <div className={s.workspace}>
        <section className={s.left} aria-label={practiceUi("HU 牌局")}>
          <div className={s.panelHead}>
            <h2>
              {hand
                ? locale === "en"
                  ? "Hand #" + hand.number
                  : practiceUi("第") +
                    " " +
                    hand.number +
                    " " +
                    practiceUi("手")
                : practiceUi("双人牌桌")}
            </h2>
            <span aria-live="polite">
              {loading
                ? practiceUi("正在读取牌局")
                : snapKey
                  ? snapshotError
                    ? practiceUi("未能读取行动前状态")
                    : locale === "en"
                      ? "Reviewing step " + ((chosen ?? 0) + 1)
                      : "回看第 " + ((chosen ?? 0) + 1) + " 步"
                  : playback.playing
                    ? playback.thinking !== undefined
                      ? practiceUi("对手正在行动…")
                      : playFrameLabel(playback.frame)
                    : pending
                      ? practiceUi("正在确认") + " " + pending.label
                      : hand?.complete
                        ? practiceUi("已结算")
                        : hand?.stopped
                          ? practiceUi("已停止")
                          : hand
                            ? practiceUi("进行中")
                            : practiceUi("待开局")}
            </span>
            {snapKey && hand && (
              <button disabled={busy} onClick={() => seek(hand.events.length)}>
                {practiceUi("查看结算")}
              </button>
            )}
          </div>
          {snapshotError && snapKey && (
            <p className={s.error} role="alert">
              {snapshotError}{" "}
              <button onClick={() => setRetrySnapshot((n) => n + 1)}>
                {practiceUi("重试读取")}
              </button>
            </p>
          )}
          <HuPlayTable
            view={table}
            replaying={!!snapKey}
            acting={playback.thinking}
            cue={
              playback.frame ? playFrameLabel(playback.frame) : pending?.label
            }
          />
          <div
            className={s.controlDock}
            role="region"
            aria-label={practiceUi("行动区")}
          >
            {hand?.complete && chosen !== undefined && !playback.playing && (
              <ReplayControls
                key={hand.id}
                hand={hand}
                index={chosen}
                busy={busy || timeline === "hands"}
                ready={hasSnapshot}
                failed={!!snapshotError}
                onSeek={seek}
              />
            )}
            {hand?.complete && chosen === undefined && !playback.playing && (
              <div className={s.finished}>
                <strong>
                  {hand.practice?.result?.basis === "split"
                    ? locale === "en" ? "Shared opening cost" : "按均摊起始底池"
                    : practiceUi("本手结果")}{" "}
                  <span>
                    {handNet(hand) > 0 ? "+" : ""}
                    {amount(handNet(hand))}
                  </span>
                </strong>
                {hand.practice && (
                  <button
                    aria-haspopup="dialog"
                    className={s.primary}
                    disabled={!canOpen}
                    onClick={() =>
                      setReview({
                        route: location.search,
                        target: {
                          handId: hand.id,
                          decision:
                            hand.marks[0] ??
                            hand.decisions[0]?.sequence ??
                            preferred,
                        },
                      })
                    }
                  >
                    {locale === "en" ? "Review hand" : "整手复盘"}
                  </button>
                )}
                {hand.practice && (
                  <>
                    <button disabled={!canOpen} onClick={() => dealNext("fresh")}>
                      {locale === "en" ? "Next deal" : "同范围下一手"}
                    </button>
                    {!hand.practice.experiment && (
                      <button disabled={!canOpen} onClick={() => dealNext("swap")}>
                        {locale === "en" ? "Swap & deal" : "换边新局"}
                      </button>
                    )}
                  </>
                )}
                {hand.events.length > 0 && chosen === undefined && (
                  <button
                    onClick={() => {
                      setTimeline("actions");
                      seek(preferred);
                    }}
                  >
                    {practiceUi("回看决定")}
                  </button>
                )}
              </div>
            )}
            {hand?.stopped && (
              <p>{practiceUi("本手已停止，原行动已保留，未记胜负。")}</p>
            )}
            {hand?.practice?.pause && !hand.stopped && (
              <PracticePause
                pause={hand.practice.pause}
                canRestore={hand.practice.canRestore}
                disabled={loading || busy || playback.playing}
                resume={(operation) =>
                  void run(async () => {
                    const route = activeRoute.current;
                    const next = await gameCall<HandView>(
                      "game_practice_control",
                      {
                        handId: hand.id,
                        handRevision: hand.revision,
                        operation,
                      },
                    );
                    if (mounted.current && activeRoute.current === route) {
                      setRaise("");
                      setConfirmStop(undefined);
                      updateHand(next);
                    }
                  })
                }
              />
            )}
            {hand?.solverPause && !hand.stopped && (
              <div className={s.finished}>
                <span>{solverPauseDescription(hand.solverPause, locale)}</span>
                {canRetrySolverPause(hand.solverPause) && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () =>
                        updateHand(
                          await gameCall<HandView>("game_solver_resume", {
                            handId: hand.id,
                            handRevision: hand.revision,
                          }),
                        ),
                      )
                    }
                  >
                    {practiceUi("重试")}
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      updateHand(
                        await gameCall<HandView>("game_solver_stop", {
                          handId: hand.id,
                          handRevision: hand.revision,
                        }),
                      ),
                    )
                  }
                >
                  {practiceUi("保留记录并停止本手")}
                </button>
              </div>
            )}
            {hand &&
              unfinished(hand) &&
              !hand.solverPause &&
              !hand.practice?.pause && (
                <>
                  <div className={s.controlStatus}>
                    <strong
                      role="status"
                      aria-label={
                        pending ? practiceUi("行动确认中") : undefined
                      }
                    >
                      {needsSync
                        ? practiceUi("尚未确认服务器状态")
                        : pending
                          ? practiceUi("已选择") +
                            " " +
                            pending.label +
                            " " +
                            practiceUi("· 等待确认")
                          : playback.playing
                            ? practiceUi("正在播放对手行动")
                            : practiceUi("轮到你")}
                    </strong>
                    {playback.playing ? (
                      <button onClick={() => playback.cancel()}>
                        {practiceUi("跳过动画")}
                      </button>
                    ) : pending?.requestId ? (
                      <CancelPracticeAction
                        key={pending.requestId}
                        handId={hand.id}
                        requestId={pending.requestId}
                        revision={hand.revision}
                      />
                    ) : (
                      <button
                        disabled={!canAct || mark}
                        onClick={() =>
                          void run(async () =>
                            updateHand(
                              await gameCall<HandView>("game_mark", {
                                handId: hand.id,
                                decision: hand.events.length,
                              }),
                            ),
                          )
                        }
                      >
                        {mark
                          ? practiceUi("已标记疑问")
                          : practiceUi("标记疑问")}
                      </button>
                    )}
                  </div>
                  {needsSync && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          updateHand(
                            await gameCall<HandView>("game_get", {
                              handId: hand.id,
                            }),
                          );
                          setNeedsSync(false);
                        })
                      }
                    >
                      {practiceUi("同步当前手牌")}
                    </button>
                  )}
                  {raiseAction && (hand.practice?.sizesCbb || hand.practice?.riverChoicesCbb) && (
                    <StudySizes
                      sizes={hand.practice.sizesCbb ?? hand.practice.riverChoicesCbb!}
                      practice={!!hand.practice.riverChoicesCbb}
                      raise={raise}
                      disabled={!canAct}
                      choose={setRaise}
                    />
                  )}
                  <div className={s.actions} inert={needsSync}>
                    {hand.legal
                      .filter((item) => item.kind !== "raise")
                      .map((item) => (
                        <button
                          key={item.kind}
                          data-kind={item.kind}
                          disabled={!canAct}
                          onClick={() => void run(() => act(item))}
                        >
                          {actionName(item.kind)}
                          {item.kind === "call" && item.amount !== undefined
                            ? " " + amount(item.amount)
                            : ""}
                        </button>
                      ))}
                    {raiseAction && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void run(() => act(raiseAction));
                        }}
                      >
                        <label className={s.raise}>
                          <span>{practiceUi("目标额 bb")}</span>
                          <input
                            aria-label={practiceUi("下注或加注至 bb")}
                            inputMode="decimal"
                            value={raise}
                            placeholder={hand.practice?.sizesCbb || hand.practice?.riverChoicesCbb
                              ? locale === "en" ? "Amount" : "输入金额"
                              : String((raiseAction.min ?? 0) / 100)}
                            disabled={!canAct}
                            onChange={(e) => setRaise(e.target.value)}
                          />
                        </label>
                        <button
                          data-kind="raise"
                          disabled={!canAct || (!!(hand.practice?.sizesCbb || hand.practice?.riverChoicesCbb) && !raise.trim())}
                        >
                          {practiceUi("下注/加注")}
                        </button>
                        <button
                          type="button"
                          disabled={!canAct}
                          onClick={() =>
                            setRaise(String((raiseAction.max ?? 0) / 100))
                          }
                        >
                          {practiceUi("填入全下额")}
                        </button>
                      </form>
                    )}
                  </div>
                </>
              )}
          </div>
        </section>

        <aside className={s.right} aria-label={practiceUi("手牌与决策")}>
          <div
            className={s.switches}
            role="group"
            aria-label={practiceUi("练习侧栏")}
          >
            <button
              aria-pressed={timeline === "actions"}
              onClick={() => setTimeline("actions")}
            >
              {practiceUi("行动线")}
            </button>
            <button
              aria-pressed={timeline === "hands"}
              onClick={() => setTimeline("hands")}
            >
              {practiceUi("手牌记录")} <small>{history.length}</small>
            </button>
          </div>
          {timeline === "actions" ? (
            <section
              className={s.sideBody}
              aria-label={practiceUi("当前手牌行动线")}
            >
              {!timelineEvents.length && (
                <p className={s.empty}>{practiceUi("还没有行动记录。")}</p>
              )}
              <div className={s.steps}>
                {hand &&
                  timelineEvents.map((step, seq) => (
                    <Fragment key={seq}>
                      {timelineEvents[seq - 1]?.street !== step.street && (
                        <div className={s.streetLine}>
                          <b>{practiceStreet(step.street)}</b>
                        </div>
                      )}
                      <button
                        ref={chosen === seq ? activeStep : undefined}
                        className={s.step}
                        disabled={!hand.complete || busy || playback.playing}
                        aria-pressed={chosen === seq}
                        onClick={() => seek(seq)}
                        aria-label={[
                          seq + 1,
                          practiceStreet(step.street),
                          step.actor === hand.hero
                            ? practiceUi("你")
                            : practiceUi("对手"),
                          position(hand, step.actor),
                          actionName(step.kind),
                          step.amount ? amount(step.amount) : "",
                          hand.marks.includes(seq) ? practiceUi("已标记") : "",
                        ].join(" ")}
                      >
                        <span className={s.ordinal}>
                          {String(seq + 1).padStart(2, "0")}
                        </span>
                        <span>
                          <b>
                            {step.actor === hand.hero
                              ? practiceUi("你")
                              : practiceUi("对手")}
                          </b>
                          <small>
                            {position(hand, step.actor)}
                            {hand.marks.includes(seq) && (
                              <em>{practiceUi("★ 已标记")}</em>
                            )}
                          </small>
                        </span>
                        <strong data-kind={step.kind}>
                          {actionName(step.kind)}
                          {step.amount ? " " + amount(step.amount) : ""}
                        </strong>
                      </button>
                    </Fragment>
                  ))}
              </div>
              <footer className={s.sideFoot}>
                {hand?.practice && unfinished(hand) ? (
                  <>
                    <button
                      type="button"
                      disabled={loading || busy || playback.playing || needsSync}
                      onClick={() => {
                        if (confirmStop !== hand.id)
                          return setConfirmStop(hand.id);
                        void run(async () => {
                          const next = await gameCall<HandView>(
                            "game_practice_control",
                            {
                              handId: hand.id,
                              handRevision: hand.revision,
                              operation: "stop",
                            },
                          );
                          if (mounted.current && next.id === hand.id)
                            updateHand(next);
                          setConfirmStop(undefined);
                        });
                      }}
                    >
                      {confirmStop === hand.id
                        ? locale === "en"
                          ? "Confirm stop"
                          : "确认停止"
                        : locale === "en"
                          ? "Stop hand"
                          : "停止本手"}
                    </button>
                    {confirmStop === hand.id ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmStop(undefined)}
                      >
                        {locale === "en" ? "Keep playing" : "继续对局"}
                      </button>
                    ) : (
                      <p>
                        {locale === "en"
                          ? "History is kept, no result."
                          : "保留行动，不记胜负"}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      className={s.primary}
                      type="button"
                      disabled={!researchReady}
                      onClick={() => void run(sendToStudy)}
                    >
                      {practiceUi("送入研究")}
                    </button>
                    {hand?.practice && hand.complete && chosen !== undefined && (
                      <button
                        aria-haspopup="dialog"
                        disabled={!canOpen}
                        onClick={() =>
                          setReview({
                            route: location.search,
                            target: { handId: hand.id, decision: chosen },
                          })
                        }
                      >
                        {locale === "en" ? "Review this step" : "复盘所选步骤"}
                      </button>
                    )}
                    {!researchReady && (
                      <p role="status">
                        {event?.street === 0
                          ? practiceUi("翻前仅回看")
                          : snapKey && !hasSnapshot
                            ? snapshotError
                              ? practiceUi("无法读取原手状态")
                              : practiceUi("正在读取原手")
                            : practiceUi("选择已结束手牌的翻后行动")}
                      </p>
                    )}
                  </>
                )}
              </footer>
            </section>
          ) : (
            <section
              className={s.sideBody}
              aria-label={practiceUi("HU 手牌记录")}
            >
              {!history.length && (
                <p className={s.empty}>{practiceUi("尚无 HU 练习手牌。")}</p>
              )}
              <div className={s.steps}>
                {history.map((row) => (
                  <button
                    className={s.historyRow}
                    key={row.id}
                    aria-pressed={hand?.id === row.id}
                    disabled={busy || !!(latestHu && latestHu.id !== row.id)}
                    onClick={() => {
                      setTimeline("actions");
                      navigate(handUrl(row.id));
                    }}
                  >
                    <span>
                      <b>
                        {locale === "en"
                          ? "Hand #" + row.number + " ·"
                          : "第 " + row.number + " 手 ·"}{" "}
                        {row.practice
                          ? row.practice.stacksCbb[row.hero] / 100
                          : (row.stackBb ?? 100)}{" "}
                        bb
                      </b>
                      <small>
                        {handTime(row.created)} · {row.position ?? "HU"} ·{" "}
                        {row.decisions} {practiceUi("次决定")}
                        {row.marked ? " " + practiceUi("· 已标记") : ""}
                      </small>
                    </span>
                    <strong>{handResult(row)}</strong>
                  </button>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
      <footer className={s.support}>
        <button
          type="button"
          disabled={!canOpen}
          aria-haspopup="dialog"
          onClick={() => setDaily({})}
        >
          {locale === "en" ? "Daily practice" : "今日训练"}
        </button>
        <button
          type="button"
          disabled={!canOpen}
          aria-haspopup="dialog"
          onClick={() => setOffline(true)}
        >
          {locale === "en" ? "Offline hand history" : "离桌牌谱"}
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => helpRef.current?.showModal()}
        >
          {practiceUi("练习说明")}
        </button>
        <button
          type="button"
          disabled={!canOpen}
          aria-haspopup="dialog"
          onClick={() => setReview({ route: location.search })}
        >
          {locale === "en" ? "Training focus" : "练习重点"}
        </button>
        <details>
          <summary>{practiceUi("备份与显示")}</summary>
          <div>
            <label>
              {practiceUi("动画速度")}{" "}
              <select
                value={playback.speed}
                onChange={(e) =>
                  playback.setSpeed(e.target.value as typeof playback.speed)
                }
              >
                <option value="comfort">{practiceUi("正常")}</option>
                <option value="fast">{practiceUi("较快")}</option>
                <option value="instant">{practiceUi("不播放动画")}</option>
              </select>
            </label>
            <button
              disabled={busy || !!latestHu || !!blockedLegacy}
              onClick={() => void run(exportHands)}
            >
              {practiceUi("导出牌谱")}
            </button>
            <label>
              {practiceUi("导入备份")}
              <input
                type="file"
                accept="application/json,.json"
                disabled={busy || !!latestHu || !!blockedLegacy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void run(() => importHands(file));
                }}
              />
            </label>
          </div>
          {backupMessage && <p role="status">{backupMessage}</p>}
        </details>
      </footer>
      {offline && (
        <HistoryReview
          en={locale === "en"}
          onClose={() => setOffline(false)}
          onPractice={(seed, combo) => {
            setOffline(false);
            openSetup({ kind: "history", value: { seed, combo } });
          }}
        />
      )}
      {daily && (
        <DailyPractice
          en={locale === "en"}
          initial={daily.initial}
          onClose={() => {
            setDaily(undefined);
            setRefresh((v) => v + 1);
          }}
          onReview={(target) => {
            setDaily(undefined);
            setReview({ target, route: location.search });
            setRefresh((v) => v + 1);
          }}
          onPlay={(target) => {
            setDaily(undefined);
            openSetup({ kind: "teaching", value: target });
          }}
        />
      )}
      {!daily && !offline && !linkedStep && (setup || linkedStudy) && (
        <PracticeSetup
          key={location.key}
          initial={linkedStudy}
          rangeInput={!linkedStudy && setup?.kind === "range" ? setup.input : undefined}
          teaching={!linkedStudy && setup?.kind === "teaching" ? setup.value : undefined}
          fromHistory={!linkedStudy && setup?.kind === "history" ? setup.value : undefined}
          onClose={() => {
            setLocal(undefined);
            if (setup?.kind === "teaching") setRefresh((v) => v + 1);
            if (linkedStudy) navigate("/play", { replace: true });
          }}
          onStart={openSpot}
        />
      )}
      {!daily && !offline && !linkedStudy && !setup && (linkedStep || review?.route === location.search) && (
        <PracticeReviewDialog
          key={location.search}
          initial={linkedStep ?? review?.target}
          onStart={openSpot}
          onClose={() => {
            setReview(undefined);
            if (linkedStep)
              navigate(handUrl(linkedStep.handId, linkedStep.decision), { replace: true });
          }}
        />
      )}
      <dialog ref={helpRef} className={s.help} aria-labelledby="hu-play-help">
        <h2 id="hu-play-help">{practiceUi("练习说明")}</h2>
        <ul>
          <li>{practiceUi("使用虚拟筹码进行双人对局，不涉及真钱。")}</li>
          <li>
            {practiceUi(
              "结束后，在行动线选择一步，即可回看行动前的牌面和筹码。手牌记录只显示标准 HU 练习，旧格式数据仍保留。",
            )}
          </li>
          <li>
            {practiceUi(
              "翻后行动可以送入研究；练习只传原局信息，范围、行动树和计算由你在研究工作台设置。翻前只回看，不套预设范围。",
            )}
          </li>
        </ul>
        <form method="dialog">
          <button type="submit" autoFocus>
            {practiceUi("关闭")}
          </button>
        </form>
      </dialog>
    </main>
  );
}
