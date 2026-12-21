import { StudyHelp } from "./StudyHelp";
import { useMemo } from "react";
import { probabilityLabel } from "../play/probability-label";
import "./study-comparison.css";
import { madeLabels } from "./hand-classification";
import {
  comparisonDrawLabels,
  strengthComparisonGroups,
} from "./strength-comparison";
import type { RangeDistributionSeries } from "./range-distribution";
import type { HuEquitySelection } from "./HuEquityBuckets";

export function HuStrengthCompare({
  series,
  board,
  selection,
  onSelection,
}: {
  series: [RangeDistributionSeries, RangeDistributionSeries];
  board: string[];
  selection?: HuEquitySelection;
  onSelection: (selection?: HuEquitySelection) => void;
}) {
  const groups = useMemo(
    () => series.map((side) => strengthComparisonGroups(side.rows, board)),
    [series, board],
  );
  const made = [...madeLabels]
    .reverse()
    .filter((name) => groups.some((side) => side.made.has(name)));
  const table = (
    kind: "made" | "draws",
    title: string,
    labels: readonly string[],
  ) => (
    <table aria-label={`双方${title}占比`}>
      <thead>
        <tr>
          <th scope="col">{series[0].label}</th>
          <th scope="col">{title}</th>
          <th scope="col">{series[1].label}</th>
        </tr>
      </thead>
      <tbody>
        {labels.map((name, index) => {
          const key = kind === "made" ? index : madeLabels.length + index;
          const sideCell = (player: 0 | 1) => {
            const side = groups[player],
              rows = side[kind].get(name) ?? [];
            const mass = rows.reduce(
              (n, row) => n + row.conditionalProbability!,
              0,
            );
            const share =
              side.total && side.total > 0 ? mass / side.total : null;
            const active =
              selection?.index === key && selection.player === player;
            return (
              <td>
                <button
                  type="button"
                  aria-label={`查看 ${series[player].label} 的${name}`}
                  aria-pressed={active}
                  title={
                    share === null
                      ? "条件权重不完整或零到达"
                      : probabilityLabel(share) + " · " + rows.length + " 手"
                  }
                  disabled={!rows.length}
                  onClick={() =>
                    onSelection(
                      active
                        ? undefined
                        : {
                            player,
                            index: key,
                            rows,
                            label: series[player].label + " · " + name,
                          },
                    )
                  }
                >
                  <strong className="hu-strength-percent">
                    {share === null ? "—" : probabilityLabel(share)}
                  </strong>
                  <span
                    className="hu-strength-fill"
                    aria-hidden="true"
                    style={{ width: (share ?? 0) * 100 + "%" }}
                  />
                </button>
              </td>
            );
          };
          return (
            <tr key={name}>
              {sideCell(0)}
              <th scope="row">{name}</th>
              {sideCell(1)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <section className="hu-strength-compare" aria-label="双方牌力对照">
      <div className="hu-strength-tools">
        <StudyHelp label="牌力占比">
          <p>按各席当前范围的条件概率加权。点击占比查看组合。</p>
          {board.length < 5 && (
            <p>同一组合可有多种听牌，任意直接听牌只计一次。</p>
          )}
        </StudyHelp>
        {selection && (
          <button type="button" onClick={() => onSelection()}>
            清除牌力选择
          </button>
        )}
      </div>
      {groups.some((side) => !side.total) && (
        <p role="note">横线表示权重不完整或本席零到达。</p>
      )}
      {table("made", "成牌", made)}
      {board.length === 3 || board.length === 4 ? (
        <>{table("draws", "听牌", comparisonDrawLabels)}</>
      ) : null}
    </section>
  );
}
