import { useEffect, useId, useRef, useState } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import type { MessageKey } from "../../i18n/catalog";
import { brandIcon } from "../../shared/brand";

const choices = ["coral", "whale", "dragon"] as const;
export type CoachAppearance = (typeof choices)[number];

const storageKey = "asksolver.research.coach-appearance.v1";
const labels: Record<CoachAppearance, MessageKey> = {
  coral: "coachAppearanceBrand",
  whale: "coachAppearanceWhale",
  dragon: "coachAppearanceDragon",
};
export const coachTitles: Record<CoachAppearance, MessageKey> = {
  coral: "coachTip",
  whale: "coachWhaleTip",
  dragon: "coachDragonTip",
};

const portraits = {
  whale: {
    image: "/coach-skins/deepseek-whale.png",
    outline:
      "M.5 .03C.69 .03 .85 .15 .89 .37C.9 .44 .98 .50 .98 .59C.98 .68 .9 .72 .85 .73C.79 .89 .68 .97 .50 .97C.32 .97 .21 .89 .15 .73C.10 .72 .02 .68 .02 .59C.02 .50 .1 .44 .11 .37C.15 .15 .31 .03 .50 .03Z",
  },
  dragon: {
    image: "/coach-skins/gpt-dragon.png",
    outline:
      "M.12 .14Q.17 .005 .24 .055L.34 .125Q.5 .075 .66 .125L.76 .055Q.83 .005 .88 .14L.96 .38Q.995 .46 .965 .59L.90 .77Q.87 .85 .79 .88L.56 .975Q.50 1 .44 .975L.21 .88Q.13 .85 .1 .77L.035 .59Q.005 .46 .04 .38Z",
  },
};

export function useCoachAppearance() {
  const [appearance, setAppearance] = useState<CoachAppearance>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === "whale" || saved === "dragon") return saved;
    } catch {
      // The current tab can still use an appearance without storage.
    }
    return "coral";
  });

  function selectAppearance(next: CoachAppearance) {
    setAppearance(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Private browsing or blocked storage can limit persistence.
    }
  }

  return { appearance, selectAppearance };
}

export function CoachMark({
  appearance = "coral",
}: {
  appearance?: CoachAppearance;
}) {
  const id = useId();
  if (appearance !== "coral") {
    const { image, outline } = portraits[appearance];
    const clipPath = `url(#${id})`;
    return (
      <span
        className="rl-coach-portrait"
        data-portrait={appearance}
        aria-hidden="true"
      >
        <svg className="rl-coach-clip" width="0" height="0">
          <defs>
            <clipPath id={id} clipPathUnits="objectBoundingBox">
              <path d={outline} />
            </clipPath>
          </defs>
        </svg>
        <span className="rl-coach-crest" style={{ clipPath }}>
          <img src={image} alt="" draggable={false} style={{ clipPath }} />
        </span>
      </span>
    );
  }
  return (
    <img
      className="rl-coach-mark"
      src={brandIcon}
      alt=""
      draggable={false}
      aria-hidden="true"
    />
  );
}

export function CoachAppearancePicker({
  appearance,
  onSelect,
}: {
  appearance: CoachAppearance;
  onSelect: (choice: CoachAppearance) => void;
}) {
  const id = useId();
  const { t } = useProductLocale();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  function place() {
    if (!trigger.current || !popup.current) return;
    const target = trigger.current.getBoundingClientRect();
    const panel = popup.current;
    const below = target.bottom + 5;
    panel.style.left =
      Math.max(
        8,
        Math.min(
          target.right - panel.offsetWidth,
          innerWidth - panel.offsetWidth - 8,
        ),
      ) + "px";
    panel.style.top =
      (below + panel.offsetHeight <= innerHeight - 8
        ? below
        : Math.max(8, target.top - panel.offsetHeight - 5)) + "px";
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
    popup.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="rl-appearance-trigger"
        aria-controls={id}
        aria-expanded={open}
        aria-haspopup="dialog"
        popoverTarget={id}
        onClick={(event) => {
          const panel = popup.current;
          if (!panel) return;
          event.preventDefault();
          if (panel.matches(":popover-open")) {
            close();
            return;
          }
          panel.showPopover();
          place();
          panel
            .querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
            ?.focus({ preventScroll: true });
        }}
      >
        {t("coachAppearance")}
      </button>
      <div
        id={id}
        ref={popup}
        popover="auto"
        className="rl-appearance-popover"
        role="dialog"
        aria-label={t("coachAppearance")}
        onToggle={() =>
          setOpen(Boolean(popup.current?.matches(":popover-open")))
        }
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
      >
        {choices.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={choice === appearance}
            onClick={() => {
              onSelect(choice);
              close();
            }}
          >
            <CoachMark appearance={choice} />
            <span>{t(labels[choice])}</span>
            <span aria-hidden="true">{choice === appearance ? "✓" : ""}</span>
          </button>
        ))}
        <a href="/coach-skins/NOTICE.txt" target="_blank" rel="noreferrer">
          {t("coachAppearanceNotice")}
        </a>
      </div>
    </>
  );
}
