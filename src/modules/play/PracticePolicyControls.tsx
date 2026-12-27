import { useState } from "react";
import { gameCall } from "./client";
import type { PracticeView } from "./practice";
import { useProductLocale } from "../../i18n/product-locale";
import s from "./PracticeSpot.module.css";

export function CancelPracticeAction({
  handId,
  requestId,
  revision,
}: {
  handId: string;
  requestId: string;
  revision: number;
}) {
  const en = useProductLocale().locale === "en";
  const [phase, setPhase] = useState<"ready" | "waiting" | "confirm" | "retry">(
    "ready",
  );
  async function stop() {
    setPhase("waiting");
    try {
      const { cancelled } = await gameCall<{ cancelled: boolean }>(
        "game_practice_cancel",
        {
          handId,
          cancellationId: requestId,
          actionRevision: revision,
        },
      );
      // Only the original game_act result plus the subsequent game_get
      // can put the chips back on screen. Never undo an acknowledged move.
      setPhase(cancelled ? "confirm" : "retry");
    } catch {
      setPhase("retry");
    }
  }
  const text = {
    ready: en ? "Cancel submission" : "取消本次提交",
    waiting: en ? "Cancelling…" : "正在取消…",
    confirm: en ? "Checking hand…" : "核对牌局中…",
    retry: en ? "Retry cancellation" : "重试取消",
  }[phase];
  return (
    <button
      type="button"
      onClick={() => void stop()}
      disabled={phase === "waiting" || phase === "confirm"}
    >
      {text}
    </button>
  );
}

export function PracticePause({
  pause,
  canRestore,
  disabled,
  resume,
}: {
  pause: NonNullable<PracticeView["pause"]>;
  disabled: boolean;
  canRestore?: boolean;
  resume: (operation: "resume" | "restore" | "approximate") => void;
}) {
  const en = useProductLocale().locale === "en";
  const title = {
    "off-tree": en
      ? "Off tree · the actual amount is saved."
      : "行动超出原树，已保留实际金额。",
    mismatch: en
      ? "The study no longer matches the hand."
      : "原档与手牌条件不符。",
    unavailable: en
      ? "Study unavailable. Restore the original."
      : "原档暂不可用，可先恢复原档。",
    unreachable: en
      ? "No strategy for this decision."
      : "当前节点没有可用策略。",
  }[pause];
  return (
    <div className={s.pause}>
      <span role="status">
        <strong>{en ? "Hand paused" : "本手暂停"}</strong> · {title}
      </span>
      <button
        type="button"
        disabled={disabled || pause === "off-tree"}
        onClick={() => resume(canRestore ? "restore" : "resume")}
      >
        {canRestore
          ? en
            ? "Restore this study from Trash"
            : "从回收站恢复本手原档"
          : en
            ? "Retry study"
            : "重试原档"}
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => resume("approximate")}
      >
        {en ? "Switch to ungraded estimates" : "改用近似对手，后续不评分"}
      </button>
    </div>
  );
}
export function StudySizes({
  practice = false,
  sizes,
  raise,
  disabled,
  choose,
}: {
  practice?: boolean;
  sizes: number[];
  raise: string;
  disabled: boolean;
  choose: (s: string) => void;
}) {
  const en = useProductLocale().locale === "en",
    value = Number(raise);
  const outside =
    raise.trim() !== "" &&
    Number.isFinite(value) &&
    !sizes.some((n) => n / 100 === value);
  return (
    <div
      className={s.sizes}
      role="group"
      aria-label={
        practice
          ? en
            ? "Practice sizes"
            : "练习尺度"
          : en
            ? "Study sizes"
            : "原档尺度"
      }
    >
      <span>
        {practice ? (en ? "Raise to" : "目标额") : en ? "Study" : "档内"}
      </span>
      {sizes.length ? (
        sizes.map((n) => (
          <button
            type="button"
            key={n}
            disabled={disabled}
            aria-pressed={value === n / 100}
            onClick={() => choose(String(n / 100))}
          >
            {n / 100} bb
          </button>
        ))
      ) : (
        <b>{en ? "No raise" : "无加注"}</b>
      )}
      <small data-error={outside && !practice} role="status">
        {outside && practice
          ? en
            ? "Uses the actual legal amount"
            : "按实际合法金额重算"
          : outside
            ? en
              ? "Off tree · play will pause"
              : "树外金额，提交后将暂停"
            : en
              ? "Tap a size to fill the amount"
              : "点击尺度填入目标额"}
      </small>
    </div>
  );
}
