import { useEffect, useRef, useState } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import { practiceStreet } from "../../i18n/practice-messages";
import { Board } from "../../shared/ui";
import { positions, type HandView, type GameAction } from "./domain";
import {
  actionText,
  bb,
  betSizes,
  chips,
  pricedEvents,
  previewSeats,
  raiseTo,
  settlement,
  signed,
} from "./sixmax-practice";
import hu from "./HuPlay.module.css";
import s from "./Sixmax.module.css";

export function SixmaxTable({
  view,
  mode,
  replay,
  thinking,
}: {
  view?: HandView;
  mode: string;
  replay: boolean;
  thinking?: number;
}) {
  const en = useProductLocale().locale === "en";
  const hero = view?.hero ?? 5;
  const names = view
    ? (view.session?.positions ?? positions(6))
    : previewSeats(mode);
  const paid = view && settlement(view);
  const events = view?.events ?? [];
  return (
    <section
      className={s.table}
      data-players="6"
      aria-label={en ? "Six-max table" : "六人牌桌"}
    >
      <div className={s.felt} />
      <div className={s.center}>
        <span>
          {!view
            ? en
              ? "Ready to deal"
              : "等待发牌"
            : paid
              ? en
                ? "Awarded pot"
                : "分配底池"
              : view.stopped
                ? en
                  ? "Archived"
                  : "已归档"
                : [
                    practiceStreet(view.street),
                    view.active.filter(Boolean).length +
                      (en ? " in the pot" : " 人在池"),
                  ].join(" · ")}
        </span>
        <strong>
          {view && !paid && !view.stopped && (en ? "Pot " : "底池 ")}
          {view ? bb(paid?.pot ?? view.pot) : "100 bb"}
        </strong>
        <div className={hu.board} aria-label={en ? "Board" : "公共牌"}>
          <Board cards={view?.board ?? []} />
          {Array.from({ length: 5 - (view?.board.length ?? 0) }, (_, i) => (
            <i key={i} className={hu.slot} />
          ))}
        </div>
      </div>
      {names.map((position, seat) => {
        const user = seat === hero;
        const face = user ? view?.heroCards : view?.revealed[seat];
        const folded = events.some(
          (e) => e.actor === seat && e.kind === "fold",
        );
        const acting =
          !!view &&
          !view.complete &&
          !view.stopped &&
          (thinking ?? view.actor) === seat;
        const bet = !paid && view?.bets[seat] ? bb(view.bets[seat]) : undefined;
        const status = !view
          ? en
            ? "Waiting"
            : "待发牌"
          : paid
            ? signed(view.payoffs[seat])
            : bet
              ? (folded
                  ? en
                    ? "Fold "
                    : "弃牌 "
                  : view.stacks[seat] === 0
                    ? en
                      ? "All-in "
                      : "全下 "
                    : en
                      ? "Bet "
                      : "投入 ") + bet
              : folded
                ? en
                  ? "Folded"
                  : "已弃牌"
                : view.stacks[seat] === 0
                  ? en
                    ? "All-in"
                    : "已全下"
                  : view.stopped
                    ? en
                      ? "Archived"
                      : "已归档"
                    : acting
                      ? replay
                        ? en
                          ? "To act"
                          : "原行动方"
                        : user
                          ? en
                            ? "Your turn"
                            : "轮到你"
                          : en
                            ? "Acting"
                            : "行动中"
                      : en
                        ? "In play"
                        : "在池";
        return (
          <div
            key={seat}
            className={s.seat}
            data-place={(seat - hero + 6) % 6}
            data-seat={seat}
            data-acting={acting}
            data-folded={folded}
            data-hero={user}
          >
            <div
              className={hu.hole}
              aria-label={
                user
                  ? en
                    ? "Your cards"
                    : "你的底牌"
                  : position + (en ? " cards" : " 底牌")
              }
            >
              {face?.length ? (
                <Board cards={face} />
              ) : (
                <span
                  className={hu.backs}
                  aria-label={en ? "Face down" : "底牌未公开"}
                >
                  <i />
                  <i />
                </span>
              )}
            </div>
            <div className={s.player}>
              <span>
                {user ? (en ? "You" : "你") : "P" + (seat + 1)}
                <b>
                  {position}
                  {position === "BTN" ? " ●" : ""}
                </b>
              </span>
              <strong>{view ? bb(view.stacks[seat]) : "—"}</strong>
              <small data-bet-seat={bet ? seat : undefined}>{status}</small>
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function SixmaxActions({
  view,
  disabled,
  act,
  mark,
}: {
  view: HandView;
  disabled: boolean;
  act: (kind: GameAction["kind"], amount?: number) => void;
  mark: () => void;
}) {
  const en = useProductLocale().locale === "en";
  const [value, setValue] = useState("");
  const { legal, hero, bets } = view;
  const marked = view.marks.includes(view.events.length);
  const raise = legal.find((a) => a.kind === "raise");
  const to = raise && raiseTo(value, raise);
  const call = legal.find((a) => a.kind === "call")?.amount ?? 0;
  const label =
    Math.max(...bets) > 0
      ? en
        ? "Raise to"
        : "加注至"
      : en
        ? "Bet to"
        : "下注至";
  const order = { fold: 0, check: 1, call: 2, raise: 3 };
  return (
    <section className={s.actions} aria-label={en ? "Actions" : "行动区"}>
      <div className={s.row}>
        <strong>{en ? "Your turn" : "轮到你"}</strong>
        <span>
          {en ? "In this street " : "本街已投 "}
          {bb(bets[hero])}
        </span>
        <span>
          {call > 0
            ? (en ? "To call " : "需跟注 ") + bb(call)
            : en
              ? "Check available"
              : "可过牌"}
        </span>
        <button
          disabled={disabled || marked}
          aria-pressed={marked}
          onClick={mark}
        >
          {marked
            ? en
              ? "Marked"
              : "已标记"
            : en
              ? "Mark for review"
              : "标记复盘"}
        </button>
      </div>
      <div className={s.row}>
        {legal
          .filter((a) => a.kind !== "raise")
          .sort((a, b) => order[a.kind] - order[b.kind])
          .map((a) => (
            <button
              key={a.kind}
              data-action={a.kind}
              disabled={disabled}
              onClick={() => act(a.kind)}
            >
              {a.kind === "fold"
                ? en
                  ? "Fold"
                  : "弃牌"
                : a.kind === "check"
                  ? en
                    ? "Check"
                    : "过牌"
                  : (en ? "Call " : "跟注 ") +
                    bb(call) +
                    (call === view.stacks[hero]
                      ? en
                        ? " · All-in"
                        : " · 全下"
                      : "")}
            </button>
          ))}
        {raise && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!disabled && to !== undefined) act("raise", to);
            }}
          >
            <label>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={value}
                disabled={disabled}
                aria-label={label + " (bb)"}
                aria-invalid={!!value && to === undefined}
                placeholder={chips(raise.min!) + "–" + chips(raise.max!)}
                onChange={(e) => setValue(e.target.value)}
              />{" "}
              bb
            </label>
            <button
              disabled={disabled || to === undefined}
              data-action="raise"
              type="submit"
            >
              {label}
              {to !== undefined ? " " + bb(to) : ""}
            </button>
          </form>
        )}
      </div>
      {raise && (
        <div className={s.sizes}>
          {betSizes(view).map(([n, kind]) => (
            <button
              key={n}
              type="button"
              disabled={disabled}
              aria-pressed={to === n}
              onClick={() => setValue(chips(n))}
            >
              {kind === "min"
                ? en
                  ? "Min"
                  : "最小"
                : kind === "max"
                  ? en
                    ? "Max"
                    : "封顶"
                  : kind === "all"
                    ? en
                      ? "All-in"
                      : "全下"
                    : kind + (en ? " pot" : " 池")}{" "}
              · {chips(n)}
            </button>
          ))}
          <small role="status">
            {to !== undefined
              ? (en ? "Add " : "再投 ") + bb(to - bets[hero])
              : (en ? "Street total " : "本街总额 ") +
                chips(raise.min!) +
                "–" +
                bb(raise.max!) +
                (value ? (en ? " · up to 2 decimals" : " · 最多两位小数") : "")}
          </small>
        </div>
      )}
    </section>
  );
}

export function SixmaxTimeline({
  view,
  disabled,
  replay,
  choose,
}: {
  view: HandView;
  disabled: boolean;
  replay: boolean;
  choose: (i: number) => void;
}) {
  const en = useProductLocale().locale === "en";
  const names = view.session?.positions ?? positions(6);
  const rows = pricedEvents(view);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [view.id, rows.length, replay]);
  return (
    <ol
      ref={list}
      className={s.timeline}
      aria-label={en ? "Public action history" : "公开行动线"}
    >
      {rows.map((event, i) => {
        const { actor, street } = event;
        return (
          <li key={i} data-user={actor === view.hero}>
            {(i === 0 || rows[i - 1].street !== street) && (
              <div>{practiceStreet(street)}</div>
            )}
            <button
              disabled={disabled || (!view.complete && !replay)}
              onClick={() => choose(i)}
            >
              <small>{i + 1}</small>
              <strong>
                {names[actor]}
                {actor === view.hero && (en ? " · You" : " · 你")}
              </strong>
              <span>
                {actionText(event, en)}
                {view.marks.includes(i) ? " ★" : ""}
              </span>
            </button>
          </li>
        );
      })}
      {replay && (
        <li className={s.here}>
          {practiceStreet(view.street)} · {names[view.actor!]}{" "}
          {en ? "to act" : "行动前"}
        </li>
      )}
      {!rows.length && !replay && (
        <li className={s.empty}>
          {en
            ? "Blinds posted. Waiting for the first action."
            : "盲注已投入，等待首位玩家行动。"}
        </li>
      )}
    </ol>
  );
}
