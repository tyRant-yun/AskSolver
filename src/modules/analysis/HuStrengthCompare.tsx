import { useMemo } from "react";
import { classifyCombo, madeLabels } from "./hand-classification";
import { rangeResultRows } from "./workbench-data";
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
    () =>
      series.map((side) => {
        const rows = rangeResultRows(side.rows);
        const values = new Map<string, typeof rows>();
        let total = 0,
          known = true;
        for (const row of rows) {
          const weight = row.conditionalProbability;
          if (weight === null || !Number.isFinite(weight) || weight < 0) {
            known = false;
            continue;
          }
          if (weight <= 0) continue;
          total += weight;
          const label = classifyCombo(row.combo, board)?.made;
          if (!label) {
            known = false;
            continue;
          }
          const entries = values.get(label) ?? [];
          entries.push(row);
          values.set(label, entries);
        }
        return { values, total: known ? total : null };
      }),
    [series, board],
  );
  const labels = [...madeLabels]
    .reverse()
    .filter((name) => groups.some((side) => side.values.has(name)));
  return (
    <section className="hu-strength-compare" aria-label="双方成牌对照">
      <p>占比按各自当前范围的条件权重计算。点击一侧的占比可查看具体手牌。</p>
      <table aria-label="双方成牌占比">
        <thead>
          <tr>
            <th scope="col">{series[0].label}</th>
            <th scope="col">成牌</th>
            <th scope="col">{series[1].label}</th>
          </tr>
        </thead>
        <tbody>
          {labels.map((name, index) => {
            const sideCell = (player: 0 | 1) => {
              const side = groups[player],
                rows = side.values.get(name) ?? [];
              const mass = rows.reduce(
                (n, row) => n + row.conditionalProbability!,
                0,
              );
              const percent =
                side.total && side.total > 0 ? (100 * mass) / side.total : null;
              const active =
                selection?.index === index && selection.player === player;
              return (
                <td>
                  <button
                    type="button"
                    aria-label={`查看 ${series[player].label} 的${name}`}
                    aria-pressed={active}
                    disabled={!rows.length}
                    onClick={() =>
                      onSelection(
                        active
                          ? undefined
                          : {
                              player,
                              index,
                              rows,
                              label: series[player].label + " · " + name,
                            },
                      )
                    }
                  >
                    {percent === null ? "—" : percent.toFixed(1) + "%"}
                    <span
                      aria-hidden="true"
                      style={{ width: (percent ?? 0) + "%" }}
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
    </section>
  );
}
