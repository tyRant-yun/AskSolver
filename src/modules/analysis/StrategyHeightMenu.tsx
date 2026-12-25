import { formatProbability } from "./probability-display";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { useEffect, useId, useRef, useState } from "react";
import {
  formatEntryReach,
  type StrategyHeightMode,
} from "./strategy-range-height";

const names: Record<StrategyHeightMode, string> = {
  range: "\u8303\u56F4\u9AD8\u5EA6",
  normalized: "\u5F52\u4E00\u5316",
  full: "\u6EE1\u683C\u9AD8\u5EA6",
};
const modes: StrategyHeightMode[] = ["range", "normalized", "full"];
export function StrategyHeightMenu({
  mode,
  setMode,
  available,
  maximum,
}: {
  mode: StrategyHeightMode;
  setMode: (mode: StrategyHeightMode) => void;
  available: boolean;
  maximum: number;
}) {
  const id = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  function place() {
    const target = trigger.current,
      panel = popup.current;
    if (!target || !panel) return;
    const rect = target.getBoundingClientRect();
    const width = Math.min(240, window.innerWidth - 16);
    panel.style.width = width + "px";
    panel.style.left =
      Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + "px";
    const below = window.innerHeight - rect.bottom - 10;
    panel.style.top = below >= 140 ? rect.bottom + 6 + "px" : "auto";
    panel.style.bottom =
      below >= 140 ? "auto" : window.innerHeight - rect.top + 6 + "px";
    panel.style.maxHeight =
      Math.max(80, below >= 140 ? below : rect.top - 10) + "px";
  }
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);
  function close() {
    const panel = popup.current;
    if (panel?.matches(":popover-open")) panel.hidePopover();
    trigger.current?.focus();
  }
  function toggle() {
    const panel = popup.current;
    if (!panel) return;
    if (panel.matches(":popover-open")) return close();
    place();
    panel.showPopover();
    panel
      .querySelector<HTMLButtonElement>("button[aria-checked='true']")
      ?.focus();
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="hu-strategy-height-toggle"
        aria-label={studyText("strategyMatrixHeight")}
        aria-controls={id}
        aria-haspopup="menu"
        aria-expanded={open}
        popoverTarget={id}
        onClick={(event) => {
          event.preventDefault();
          toggle();
        }}
      >
        {studyText("height")}
        {studyTerm(names[mode])} <span aria-hidden="true">{"\u25BE"}</span>
      </button>
      <div
        ref={popup}
        id={id}
        popover="auto"
        className="hu-strategy-height-menu"
        role="menu"
        aria-label={studyText("strategyMatrixHeight")}
        onToggle={() =>
          setOpen(Boolean(popup.current?.matches(":popover-open")))
        }
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            close();
            return;
          }
          const enabled = [
            ...(popup.current?.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ) ?? []),
          ];
          const index = enabled.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            event.key === "ArrowDown"
              ? (index + 1) % enabled.length
              : event.key === "ArrowUp"
                ? (Math.max(index, 0) + enabled.length - 1) % enabled.length
                : event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? enabled.length - 1
                    : -1;
          if (next >= 0) {
            event.preventDefault();
            enabled[next]?.focus();
          }
        }}
      >
        <p>{studyText("strategyMatrixHeight")}</p>
        {modes.map((v) => (
          <button
            key={v}
            type="button"
            role="menuitemradio"
            aria-checked={v === mode}
            disabled={!available && v !== "full"}
            aria-label={studyTerm(names[v])}
            onClick={() => {
              setMode(v);
              close();
            }}
          >
            <i className="hu-strategy-height-mark" aria-hidden="true" />
            <strong>{studyTerm(names[v])}</strong>
            <small>
              {v === "range"
                ? studyText("probabilityAtFullHeight", formatProbability(1))
                : v === "normalized"
                  ? available
                    ? formatEntryReach(maximum) + studyText("atFullHeight")
                    : studyText("noVerifiedThreshold")
                  : studyText("fullHeightIfStrategyExists")}
            </small>
          </button>
        ))}
        <footer>
          {available
            ? studyText("heightShowsReachSegmentWidthsShowActionFrequencies")
            : studyText("ownReachWeightsUnavailableAtThisNode")}
        </footer>
      </div>
    </>
  );
}
