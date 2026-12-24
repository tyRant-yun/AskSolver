import { getProductLocale } from "../../i18n/product-locale";
import { practiceUi, practiceStreet } from "../../i18n/practice-messages";
import { ScrubSlider } from "../../shared/ScrubSlider";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { HandView } from "./domain";

import s from "./HuPlay.module.css";

export function ReplayControls({
  hand,
  index,
  ready,
  busy,
  failed,
  onSeek,
}: {
  hand: HandView;
  index: number;
  ready: boolean;
  busy: boolean;
  failed: boolean;
  onSeek: (sequence: number) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const count = hand.events.length;
  const current = hand.events[index];
  const marks = hand.marks
    .filter((i) => i >= 0 && i < count)
    .sort((a, b) => a - b);
  const nextMark = marks.find((i) => i > index) ?? marks[0];
  useEffect(() => {
    if (busy || failed) {
      setPlaying(false);
      return;
    }
    if (!playing || !ready) return;
    const id = setTimeout(() => onSeek(index + 1), 1600);
    return () => clearTimeout(id);
  }, [index, playing, ready, failed, busy, onSeek]);
  // Several key events can arrive before the router commits a new location.
  const cursor = useRef(index);
  useLayoutEffect(() => {
    cursor.current = index;
    function seekKey(e: KeyboardEvent) {
      if (
        busy ||
        e.defaultPrevented ||
        e.altKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.metaKey ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable ||
            e.target.closest("input,select,textarea,[role=slider]")))
      )
        return;
      const step = (
        {
          ArrowLeft: cursor.current - 1,
          ArrowRight: cursor.current + 1,
          Home: 0,
          End: count - 1,
        } as Record<string, number>
      )[e.key];
      if (step === undefined) return;
      e.preventDefault();
      setPlaying(false);
      if (step >= 0 && step <= count && step !== cursor.current) {
        cursor.current = step;
        onSeek(step);
      }
    }
    window.addEventListener("keydown", seekKey);
    return () => window.removeEventListener("keydown", seekKey);
  }, [index, count, busy, onSeek]);
  function seek(i: number) {
    setPlaying(false);
    onSeek(i);
  }
  return (
    <div
      className={s.transport}
      role="group"
      aria-label={practiceUi("原手回放")}
    >
      <div className={s.progress}>
        <b>
          {practiceStreet(current.street)} ·{" "}
          {getProductLocale() === "en"
            ? current.actor === hand.hero
              ? "Before your action"
              : "Before opponent action"
            : (current.actor === hand.hero ? "你" : "对手") + "行动前"}
        </b>
        <ScrubSlider
          aria-label={practiceUi("回放进度")}
          step={1}
          min={1}
          max={count}
          value={index + 1}
          disabled={busy || count === 1}
          aria-valuetext={
            getProductLocale() === "en"
              ? "Step " + (index + 1) + " of " + count
              : practiceUi("第") +
                " " +
                (index + 1) +
                " " +
                practiceUi("步，共") +
                " " +
                count +
                " " +
                practiceUi("步")
          }
          onGrab={() => setPlaying(false)}
          onValue={(v) => seek(v - 1)}
        />
        <span>
          {index + 1} / {count}
        </span>
      </div>
      <div className={s.transportButtons}>
        <button disabled={busy || !index} onClick={() => seek(0)} title="Home">
          {practiceUi("首步")}
        </button>
        <button
          disabled={busy || !index}
          onClick={() => seek(index - 1)}
          title="←"
        >
          {practiceUi("上一步")}
        </button>
        <button
          className={s.primary}
          disabled={busy || failed}
          aria-pressed={playing}
          onClick={() => setPlaying((v) => !v)}
        >
          {playing ? practiceUi("暂停") : practiceUi("播放")}
        </button>
        <button disabled={busy} onClick={() => seek(index + 1)} title="→">
          {index + 1 === count ? practiceUi("结算") : practiceUi("下一步")}
        </button>
        {!!marks.length && (
          <button
            disabled={busy || nextMark === index}
            onClick={() => seek(nextMark)}
            title={
              practiceUi("定位第") +
              " " +
              (nextMark + 1) +
              " " +
              practiceUi("步")
            }
          >
            ★ {marks.length === 1 ? practiceUi("疑问") : practiceUi("下一疑问")}
          </button>
        )}
        <small>{practiceUi("← → 逐步回放")}</small>
      </div>
    </div>
  );
}
