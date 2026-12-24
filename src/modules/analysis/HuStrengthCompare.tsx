import { studyTerm, studyText } from "../../i18n/study-copy";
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
    <table aria-label={studyText("bothPlayers0Share", title)}>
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
                  aria-label={studyText("view0For1", series[player].label, studyTerm(name))}
                  aria-pressed={active}
                  title={
                    share === null
                      ? studyText("incompleteWeightsOrZeroReach")
                      : probabilityLabel(share) + " · " + rows.length + studyText("hands")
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
              <th scope="row">{studyTerm(name)}</th>
              {sideCell(1)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <section className="hu-strength-compare" aria-label={studyText("compareHandStrength")}>
      <div className="hu-strength-tools">
        <StudyHelp label={studyText("handStrengthDistribution")}>
          <p>{studyText("weightedByConditionalProbabilityInEachSeatS")}</p>
          {board.length < 5 && (
            <p>{studyText("aComboCanHaveSeveralDrawsAnyDirect")}</p>
          )}
        </StudyHelp>
        {selection && (
          <button type="button" onClick={() => onSelection()}>{studyText("clearHandStrengthSelection")}</button>
        )}
      </div>
      {groups.some((side) => !side.total) && (
        <p role="note">{studyText("aDashIndicatesIncompleteWeightsOrZeroReach")}</p>
      )}
      {table("made", studyText("madeHands"), made)}
      {board.length === 3 || board.length === 4 ? (
        <>{table("draws", studyText("draws"), comparisonDrawLabels)}</>
      ) : null}
    </section>
  );
}
