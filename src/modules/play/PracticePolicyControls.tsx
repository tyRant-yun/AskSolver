import type { PracticeView } from "./practice";
import { useProductLocale } from "../../i18n/product-locale";
import s from "./PracticeSpot.module.css";

export function PracticePause({
  pause,
  disabled,
  resume,
}: {
  pause: NonNullable<PracticeView["pause"]>;
  disabled: boolean;
  resume: (operation: "resume" | "approximate") => void;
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
        onClick={() => resume("resume")}
      >
        {en ? "Retry study" : "重试原档"}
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
  sizes,
  raise,
  disabled,
  choose,
}: {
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
      aria-label={en ? "Study sizes" : "原档尺度"}
    >
      <span>{en ? "Study" : "档内"}</span>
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
      <small data-error={outside} role="status">
        {outside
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
