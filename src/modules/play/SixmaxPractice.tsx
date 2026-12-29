import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useProductLocale } from "../../i18n/product-locale";
import { gameCall } from "./client";
import {
  positions,
  type HandSummary,
  type HandView,
  type ResearchSource,
} from "./domain";
import { handTime, handResult } from "./hand-history";
import { usePlayback, type PlaybackSpeed } from "./presentation";
import { SixmaxTable, SixmaxActions, SixmaxTimeline } from "./SixmaxTable";
import { SixmaxReview } from "./SixmaxReview";
import {
  basicBot,
  bb,
  settlement,
  signed,
  sixmaxBot,
  sixmaxStudyBlock,
  sixmaxUrl,
} from "./sixmax-practice";
import hu from "./HuPlay.module.css";
import s from "./Sixmax.module.css";

type Provider = {
  id: string;
  available: boolean;
  tableSizes: number[];
  desktop?: boolean;
  issue?: "missing" | "package" | "runtime";
};

function opponentIssue(provider: Provider | null, en: boolean) {
  if (!provider || provider.issue === "missing")
    return en
      ? "This installation does not include Six-max Bot 0.2. "
      : "当前安装中缺少六人 Bot 0.2。";
  if (provider.desktop) {
    const reason =
      provider.issue === "runtime"
        ? en
          ? "The built-in runtime is unavailable. "
          : "六人 Bot 的内置运行环境不可用。"
        : en
          ? "The Six-max Bot 0.2 files did not pass verification. "
          : "六人 Bot 0.2 文件或来源校验失败。";
    return (
      reason +
      (en
        ? "Repair the app using its official installer, then reopen it. "
        : "请用官方安装包修复应用并重开。")
    );
  }
  return en
    ? "Six-max Bot 0.2 is unavailable. Check its package and Python environment. "
    : "六人 Bot 0.2 不可用，请检查固定包与 Python 环境。";
}
const live = (hand?: HandView | HandSummary) =>
  !!hand && !hand.complete && !hand.stopped;
const modeOf = (h?: HandView) =>
  h?.session?.mode === "fixed"
    ? String(h.session.fixedPosition)
    : (h?.session?.mode ?? "rotate");

export function SixmaxPractice() {
  const en = useProductLocale().locale === "en";
  const navigate = useNavigate(),
    { search } = useLocation();
  const params = new URLSearchParams(search);
  const selected = params.get("hand"),
    step = params.get("decision");
  const [hand, setHand] = useState<HandView>();
  const [recent, setRecent] = useState<HandSummary[]>([]);
  const [bot, setBot] = useState(sixmaxBot);
  const [mode, setMode] = useState("rotate");
  const [listed, setListed] = useState<Provider | null>();
  const available = listed?.available === true;
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [before, setBefore] = useState<HandView>();
  const [tab, setTab] = useState<"actions" | "history">("actions");
  const [markedOnly, setMarkedOnly] = useState(false);
  const [position, setPosition] = useState("");
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const route = useRef(search);
  route.current = search;
  const playback = usePlayback(setNotice, "fast");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    setNotice("");
    setHand(undefined);
    setRecent([]);
    setTab("actions");
    void (async () => {
      const list = await gameCall<HandSummary[]>("game_list");
      if (!current) return;
      setRecent(list);
      const active = list.find(live);
      if (active && active.players !== 6) return;
      const catalog = await gameCall<Provider[]>("game_bot_list");
      if (!current) return;
      const opponent = catalog.find(
        (b) => b.id === sixmaxBot && b.tableSizes.includes(6),
      );
      setListed(opponent ?? null);
      if (step !== null && !selected)
        throw Error(
          en ? "A replay needs a hand." : "请从具体手牌选择复盘行动。",
        );
      const id =
        active?.id ?? selected ?? list.find((h) => h.players === 6)?.id;
      if (!id) {
        setBot(opponent?.available ? sixmaxBot : basicBot);
        return;
      }
      const next = await gameCall<HandView>("game_get", { handId: id });
      if (!current) return;
      if (next.players !== 6)
        throw Error(en ? "Select a six-max hand." : "请选择六人桌手牌。");
      if (active && ((selected && active.id !== selected) || step !== null)) {
        navigate(sixmaxUrl(), { replace: true });
        return;
      }
      if (
        step !== null &&
        (!selected ||
          !next.complete ||
          !/^(0|[1-9]\d*)$/.test(step) ||
          !next.events[Number(step)])
      )
        throw Error(
          en
            ? "This replay step does not exist. Open the hand again."
            : "找不到这一步行动，请从手牌记录重新选择。",
        );
      setMode(modeOf(next));
      setBot(next.session?.botId ?? basicBot);
      setHand(next);
    })()
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [selected, refresh]);

  const sequence =
    hand?.complete &&
    step !== null &&
    /^(0|[1-9]\d*)$/.test(step) &&
    hand.events[Number(step)]
      ? Number(step)
      : undefined;
  const replay = sequence !== undefined;
  const snapshot =
    before && hand?.id === before.id && before.events.length === sequence
      ? before
      : undefined;
  useEffect(() => {
    let current = true;
    setBefore(undefined);
    if (!hand || sequence === undefined) return;
    setTab("actions");
    void gameCall<HandView>("game_review", {
      handId: hand.id,
      decision: sequence,
    })
      .then((next) => {
        if (!current) return;
        if (
          next.id !== hand.id ||
          next.players !== 6 ||
          next.events.length !== sequence ||
          next.actor !== hand.events[sequence].actor ||
          next.complete ||
          next.revealed.some((r) => r.length) ||
          next.trainingRevealed
        )
          throw Error(
            en
              ? "Replay does not match this decision."
              : "行动前快照与原手牌不符。",
          );
        setBefore(next);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [hand, sequence]);

  const active = recent.find(live);
  const blocked = active && active.players !== 6;
  const locked = loading || busy || playback.playing || !!error;
  const canDeal = !locked && !blocked && !live(hand) && !replay;
  const continueGame =
    hand?.complete &&
    recent[0]?.id === hand.id &&
    !!hand.session &&
    bot === hand.session.botId &&
    mode === modeOf(hand);
  const ready = bot === basicBot || (bot === sixmaxBot && available);
  const names = hand?.session?.positions ?? positions(6);
  const view = replay ? snapshot : (playback.frame?.view ?? hand);
  const result = view && !playback.playing ? settlement(view) : undefined;
  const records = recent.filter((h) => h.players === 6);
  const visible = records.filter(
    (row) =>
      (!markedOnly || row.marked > 0) &&
      (!position || row.position === position),
  );
  const fallbacks =
    view?.botDecisions?.filter(
      (d) =>
        d.executed !== d.requested ||
        (d.fallback && d.fallback !== "size_capped"),
    ) ?? [];
  const capped =
    view?.botDecisions?.filter((d) => d.fallback === "size_capped") ?? [];
  const seek = (i?: number) => {
    if (hand?.complete && !locked) {
      setNotice("");
      navigate(sixmaxUrl(hand.id, i), { replace: replay });
    }
  };

  async function run(action: (current: () => boolean) => Promise<void>) {
    if (locked || inFlight.current) return;
    const current = () => mounted.current && route.current === search;
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      await action(current);
    } catch (cause) {
      // On an uncertain write, re-read the stored hand before any further bet.
      if (current())
        setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function update(
    tool:
      | "game_create"
      | "game_next"
      | "game_act"
      | "game_mark"
      | "game_archive_legacy",
    input: Record<string, unknown>,
  ) {
    void run(async (current) => {
      const next = await gameCall<HandView>(tool, input);
      if (!current()) return;
      if (
        next.players !== 6 ||
        (input.handId && tool !== "game_next" && input.handId !== next.id)
      )
        throw Error(
          en ? "Hand changed. Sync to continue." : "手牌已变化，请重新同步。",
        );
      setTab("actions");
      // Fast play should not make a folded player watch every remaining
      // opponent turn. Keep the complete public history for step-by-step review.
      const fastFold =
        tool === "game_act" &&
        input.kind === "fold" &&
        next.complete &&
        playback.speed === "fast";
      if (fastFold || tool === "game_mark" || tool === "game_archive_legacy")
        setHand(next);
      else
        await playback.play(next, () => {
          if (current()) setHand(next);
        });
      if (!current()) return;
      if (selected && selected !== next.id) {
        navigate(sixmaxUrl(), { replace: true });
        return;
      }
      // The current projection already contains the updated action history
      // and marks. No history navigation is allowed while this hand is live.
      if (live(next) && (tool === "game_mark" || tool === "game_act")) return;
      const list = await gameCall<HandSummary[]>("game_list");
      if (current()) setRecent(list);
    });
  }
  function deal() {
    if (!canDeal || !ready) return;
    if (continueGame) update("game_next", { handId: hand!.id });
    else
      update("game_create", {
        mode: "practice",
        players: 6,
        stackBb: 100,
        botId: bot,
        ...(mode === "rotate" || mode === "random"
          ? { positionMode: mode }
          : { positionMode: "fixed", fixedPosition: Number(mode) }),
      });
  }
  function study() {
    if (!snapshot || !hand?.complete || sixmaxStudyBlock(snapshot)) return;
    void run(async (current) => {
      const source = await gameCall<ResearchSource>("game_research", {
        handId: hand.id,
        decision: sequence,
      });
      if (!current()) return;
      if (
        source.handId !== hand.id ||
        source.sequence !== sequence ||
        !source.eligible ||
        !source.root ||
        source.snapshot.hero !== hand.hero ||
        sixmaxStudyBlock(source.snapshot)
      )
        throw Error(
          en
            ? "This action has no supported heads-up study."
            : "该行动无法建立双人局部研究。",
        );
      navigate("/solver/real?" + new URLSearchParams({ source: source.id }));
    });
  }

  return (
    <main className={hu.page + " " + s.page} data-four-color>
      <header className={hu.toolbar} data-playing={live(hand) || replay}>
        <div>
          <h1>{en ? "Six-max practice" : "六人练习"}</h1>
          <small>
            {en ? "Play chips" : "虚拟筹码"} · 100 bb · 0.5/1 bb ·{" "}
            {en ? "No rake" : "无抽水"}
          </small>
        </div>
        <div className={hu.options}>
          <button disabled={busy} onClick={() => navigate("/play")}>
            {en ? "Heads-up" : "单挑练习"}
          </button>
          <label>
            <span>{en ? "Opponent" : "对手"}</span>
            <select
              aria-label={en ? "Six-max opponent" : "六人桌对手"}
              disabled={!canDeal}
              value={bot}
              onChange={(e) => setBot(e.target.value)}
            >
              <option value={sixmaxBot} disabled={!available}>
                {en ? "Six-max Bot 0.2" : "六人 Bot 0.2"}
              </option>
              <option value={basicBot}>
                {en ? "Basic heuristic" : "基础对手"}
              </option>
            </select>
          </label>
          <label>
            <span>{en ? "Position" : "位置"}</span>
            <select
              aria-label={en ? "Six-max position" : "六人桌位置"}
              disabled={!canDeal}
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="rotate">{en ? "Rotate" : "每手轮换"}</option>
              <option value="random">{en ? "Random" : "随机位置"}</option>
              {positions(6).map((p, i) => (
                <option value={i} key={p}>
                  {en ? "Fixed " : "固定 "}
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{en ? "Speed" : "节奏"}</span>
            <select
              aria-label={en ? "Action speed" : "行动节奏"}
              value={playback.speed}
              onChange={(e) =>
                playback.setSpeed(e.target.value as PlaybackSpeed)
              }
            >
              <option value="comfort">{en ? "Normal" : "标准"}</option>
              <option value="fast">{en ? "Fast" : "快速"}</option>
              <option value="instant">{en ? "Instant" : "即时"}</option>
            </select>
          </label>
          <button
            className={hu.primary}
            data-deal
            disabled={!canDeal || !ready}
            onClick={deal}
          >
            {live(hand)
              ? en
                ? "In progress"
                : "进行中"
              : continueGame
                ? en
                  ? "Next hand"
                  : "下一手"
                : hand
                  ? en
                    ? "New table"
                    : "新开一桌"
                  : en
                    ? "Deal"
                    : "开始练习"}
          </button>
        </div>
      </header>
      {error && (
        <div role="alert" className={hu.error}>
          {error}{" "}
          <button disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
            {en ? "Sync hand" : "重新同步"}
          </button>
          {(selected || step !== null) && (
            <button onClick={() => navigate(sixmaxUrl())}>
              {en ? "Latest hand" : "回到最近一手"}
            </button>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className={hu.notice}>
          {notice}
        </p>
      )}
      {blocked ? (
        <p className={hu.notice} role="status">
          {en
            ? "Finish your current hand first."
            : "请先处理另一桌正在进行的牌局。"}
          <button onClick={() => navigate("/play")}>
            {en ? "Resume" : "回到当前牌局"}
          </button>
        </p>
      ) : (
        <>
          {!loading && listed !== undefined && !available && (
            <p
              className={hu.notice}
              role="status"
              data-opponent-issue={listed?.issue ?? "missing"}
            >
              {opponentIssue(listed, en)}
              {live(hand) && bot === sixmaxBot
                ? listed?.desktop && listed.issue !== "missing"
                  ? en
                    ? "This hand is paused. Your actions and marks are saved."
                    : "本手已暂停，行动和标记均已保存。"
                  : !listed || listed.issue === "missing"
                    ? en
                      ? "Reopen in a compatible build, or archive this hand without a result."
                      : "请在支持原对手的版本中续玩，或归档本手，不计胜负。"
                    : en
                      ? "Restore it and sync, or archive this hand without a result."
                      : "请恢复环境后重新同步，或归档本手，不计胜负。"
                : en
                  ? "Select Basic for a new hand."
                  : "可选择基础对手另开新手牌。"}
              <button disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
                {en ? "Recheck" : "重新检查"}
              </button>
            </p>
          )}
          <div className={s.workspace}>
            <section className={s.panel}>
              <div className={s.head}>
                <strong>
                  {view
                    ? "#" +
                      view.number +
                      " · " +
                      (view.session?.positions ?? positions(6))[view.hero]
                    : loading
                      ? en
                        ? "Syncing"
                        : "正在同步"
                      : en
                        ? "Six seats"
                        : "六人桌"}
                </strong>
                <span role="status">
                  {playback.playing
                    ? en
                      ? "Dealing & actions"
                      : "发牌与行动"
                    : busy
                      ? en
                        ? "Confirming"
                        : "正在确认"
                      : replay
                        ? en
                          ? "Replay"
                          : "行动前回放"
                        : live(hand) && !ready
                          ? en
                            ? "Opponent unavailable"
                            : "对手不可用"
                          : hand?.complete
                            ? en
                              ? "Settled"
                              : "本手结束"
                            : hand?.stopped
                              ? en
                                ? "Archived · No result"
                                : "已归档 · 不计胜负"
                              : hand
                                ? en
                                  ? "Your turn"
                                  : "轮到你"
                                : en
                                  ? "Ready"
                                  : "待开局"}
                </span>
                {playback.playing && (
                  <button onClick={() => playback.cancel()}>
                    {en ? "Skip" : "跳过动画"}
                  </button>
                )}
              </div>
              <SixmaxTable
                view={view}
                mode={mode}
                replay={replay}
                thinking={playback.thinking}
              />
              {hand && live(hand) && !playback.playing && !replay && (
                <>
                  <SixmaxActions
                    key={hand.id + "/" + hand.events.length}
                    view={hand}
                    disabled={locked || !ready}
                    act={(kind, amount) =>
                      update("game_act", {
                        handId: hand.id,
                        handRevision: hand.revision,
                        kind,
                        ...(amount !== undefined ? { amount } : {}),
                      })
                    }
                    mark={() =>
                      update("game_mark", {
                        handId: hand.id,
                        decision: hand.events.length,
                      })
                    }
                  />
                  <details className={s.archive}>
                    <summary>{en ? "Leave this hand" : "中止本手"}</summary>
                    <p>
                      {en
                        ? "Keep all actions without a result or a fold. This hand cannot resume."
                        : "保留现有行动，不代为弃牌，不计胜负。归档后无法续玩本手。"}
                    </p>
                    <button
                      disabled={locked}
                      onClick={() =>
                        update("game_archive_legacy", {
                          handId: hand.id,
                          handRevision: hand.revision,
                        })
                      }
                    >
                      {en ? "Archive without result" : "确认归档，不计胜负"}
                    </button>
                  </details>
                </>
              )}
              {view && result && (
                <div
                  className={s.result}
                  aria-label={en ? "Result" : "本手结果"}
                >
                  <strong>
                    {en ? "Your net " : "你的净额 "}
                    {signed(view.payoffs[view.hero])}
                  </strong>
                  <span>
                    {en ? "Awarded " : "分配底池 "}
                    {bb(result.pot)}
                  </span>
                  {result.returned > 0 && (
                    <span>
                      {en ? "Returned to " : "退还 "}
                      {names[result.seat]} {bb(result.returned)}
                    </span>
                  )}
                  {!!view.events.length && (
                    <button
                      disabled={locked}
                      onClick={() =>
                        seek(view.marks[0] ?? view.decisions[0]?.sequence ?? 0)
                      }
                    >
                      {en ? "Review hand" : "复盘本手"}
                    </button>
                  )}
                </div>
              )}
              {replay && hand && (
                <SixmaxReview
                  hand={hand}
                  snapshot={snapshot}
                  sequence={sequence}
                  disabled={locked}
                  seek={seek}
                  study={study}
                />
              )}
              {!hand && !loading && !error && (
                <p className={s.info}>
                  {en
                    ? "Choose a seat and deal. Your seat stays at the bottom as the button moves."
                    : "选好对手和位置后开始练习。你的座位固定在下方，轮换时庄位顺时针移动。"}
                </p>
              )}
            </section>
            <aside className={s.panel}>
              <div className={s.head}>
                <button
                  aria-pressed={tab === "actions"}
                  onClick={() => setTab("actions")}
                >
                  {en ? "Actions" : "行动线"}
                </button>
                <button
                  aria-pressed={tab === "history"}
                  disabled={locked || live(hand) || replay}
                  onClick={() => setTab("history")}
                >
                  {en ? "Hands" : "六人记录"} · {records.length}
                </button>
              </div>
              {tab === "history" ? (
                <div className={s.history}>
                  <small>
                    {en
                      ? "Six-max hands in your latest 100 records"
                      : "最近 100 手中的六人牌局"}
                  </small>
                  <div className={s.filters}>
                    <select
                      value={position}
                      aria-label={en ? "Filter by seat" : "记录位置筛选"}
                      onChange={(e) => setPosition(e.target.value)}
                    >
                      <option value="">{en ? "All seats" : "全部位置"}</option>
                      {positions(6).map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <label>
                      <input
                        type="checkbox"
                        checked={markedOnly}
                        onChange={(e) => setMarkedOnly(e.target.checked)}
                      />
                      {en ? "Marked only" : "只看标记"}
                    </label>
                  </div>
                  {!visible.length && (
                    <small role="status">
                      {en ? "No matching hands." : "没有符合条件的手牌。"}
                    </small>
                  )}
                  {visible.map((row) => (
                    <button
                      key={row.id}
                      aria-pressed={hand?.id === row.id}
                      onClick={() => {
                        setTab("actions");
                        navigate(sixmaxUrl(row.id));
                      }}
                    >
                      <span>
                        #{row.number} · {row.position} {row.marked ? "★" : ""}
                        <small>{handTime(row.created)}</small>
                      </span>
                      <strong>{handResult(row)}</strong>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  {view ? (
                    <SixmaxTimeline
                      view={view}
                      disabled={locked}
                      replay={replay}
                      choose={seek}
                    />
                  ) : (
                    <p className={s.empty}>
                      {replay
                        ? en
                          ? "Loading replay…"
                          : "正在读取快照…"
                        : en
                          ? "Each public action appears here in order."
                          : "本手公开行动将按顺序显示。"}
                    </p>
                  )}
                  {fallbacks.length > 0 && (
                    <p role="status" className={s.warning}>
                      {en
                        ? "Opponent used a safe fallback at step "
                        : "对手使用保底行动，步骤 "}
                      {fallbacks.map((d) => d.sequence + 1).join(", ")}
                    </p>
                  )}
                  {capped.length > 0 && (
                    <p className={s.info}>
                      {en
                        ? "Bot size capped at step "
                        : "对手下注已按规则封顶，步骤 "}
                      {capped.map((d) => d.sequence + 1).join(", ")}
                    </p>
                  )}
                  <div className={s.info}>
                    <strong>
                      {view
                        ? view.session?.botId === sixmaxBot
                          ? en
                            ? "Six-max Bot 0.2"
                            : "六人 Bot 0.2"
                          : en
                            ? "Basic opponent"
                            : "基础对手"
                        : en
                          ? "Practice rules"
                          : "练习规则"}
                    </strong>
                    <p>
                      {(view?.session?.botId ?? bot) === sixmaxBot
                        ? en
                          ? "Bot 0.2 uses hand-written openings and a limited continuation model. Its rules do not grade your play."
                          : "六人 Bot 0.2 使用手写开池规则和有限的后续行动模型。它的打法不用于评分。"
                        : en
                          ? "Basic uses heuristic play. No six-max equilibrium or EV grades."
                          : "基础对手使用启发式策略。复盘缺少六人参考表时仅展示行动，不做 EV 评分。"}
                    </p>
                    <p>
                      {en
                        ? "Each deal resets stacks. Raise sizes are street totals. Pot shortcuts include your call."
                        : "每手重置为 100 bb。加注输入本街总额，底池快捷尺寸按跟注后底池计算。"}
                    </p>
                    {playback.speed === "fast" && (
                      <p>
                        {en
                          ? "Fast mode skips to the result when you fold. Choose Normal to watch the rest of the hand."
                          : "快速模式下弃牌后直接结算。要观看其他人的行动，请选标准节奏。"}
                      </p>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        </>
      )}
    </main>
  );
}
