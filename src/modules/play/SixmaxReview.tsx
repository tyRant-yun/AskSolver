import { useEffect, useState } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import { practiceStreet } from "../../i18n/practice-messages";
import { gameCall } from "./client";
import type { HandView } from "./domain";
import { headsUpTableContext } from "./heads-up-context";
import type { HeroReferenceRange } from "./review";
import { BotRangeDetails } from "./BotRangeDetails";
import {
  actionText,
  bb,
  pricedEvents,
  sixmaxReference,
  sixmaxStudyBlock,
  sixmaxStudyNotice,
} from "./sixmax-practice";
import { positions } from "./seating";
import hu from "./HuPlay.module.css";
import s from "./Sixmax.module.css";

function RangeStatus({ snapshot }: { snapshot: HandView }) {
  const en = useProductLocale().locale === "en";
  const [result, setResult] = useState<HeroReferenceRange | null>();
  useEffect(() => {
    let active = true;
    void gameCall<HeroReferenceRange>("game_review_hero_range", {
      handId: snapshot.id,
      decision: snapshot.events.length,
      allowActionTemplate: false,
    })
      .then((value) => {
        if (active) setResult(value);
      })
      .catch(() => {
        if (active) setResult(null);
      });
    return () => {
      active = false;
    };
  }, [snapshot]);
  if (result === undefined)
    return <span>{en ? "Checking reference…" : "正在核对参考表…"}</span>;
  const reference = sixmaxReference(snapshot, result);
  if (reference)
    return (
      <div data-range="available">
        <span>
          {en ? "Preflop reference · " : "翻前参考 · "}
          {reference.source.name} · {reference.source.hash.slice(0, 10)}
        </span>
        <BotRangeDetails
          owner="Hero"
          title={
            en
              ? "Your preflop reach, board blockers applied"
              : "你的翻前到达范围，已移除公共牌阻断"
          }
          board={snapshot.board}
          weights={reference.weights}
        />
      </div>
    );
  return (
    <span data-range="unavailable">
      {result === null
        ? en
          ? "Could not verify the six-max table. No grade."
          : "六人参考表核对失败，不评分。"
        : en
          ? "No matching six-max table. No grade or heads-up substitute."
          : "缺少匹配的六人参考表，不套用单挑表，不评分。"}
    </span>
  );
}

export function SixmaxReview({
  hand,
  snapshot,
  sequence,
  disabled,
  seek,
  study,
}: {
  hand: HandView;
  snapshot?: HandView;
  sequence: number;
  disabled: boolean;
  seek: (decision?: number) => void;
  study: () => void;
}) {
  const en = useProductLocale().locale === "en";
  const own = snapshot?.hero === snapshot?.actor;
  const block = snapshot ? sixmaxStudyBlock(snapshot) : "actor";
  const context =
    snapshot && !block ? headsUpTableContext(snapshot) : undefined;
  const next = hand.decisions.find((d) => d.sequence > sequence);
  const marked = hand.marks.includes(sequence);
  const nextMark = hand.marks.find((m) => m > sequence) ?? hand.marks[0];
  const chosen = pricedEvents(hand)[sequence];
  const call = snapshot?.legal.find((a) => a.kind === "call")?.amount ?? 0;
  return (
    <section className={s.review} aria-label={en ? "Review" : "逐步复盘"}>
      <div className={s.row}>
        <strong>
          {en ? "Before step " : "行动前 "}
          {sequence + 1} / {hand.events.length}
          {marked && " ★"}
        </strong>
        <button
          disabled={disabled || sequence === 0}
          onClick={() => seek(sequence - 1)}
        >
          {en ? "Back" : "上一步"}
        </button>
        <button
          disabled={disabled || sequence + 1 >= hand.events.length}
          onClick={() => seek(sequence + 1)}
        >
          {en ? "Forward" : "下一步"}
        </button>
        <button
          disabled={disabled || !next}
          onClick={() => seek(next?.sequence)}
        >
          {en ? "My next action" : "到我的下一步"}
        </button>
        {nextMark !== undefined && nextMark !== sequence && (
          <button disabled={disabled} onClick={() => seek(nextMark)}>
            {en ? "Next mark" : "跳到标记"} · {nextMark + 1}
          </button>
        )}
        <button disabled={disabled} onClick={() => seek()}>
          {en ? "Show result" : "回到结算"}
        </button>
      </div>
      {snapshot && (
        <>
          <div className={s.line}>
            <strong>
              {practiceStreet(snapshot.street)} ·{" "}
              {(snapshot.session?.positions ?? positions(6))[snapshot.actor!]}
            </strong>
            {own && (
              <span>
                {en ? "To call " : "待跟 "}
                {bb(call)}
              </span>
            )}
            {context && (
              <span>
                {context.solverSeats[0].position} (OOP) ·{" "}
                {context.solverSeats[1].position} (IP)
              </span>
            )}
            {own && (
              <RangeStatus
                key={snapshot.id + "/" + sequence}
                snapshot={snapshot}
              />
            )}
          </div>
          <details key={sequence} className={s.choice}>
            <summary>
              {en ? "Reveal original action" : "查看当时的行动"}
            </summary>
            <strong>{actionText(chosen, en)}</strong>
            {chosen.kind === "raise" && (
              <span>
                {" "}
                · {en ? "Added " : "实际再投 "}
                {bb(chosen.added)}
              </span>
            )}
          </details>
          <div className={s.line}>
            <span>{sixmaxStudyNotice(block, en)}</span>
            {context && (
              <span>
                {en
                  ? "The editor starts with hypothetical ranges. Verify both ranges before solving."
                  : "研究页会预填假设范围，求解前请确认双方范围。"}
              </span>
            )}
            <button
              className={hu.primary}
              disabled={disabled || !context}
              onClick={study}
            >
              {en ? "Study this spot" : "送入局部研究"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
