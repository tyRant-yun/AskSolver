import { formatStrategyProbability } from "./probability-display";
import { useProductLocale } from "../../i18n/product-locale";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  distributionSegments,
  summarizeRange,
  type RangeDistributionRow,
} from "./range-distribution";
import { Board, Card, Icon } from "../../shared/ui";
import type { TurnPath } from "../../../contracts/solver/turn";
import { actionLabel, actionPresentation, type ActionSizeContext } from "./action-label";
import { actionPaint } from "./action-colors";
import "./SpotLine.css";
import "./SpotRail.css";

export type DecisionColumn = {
  actions: string[];
  availableActions?: readonly boolean[];
  actor: 0 | 1;
  context?: ActionSizeContext;
};
export type BranchControl = {
  read: (depth: number) => Promise<DecisionColumn | undefined>;
  replace: (depth: number, index: number, label: string) => void;
};
type Props = {
  horizontal: boolean;
  overview?: ReactNode;
  labels: string[];
  path: number[] | TurnPath;
  board: string[];
  pot: number | null;
  live?: DecisionColumn;
  title: string;
  locked: boolean;
  pendingAction?: number;
  move: () => void;
  back: (depth: number) => void;
  redeal: (depth: number) => void;
  choose: (index: number) => void;
  branch?: BranchControl;
  identity: string;
  children: ReactNode;
};

const seat = (n: 0 | 1) => (n === 0 ? "OOP" : "IP");
function ActionRow({
  action,
  node,
  selected,
  pending,
  disabled,
  onClick,
}: {
  action: string;
  node: DecisionColumn;
  selected?: boolean;
  pending?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const { locale } = useProductLocale();
  const { name: amount, label, compactSize, raise } = actionPresentation(action, node.context, locale);
  return (
    <button
      type="button"
      className="spot-action"
      title={label}
      aria-label={label}
      aria-pressed={selected}
      data-pending={pending || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <i style={{ background: actionPaint(action, node.actions) }} />
      <span>{amount.replace("下注至 ", "下注 ")}</span>
      {compactSize && <small data-raise-size={raise}>{compactSize}</small>}
      {selected && (
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16">
          <path
            d="m3 8 3 3 7-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      )}
    </button>
  );
}

export function RailRange({
  rows,
  player,
  open,
}: {
  rows: RangeDistributionRow[];
  player: string;
  open?: () => void;
}) {
  const { t } = useProductLocale();
  const { summary, line } = useMemo(() => {
    const summary = summarizeRange(rows);
    const curve = distributionSegments(rows, "equity");
    const line = curve
      ?.map(
        ({ x1, value }, i) =>
          (i === 0 ? "M0 " : " V") +
          (100 - value * 100).toFixed(3) +
          " H" +
          (x1 * 200).toFixed(3),
      )
      .join("");
    return { summary, line };
  }, [rows]);
  if (!line || summary.meanEquity == null) return null;
  return (
    <div className="spot-extra">
      <section
        className="spot-range"
        data-player={player}
        aria-label={`${player} ${t("fullRange")}`}
      >
        <header>
          <b>{player} {t("range")}</b>
          <span>{summary.positiveCombos} {t("combos")}</span>
        </header>
        <svg
          viewBox="0 0 200 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={t("equityCurve")}
        >
          <path fill="currentColor" opacity=".1" d={line + " V100 H0 Z"} />
          <path
            stroke="currentColor"
            opacity=".4"
            strokeDasharray="4 4"
            d="M0 50H200"
          />
          <path stroke="currentColor" strokeWidth="2" fill="none" d={line} />
        </svg>
        <div>
          <span>
            EQ <b>{formatStrategyProbability(summary.meanEquity,{digits:1})}</b>
          </span>
          {summary.meanEvBb != null && (
            <span>
              EV <b>{summary.meanEvBb.toFixed(2)} bb</b>
            </span>
          )}
        </div>
        {open && (
          <button type="button" onClick={open}>
            {t("compareRanges")}
          </button>
        )}
      </section>
    </div>
  );
}

export function SpotLine({
  horizontal,
  overview,
  labels,
  path,
  board,
  pot,
  live,
  title,
  locked,
  pendingAction,
  move,
  back,
  redeal,
  choose,
  branch,
  identity,
  children,
}: Props) {
  const { t, locale } = useProductLocale();
  const street = (count: number) => t(count === 3 ? "flop" : count === 4 ? "turn" : count === 5 ? "river" : "board");
  const [edges, setEdges] = useState({ left: false, right: false });
  const rail = useRef<HTMLDivElement>(null);
  const history = useRef(new Map<string, DecisionColumn>());
  const [, redraw] = useState(0);
  const key = JSON.stringify([identity, path]);
  const depth = labels.length;
  const at = (i: number) => JSON.stringify([identity, path.slice(0, i)]);
  const deals = path.filter(
    (step) => typeof step !== "number" && step.kind === "deal",
  ).length;
  const start = board.length - deals;
  const initial = board.slice(0, Math.max(0, start));
  const latest = useRef(branch);
  latest.current = branch;
  const ready = !!branch && !locked;
  useEffect(() => {
    if (locked) return;
    if (live) history.current.set(key, live);
    const parents = new Set(path.map((_, i) => at(i)));
    for (const cached of history.current.keys())
      if (cached !== key && !parents.has(cached))
        history.current.delete(cached);
    if (!ready) return;
    let stale = false;
    async function restore() {
      for (let i = 0; i < depth; i++) {
        const step = path[i],
          id = at(i);
        if (stale) return;
        if (
          step === undefined ||
          (typeof step === "object" && step.kind === "deal") ||
          history.current.has(id)
        )
          continue;
        try {
          const node = await latest.current?.read(i);
          if (stale) return;
          if (node) {
            history.current.set(id, node);
            redraw((v) => v + 1);
          }
        } catch {
          /* Leave the saved step navigable when a parent cannot be read. */
        }
      }
    }
    void restore();
    return () => {
      stale = true;
    };
  }, [key, ready, locked, !!live]);
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const locate = () => {
      const offset = horizontal ? el.scrollLeft : el.scrollTop;
      const size = horizontal
        ? el.scrollWidth - el.clientWidth
        : el.scrollHeight - el.clientHeight;
      const left = offset > 1,
        right = size - offset > 1;
      setEdges((old) =>
        old.left === left && old.right === right ? old : { left, right },
      );
    };
    const reveal = () => {
      el.scrollTo(
        horizontal ? el.scrollWidth : 0,
        horizontal ? 0 : el.scrollHeight,
      );
      locate();
    };
    el.addEventListener("scroll", locate);
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", locate);
    };
  }, [key, horizontal]);
  const moveLabel = horizontal ? t("left") : t("top");
  const returnButton = (i: number, caption: string) => (
    <button
      type="button"
      className="spot-head"
      title={locale === "en" ? `Before ${caption} acts` : "查看 " + caption + " 决策前"}
      aria-label={locale === "en" ? `Before decision ${i + 1}` : "返回第 " + (i + 1) + " 步决策前"}
      onClick={() => back(i)}
    >
      {caption}
    </button>
  );
  return (
    <aside className="hu-path spot-line" aria-label={t("huLine")}>
      <div className="spot-tools">
        {!horizontal && <strong>{t("line")}</strong>}
        <button
          type="button"
          aria-label={t("root")}
          title={t("toRoot")}
          onClick={() => back(0)}
        >
          <Icon name="layers" size={15} />
        </button>
        <button
          type="button"
          aria-label={t("back")}
          title={t("back")}
          disabled={!depth}
          onClick={() => back(depth - 1)}
        >
          <svg viewBox="0 0 24 24">
            <path d="M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2" />
          </svg>
        </button>
        <button
          type="button"
          aria-label={moveLabel}
          title={moveLabel}
          onClick={move}
        >
          <svg viewBox="0 0 24 24">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d={horizontal ? "M10 4v16" : "M3 10h18"} />
          </svg>
        </button>
      </div>
      {!!initial.length && (
        <section className="spot-board">
          <div>
            <b>{street(horizontal ? start : board.length)}</b>
            <span>
              {t("pot")}{" "}
              <strong>{pot == null ? "—" : pot.toFixed(2) + " bb"}</strong>
            </span>
          </div>
          <Board cards={horizontal ? initial : board} small />
        </section>
      )}
      {horizontal && (edges.left || edges.right) && (
        <div className="spot-tools spot-pan">
          {[-1, 1].map((dir) => (
            <button
              key={dir}
              type="button"
              title={dir === -1 ? t("earlier") : t("later")}
              aria-label={dir === -1 ? t("earlier") : t("later")}
              disabled={dir === -1 ? !edges.left : !edges.right}
              onClick={() =>
                rail.current?.scrollBy({
                  left: dir * rail.current.clientWidth * 0.7,
                  behavior: "smooth",
                })
              }
            >
              <svg viewBox="0 0 24 24">
                <path d={dir === -1 ? "M15 5 8 12l7 7" : "M9 5l7 7-7 7"} />
              </svg>
            </button>
          ))}
        </div>
      )}
      <div className="hu-path-steps spot-scroll" ref={rail}>
        <div className="spot-track" data-long={depth >= 3}>
          {labels.map((label, i) => {
            const step = path[i],
              node = history.current.get(at(i));
            if (typeof step === "object" && step.kind === "deal")
              return (
                <button
                  className="spot-deal"
                  key={i}
                  type="button"
                  data-deal={step.card}
                  aria-label={label}
                  title={t("redeal")}
                  onClick={() => redeal(i)}
                >
                  <b>{street(board.indexOf(step.card) + 1)}</b>
                  <Card card={step.card} small />
                </button>
              );
            const selected = typeof step === "number" ? step : step?.index;
            const match =
              /^(?:(?:翻牌|转牌|河牌|当前街) · )?(OOP|IP) (?:· )?(.+)$/.exec(
                label,
              );
            const name = node ? seat(node.actor) : (match?.[1] ?? t("action"));
            return (
              <section className="spot-column" key={i} aria-label={label}>
                {returnButton(i, name)}
                {node &&
                branch &&
                selected !== undefined &&
                node.actions[selected] ? (
                  node.actions.map((action, n) => (
                    <ActionRow
                      key={n}
                      action={action}
                      node={node}
                      selected={selected === n}
                      disabled={locked || node.availableActions?.[n] === false}
                      onClick={() => {
                        if (selected === n) back(i + 1);
                        else
                          branch.replace(
                            i,
                            n,
                            actionLabel(action, node.context, locale),
                          );
                      }}
                    />
                  ))
                ) : (
                  <button
                    type="button"
                    className="spot-action"
                    aria-pressed="true"
                    aria-label={label}
                    onClick={() => back(i + 1)}
                  >
                    {match?.[2] ?? label}
                  </button>
                )}
              </section>
            );
          })}
          <section
            className="spot-column spot-current"
            role="group"
            aria-label={t("currentActions")}
            aria-current="step"
          >
            <div className="spot-head">
              <b>{live ? seat(live.actor) : title}</b>
              {live && <small>{t("toAct")}</small>}
            </div>
            {live
              ? live.actions.map((action, n) => (
                  <ActionRow
                    key={n}
                    node={live}
                    action={action}
                    pending={pendingAction === n}
                    disabled={locked || live.availableActions?.[n] === false}
                    onClick={() => choose(n)}
                  />
                ))
              : children}
          </section>
        </div>
      </div>
      {overview}
    </aside>
  );
}
