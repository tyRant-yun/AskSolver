import { useState } from "react";
import {
  cardLabels,
  openingLabels,
  type LessonRow,
  type LessonSnapshot,
  type Opening,
} from "./model.ts";
import "./lesson.css";

function CardName({ code }: { code: string }) {
  const suits: Record<string, string> = { h: "♥", c: "♣", d: "♦", s: "♠" };
  return (
    <span className={"rl-lesson-card rl-lesson-" + code[1]} aria-label={code}>
      {code[0]}
      {suits[code[1]]}
    </span>
  );
}

function EquityPoints({ rows }: { rows: readonly LessonRow[] }) {
  const points = rows.filter((r) => r.percentile != null)
    .sort((a, b) => a.percentile! - b.percentile!);
  const [selected, select] = useState<number>();
  if (points.length < 2) return null;
  const active = points.find(pt => pt.reference === selected)
    ?? points.find(pt => pt.percentile === 50) ?? points[0];
  const x = 39 + active.percentile! * 2.74;
  const y = 108 - active.value * 94;
  return (
    <figure>
      <div className="rl-equity-focus" aria-live="polite" aria-atomic="true">
        <span>{active.label} <small>[{active.reference}]</small></span>
        <strong>{active.display}</strong>
      </div>
      <svg
        viewBox="0 0 334 134"
        role="img"
        aria-label="当前范围的权益分位点，横轴为累计权重，纵轴为权益"
      >
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line
              x1="39"
              x2="313"
              y1={108 - v * 0.94}
              y2={108 - v * 0.94}
              stroke="currentColor"
              opacity=".15"
            />
            <text x="33" y={112 - v * 0.94} textAnchor="end">
              {v}%
            </text>
            <text x={39 + v * 2.74} y="126" textAnchor="middle">
              {v}%
            </text>
          </g>
        ))}
        <g stroke="var(--rl-lesson-accent)" strokeDasharray="3 3" opacity=".6">
          <line x1={x} x2={x} y1={y} y2="108" />
          <line x1="39" x2={x} y1={y} y2={y} />
        </g>
        {points.map((pt) => (
          <circle
            key={pt.reference}
            cx={39 + pt.percentile! * 2.74}
            cy={108 - pt.value * 94}
            r={pt === active ? 6 : 4}
            onClick={() => select(pt.reference)}
            style={{ cursor: "pointer" }}
            fill="var(--rl-lesson-accent)"
          >
            <title>{pt.label + " · " + pt.display}</title>
          </circle>
        ))}
      </svg>
      <div className="rl-equity-points" role="group" aria-label="查看权益分位点">
        {points.map(pt => (
          <button type="button" key={pt.reference}
            aria-label={pt.label + " " + pt.display}
            aria-pressed={pt === active} onClick={() => select(pt.reference)}>
            <small>P{pt.percentile}</small>
            <b>{pt.display}</b>
          </button>
        ))}
      </div>
      <figcaption>
        横轴为范围累计权重，纵轴为权益。点选查看已核验的分位点。
      </figcaption>
    </figure>
  );
}

function ReadingBars({ rows }: { rows: readonly LessonRow[] }) {
  const limit = Math.max(...rows.map((r) => Math.abs(r.value))) || 1;
  const negative = rows.some((r) => r.value < 0);
  const unitSet = new Set(rows.map((r) => (r.unit === "bb" ? "bb" : "%")));
  return (
    <ol className="rl-lesson-readings">
      {rows.map((r) => {
        const width =
          (Math.abs(r.value) / (r.unit === "bb" ? limit : 1)) *
          (negative ? 50 : 100);
        return (
          <li key={r.reference}>
            <span>
              <small>[{r.reference}]</small> {r.label}
            </span>
            <strong>{r.display}</strong>
            {unitSet.size === 1 && (
              <span
                className="rl-lesson-bar"
                data-zero={negative || undefined}
                aria-hidden
              >
                <i
                  style={{
                    width: width + "%",
                    left:
                      (negative ? (r.value < 0 ? 50 - width : 50) : 0) + "%",
                  }}
                  data-loss={r.value < 0 || undefined}
                />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// One instance per saved turn. The parent owns the actual display lifecycle.
// The sole effectful output is an index into this turn's frozen allowlist.
export function LessonPanel({
  snapshot,
  states,
  onOpen,
  stale = false,
}: {
  snapshot: LessonSnapshot;
  states?: Readonly<Partial<Record<number, Opening>>>;
  onOpen?: (index: number) => void;
  stale?: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const { cards, board, combo, seat, references } = snapshot;
  const index = cards[selected] ? selected : 0;
  const card = cards[index];
  if (!card) return null;
  const plotted = card.kind === "equity" &&
    card.rows.filter(r => r.percentile != null).length >= 2;
  const other = plotted ? card.rows.filter(r => r.percentile == null) : card.rows;
  const state = stale ? "stale" : (states?.[index] ?? "inline");
  const disabled =
    stale ||
    Object.values(states ?? {}).includes("pending") ||
    state === "denied" ||
    state === "rendered" ||
    state === "stale";
  return (
    <section className="rl-lesson" aria-label="回答时的证据">
      <header>
        <strong>回答快照</strong>
        <span>{seat === 0 ? "OOP" : "IP"}</span>
        {combo && <span className="rl-lesson-board" aria-label={combo}>
          <CardName code={combo.slice(0, 2)} />
          <CardName code={combo.slice(2)} />
        </span>}
        <span className="rl-lesson-board">
          {board.map((c) => (
            <CardName key={c} code={c} />
          ))}
        </span>
        <small title={snapshot.path.length ? "路径 " + snapshot.path.join(" → ") : "根节点"}>
          {board.length === 3 ? "翻牌" : board.length === 4 ? "转牌" : board.length === 5 ? "河牌" : "复盘"}
          {snapshot.path.length === 0 && " · 根节点"}
        </small>
      </header>
      {cards.length > 1 ? (
        <div className="rl-lesson-tabs" role="group" aria-label="选择证据图卡">
          {cards.map((c, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={index === i}
              onClick={() => setSelected(i)}
            >
              {cardLabels[c.kind]}
            </button>
          ))}
        </div>
      ) : (
        <strong>{cardLabels[card.kind]}</strong>
      )}
      {plotted && <EquityPoints key={index} rows={card.rows} />}
      {other.length > 0 && <ReadingBars rows={other} />}
      <footer>
        <span role="status" data-status={state}>
          {openingLabels[state]}
        </span>
        {card.canOpen && onOpen && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onOpen(index)}
          >
            在工作台查看来源
          </button>
        )}
      </footer>
      <details>
        <summary>核对原始读数与来源（{references.length}）</summary>
        {snapshot.path.length > 0 && <p>节点路径 {snapshot.path.join(" → ")}</p>}
        <ol className="rl-lesson-refs">
          {references.map((r) => (
            <li key={r.reference}>
              <span>
                [{r.reference}] {r.label}
              </span>
              <code>
                {r.raw} {r.unit}
              </code>
              <small>{r.operation}</small>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
