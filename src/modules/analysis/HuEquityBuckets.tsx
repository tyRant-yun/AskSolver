import { useMemo, useState } from "react";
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
const pct = (value: number) => (100 * value).toFixed(1) + "%";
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
  return (
    <section className="hu-equity-buckets" aria-label="权益桶策略">
      <div className="hu-equity-buckets-tools">
        <label>
          范围{" "}
          <select
            aria-label="权益桶范围"
            value={player}
            onChange={(e) => {
              setPlayer(e.target.value === "1" ? 1 : 0);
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
        <p>当前范围缺少有效的权重或权益，不能绘制权益桶。</p>
      ) : (
        <>
          <div
            className="hu-equity-buckets-plot"
            role="group"
            aria-label="按当前范围加权的权益桶"
          >
            {weighted.map(({ result, mass, mix }, index) => {
              const usable =
                mix.length > 0 && mix.every((item) => item.mass !== null);
              const title = `${label(index)} · ${pct(mass / total)} 范围 · ${result.length} 手`;
              return (
                <button
                  type="button"
                  key={index}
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
                    style={{ height: pct(mass / top) }}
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
          <div className="hu-equity-buckets-axis">
            <span>0% EQ</span>
            <span>50%</span>
            <span>100%</span>
          </div>
          <small>
            柱高为当前一方的加权范围占比，峰值 {pct(top / total)}。
            {actor !== player
              ? "非行动方仅显示权益分布。"
              : "有逐手策略时按行动分色。"}
            {known < total - 1e-9
              ? ` 未知权益权重 ${pct((total - known) / total)} 未入桶。`
              : ""}
          </small>
        </>
      )}
    </section>
  );
}
