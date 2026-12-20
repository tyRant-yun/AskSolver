import { useEffect, useRef, type ReactNode } from "react";
import { Board, Card, Icon } from "../../shared/ui";
import type { TurnPath } from "../../../contracts/solver/turn";

type Props = {
  labels: string[];
  steps?: TurnPath;
  board: string[];
  pot: number | null;
  root?: string;
  horizontal: boolean;
  move: () => void;
  navigate: (depth: number) => void;
  children: ReactNode;
};

export function StudyPath({
  labels,
  steps,
  board,
  pot,
  root,
  horizontal,
  move,
  navigate,
  children,
}: Props) {
  const rail = useRef<HTMLDivElement>(null);
  const depth = labels.length;
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    // Bring the new decision into view without scrolling the page.
    el.scrollLeft = horizontal ? el.scrollWidth : 0;
    el.scrollTop = horizontal ? 0 : el.scrollHeight;
  }, [depth, horizontal]);
  const moveLabel = horizontal ? "行动线移至左侧" : "行动线移至顶部";
  return (
    <aside className="hu-path" aria-label="HU 行动线">
      <header>
        <strong>行动线</strong>
        <button
          type="button"
          disabled={!depth}
          title="返回上一步"
          aria-label="返回上一步"
          onClick={() => navigate(depth - 1)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path d="M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2" />
          </svg>
        </button>
        <button
          type="button"
          title={moveLabel}
          aria-label={moveLabel}
          onClick={move}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d={horizontal ? "M10 4v16" : "M3 10h18"} />
          </svg>
        </button>
      </header>
      <div className="hu-path-steps" ref={rail}>
        {!root && board.length > 0 && (
          <section className="hu-board-card" data-card-count={board.length}>
            <div>
              <b>
                {board.length === 3
                  ? "翻牌"
                  : board.length === 4
                    ? "转牌"
                    : "河牌"}
              </b>
              <span>{pot == null ? "—" : pot.toFixed(2) + " bb"}</span>
            </div>
            <Board cards={board} small />
          </section>
        )}
        <div className="rl-line">
          <button
            type="button"
            aria-current={depth === 0 ? "step" : undefined}
            onClick={() => navigate(0)}
          >
            <Icon name="layers" size={15} />
            {root ?? "求解起点"}
          </button>
          {labels.map((label, i) => {
            const step = steps?.[i];
            const seat = /^(OOP|IP) · /.exec(label);
            const card = step?.kind === "deal" ? step.card : null;
            return (
              <button
                key={i}
                type="button"
                aria-label={label}
                aria-current={i + 1 === depth ? "step" : undefined}
                onClick={() => navigate(i + 1)}
                data-deal={card || undefined}
              >
                <span>{seat?.[1] ?? String(i + 1).padStart(2, "0")}</span>
                {card ? (
                  <>
                    {board.indexOf(card) === 3 ? "转牌" : "河牌"}
                    <Card card={card} small />{" "}
                  </>
                ) : (
                  label.slice(seat?.[0].length ?? 0)
                )}
              </button>
            );
          })}
        </div>
        {children}
      </div>
    </aside>
  );
}
