import { useMemo, useState, type KeyboardEvent } from "react";
import { probabilityLabel } from "../play/probability-label";
import "./study-comparison.css";
import type { RangeDistributionSeries } from "./range-distribution";
import { equityStrategyBuckets } from "./equity-strategy-buckets";
import { actionLabel, type ActionSizeContext } from "./action-label";
import { actionDisplayOrder } from "./action-colors";
import { actionColor, type ResultRow } from "./ResultViews";
import { actionComposition, rangeResultRows } from "./workbench-data";

export type HuEquitySelection = {
  player: 0 | 1;
  label: string;
  rows: ResultRow[];
  index: number;
};
const pct = probabilityLabel;
export function HuEquityBuckets({
  series,
  actor,
  actions,
  sizeContext,
  selection,
  onSelection,
}: {
  series: [RangeDistributionSeries, RangeDistributionSeries];
  actor: 0 | 1 | null;
  actions: string[];
  sizeContext?: ActionSizeContext;
  selection?: HuEquitySelection;
  onSelection: (selection?: HuEquitySelection) => void;
}) {
  const [player, setPlayer] = useState<0 | 1>(actor ?? 0);
  const [count, setCount] = useState(30);
  const [preview, setPreview] = useState<number>();
  const { groups, total, known } = useMemo(
    () => equityStrategyBuckets(series[player].rows, count),
    [series, player, count],
  );
  const weighted = useMemo(
    () =>
      groups.map((rows) => {
        const result = rangeResultRows(rows);
        const mass = rows.reduce(
          (sum, row) => sum + row.conditionalProbability!,
          0,
        );
        return {
          result,
          mass,
          mix:
            actor === player && actions.length && mass > 0
              ? actionDisplayOrder(actions).map(({ index }) => ({
                  action: actions[index],
                  mass: actionComposition(result, [index]).selectedMass,
                }))
              : [],
        };
      }),
    [groups, player, actor, actions],
  );
  const top = Math.max(0, ...weighted.map((item) => item.mass));
  const label = (index: number) =>
    `${pct(index / count)}–${pct((index + 1) / count)}`;
  const highlighted =
    preview ??
    selection?.index ??
    weighted.findIndex((bucket) => bucket.mass === top);
  const active = weighted[highlighted];
  function move(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const plot = event.currentTarget.parentElement;
    const choices = Array.from(
      plot?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? [],
    );
    const cursor = choices.indexOf(event.currentTarget);
    if (cursor < 0) return;
    event.preventDefault();
    const direction = event.key === "ArrowLeft" ? -1 : 1;
    const target =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? choices.length - 1
          : cursor + direction;
    choices[target]?.focus();
  }
  return (
    <section
      className="hu-equity-buckets"
      aria-label="权益桶策略"
      data-side={player}
    >
      <div className="hu-equity-buckets-tools">
        <label>
          范围{" "}
          <select
            aria-label="权益桶范围"
            value={player}
            onChange={(e) => {
              setPlayer(e.target.value === "1" ? 1 : 0);
              setPreview(undefined);
              onSelection();
            }}
          >
            {series.map((side, index) => (
              <option key={index} value={index}>
                {side.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          分桶{" "}
          <select
            aria-label="权益桶数量"
            value={count}
            onChange={(e) => {
              setCount(Number(e.target.value));
              setPreview(undefined);
              onSelection();
            }}
          >
            {[15, 30, 50].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {selection && (
          <button type="button" onClick={() => onSelection()}>
            清除权益桶
          </button>
        )}
      </div>
      {total === null || total <= 0 || top <= 0 ? (
        <p>
          {total === null
            ? "当前范围的条件权重不完整，无法计算权益桶占比。"
            : total <= 0
              ? "当前范围零到达，无法绘制权益桶。"
              : "已有范围权重，缺少可用于分桶的逐手权益。"}
        </p>
      ) : (
        <>
          <div className="hu-bucket-readout" aria-label="当前权益桶读数">
            <strong>
              {preview !== undefined ? "探查" : selection ? "已选" : "峰值"} ·
              EQ {label(highlighted)}
            </strong>
            <span>{active.result.length} 手</span>
            <span>
              范围占比 <b>{pct(active.mass / total)}</b>
            </span>
          </div>
          <div className="hu-bucket-frame">
            <div className="hu-bucket-scale" aria-hidden="true">
              <span>{pct(top / total)}</span>
              <span>{pct(top / total / 2)}</span>
              <span>0%</span>
            </div>
            <div
              className="hu-equity-buckets-plot"
              role="group"
              aria-label="按当前范围加权的权益桶"
              onMouseLeave={() => setPreview(undefined)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget))
                  setPreview(undefined);
              }}
            >
              {weighted.map(({ result, mass, mix }, index) => {
                const usable =
                  mix.length > 0 && mix.every((item) => item.mass !== null);
                const title = `${label(index)} · ${pct(mass / total)} 范围 · ${result.length} 手`;
                return (
                  <button
                    type="button"
                    key={index}
                    data-preview={index === highlighted || undefined}
                    onMouseEnter={() => setPreview(index)}
                    onFocus={() => setPreview(index)}
                    onKeyDown={move}
                    title={
                      usable
                        ? title +
                          " · " +
                          mix
                            .map(
                              (item) =>
                                actionLabel(item.action, sizeContext) +
                                " " +
                                pct(item.mass! / mass),
                            )
                            .join(" / ")
                        : title
                    }
                    aria-label={title}
                    aria-pressed={selection?.index === index}
                    disabled={!result.length}
                    onClick={() =>
                      onSelection(
                        selection?.index === index
                          ? undefined
                          : {
                              player,
                              index,
                              rows: result,
                              label: `${series[player].label} · EQ ${label(index)}`,
                            },
                      )
                    }
                  >
                    <span
                      className="hu-equity-bucket-fill"
                      aria-hidden="true"
                      style={{ height: (100 * mass) / top + "%" }}
                    >
                      {usable &&
                        mix.map((item) => (
                          <i
                            key={item.action}
                            style={{
                              background: actionColor(item.action, actions),
                              flexGrow: item.mass! / mass,
                            }}
                          />
                        ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="hu-equity-buckets-axis">
            <span>0% EQ</span>
            <span>25%</span>
            <span>50%</span>
            <span>75%</span>
            <span>100%</span>
          </div>
          {actor === player && active.mass > 0 && (
            <div className="hu-bucket-mix" aria-label="桶内行动频率">
              {active.mix.length &&
              active.mix.every((item) => item.mass !== null) ? (
                active.mix.map((item) => (
                  <span key={item.action}>
                    <i
                      style={{ background: actionColor(item.action, actions) }}
                    />
                    {actionLabel(item.action)}{" "}
                    <b>{pct(item.mass! / active.mass)}</b>
                  </span>
                ))
              ) : (
                <span>此桶的逐手行动频率不完整。</span>
              )}
            </div>
          )}
          <small>
            柱高为此席范围占比。
            {actor !== player
              ? "非行动方仅显示权益分布。"
              : "颜色表示桶内行动频率。"}
            {known < total - 1e-9
              ? ` 未知权益权重 ${pct((total - known) / total)} 未入桶。`
              : ""}
          </small>
        </>
      )}
    </section>
  );
}
