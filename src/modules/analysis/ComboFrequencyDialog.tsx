import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies,setRawConditionalFrequencies} from "./conditional-frequency-display";
import { formatProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyText } from "../../i18n/study-copy";
import { useEffect, useId, useRef } from "react";
import type { MouseEvent } from "react";
import { ComboCards } from "../../shared/ui";
import { handClasses } from "../study/domain";
import { actionColor, actionLabel } from "./ResultViews";
import type { ResultRow } from "./ResultViews";
import s from "./ComboFrequencyDialog.module.css";


// Compare the cards without relying on the order returned by a query page.
function comboKey(combo: string) {
  const cards = combo.replace(/\s/g, "").match(/[AKQJT2-9][shdc]/gi);
  return cards?.length === 2
    ? cards
        .map((card) => card[0].toUpperCase() + card[1].toLowerCase())
        .sort()
        .join("")
    : combo;
}

function unavailableReason(row: ResultRow | undefined, blocked: boolean) {
  if (blocked || row?.availability === "dead") return studyText("blockedByBoard");
  if (!row || row.availability === "outside-input-range")
    return studyText("outsideTheInputRange");
  if (row.availability === "unreachable") return studyText("unreachableOnThisLine");
  if (row.availability === "not-actor" || row.availability === "not_actor")
    return studyText("notTheActingPlayer");
  if (row.availability !== "available") return studyText("noStrategyForThisCombo");
  return null;
}

export function ComboFrequencyDialog({
  hand,
  rows,
  actions,
  board,
  loading,
  error,
  onRetry,
  actionNames,
  onClose,
  onInspect,
}: {
  hand: string;
  rows: ResultRow[];
  actions: string[];
  board: string[];
  loading: boolean;
  error?: string;
  onRetry?: () => void;
  actionNames: string[];
  onClose: () => void;
  onInspect: (combo: string) => void;
}) {
  const showRaw=useRawConditionalFrequencies();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdropStart = useRef(false);
  const headingId = useId();
  const descriptionId = useId();
  const combos = handClasses.find((item) => item.label === hand)?.combos ?? [];
  const byCombo = new Map(rows.map((row) => [comboKey(row.combo), row]));
  const boardCards = new Set(
    board.map((card) => card[0].toUpperCase() + card[1].toLowerCase()),
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    const returnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      queueMicrotask(() => {
        if (!dialog?.open && returnFocus?.isConnected) returnFocus.focus();
      });
    };
  }, []);

  function isBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const rect = event.currentTarget.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className={s.dialog}
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        backdropStart.current = isBackdrop(event);
      }}
      onClick={(event) => {
        if (backdropStart.current && isBackdrop(event)) onClose();
        backdropStart.current = false;
      }}
    >
      <div className={s.content}>
        <header className={s.header}>
          <div>
            <p className={s.eyebrow}>{studyText("suitedCombinations")}</p>
            <h2 id={headingId}>{hand}{studyText("actionFrequencies")}</h2>
          </div>
          <button
            type="button"
            className={s.close}
            onClick={onClose}
            aria-label={studyText("closeComboFrequencies")}
            autoFocus
          >{studyText("close")}<span aria-hidden="true">×</span>
          </button>
        </header>
        <div className={s.body} aria-busy={loading && !error}>
          <p id={descriptionId} className={s.explanation}>{studyText("actionFrequencyIsConditionalOnHoldingThisExact")}</p>
          <p className={s.summary}>{studyText("total")}{combos.length}{studyText("possibleCombosIncludingBlockedAndOutOfRange")}</p>
          {error ? (
            <div className={s.error} role="alert">
              <strong>{studyText("couldNotLoadComboFrequencies")}</strong>
              <p>{error}</p>
              {onRetry && (
                <button
                  type="button"
                  className={s.inspect}
                  onClick={onRetry}
                  disabled={loading}
                >{studyText("reloadComboFrequencies")}</button>
              )}
            </div>
          ) : loading ? (
            <p className={s.loading} role="status">{studyText("loadingComboFrequencies")}</p>
          ) : (
            <div className={s.grid}>
              {combos.map((combo) => {
                const row = byCombo.get(comboKey(combo));
                const blocked =
                  boardCards.has(combo.slice(0, 2)) ||
                  boardCards.has(combo.slice(2));
                const reason = unavailableReason(row, blocked);
                const available = !reason && row?.availability === "available";
                const projected=projectConditionalFrequency(row?.allocation,actions.length,showRaw);
                const hasAllocation =
                  available && actions.length > 0 && row.allocation !== null;
                return (
                  <section
                    key={combo}
                    className={s.combo}
                    aria-label={studyText("value0ComboFrequencies", combo)}
                  >
                    <div className={s.comboHeader}>
                      <ComboCards combo={combo} />
                      <span className={s.weight}>{studyText("conditionalShare")}<b>{formatProbability(row?.conditionalProbability,{digits:1})}</b>
                      </span>
                    </div>
                    {reason ? (
                      <p className={s.unavailable}>{reason}{studyText("noActionFrequencies")}</p>
                    ) : !hasAllocation ? (
                      <p className={s.unavailable}>
                        {actions.length
                          ? studyText("notTheActingSeatNoActionFrequencies")
                          : studyText("noActionsAtThisNode")}
                      </p>
                    ) : (
                      <div className={s.frequencies}>
                        {projectConditionalFrequency(row.allocation,actions.length).projected&&<button type="button" aria-pressed={showRaw} onClick={()=>setRawConditionalFrequencies(!showRaw)}>{studyText(showRaw?"hideRawEffectiveZero":"showRawEffectiveZero",projectConditionalFrequency(row.allocation,actions.length).muted.size)}</button>}
                        {actions.map((action, index) => {
                          const value = projected.values[index];
                          const valid =
                            typeof value === "number" &&
                            Number.isFinite(value) &&
                            value >= 0 &&
                            value <= 1;
                          return (
                            <div key={action} className={s.frequency}>
                              <span className={s.actionName}>
                                {actionNames[index] ?? actionLabel(action, undefined, getProductLocale())}
                              </span>
                              <b>{valid ? conditionalFrequencyLabel(projected,index) : "—"}</b>
                              <span className={s.track} aria-hidden="true">
                                {valid && (
                                  <span
                                    style={{
                                      width: `${value * 100}%`,
                                      background: actionColor(action, actions),
                                    }}
                                  />
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {available && (
                      <button
                        type="button"
                        className={s.inspect}
                        onClick={() => onInspect(combo)}
                      >{studyText("viewComboEv")}</button>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
