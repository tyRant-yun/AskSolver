import {strategyShareEmphasis,strategyReachPaint,type ReachPresentation} from "./effective-reach";
import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies} from "./conditional-frequency-display";
import { formatProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { StudyHelp } from "./StudyHelp";
import { useMemo, useState, type CSSProperties } from "react";
import { ResultMatrix, type ResultRow } from "./ResultViews";
import { rangeClasses } from "./workbench-data";
import {
  actionPaint as actionColor,
  actionDisplayOrder,
} from "./action-colors";
import { actionLabel, type ActionSizeContext } from "./action-label";
import {
  buildGroupStudy,
  groupActionShare,
  massOf,
  type GroupDimension,
} from "./strategy-group-data";
import {
  strategyHeightForSubset,
  type StrategyHeightView,
} from "./strategy-range-height";
import "./HuStrategyGroups.css";

const symbols: Record<string, string> = { c: "♣", d: "♦", h: "♥", s: "♠" };
const display = (combo: string) => combo.replace(/[cdhs]/g, (c) => symbols[c]);
const dimensions: [GroupDimension, string][] = [
  ["made", "成牌"],
  ["draw", "听牌"],
  ["equity", "EQ 粗分"],
  ["fine", "EQ 细分"],
  ["combos", "具体组合"],
];
type Selection = { group: number; column?: string };

export function HuStrategyGroups({
  rows,
  strategyHeight,reachPresentation,
  board,
  actions,
  sizeContext,
  hand,
  onHand,
  onCombo,
  available,
  onFilter,
  filterCount,
}: {
  rows: ResultRow[];
  strategyHeight?: StrategyHeightView;
  reachPresentation?:ReachPresentation;
  board: string[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  hand: string;
  onHand: (hand: string) => void;
  onCombo: (row: ResultRow) => void;
  available: boolean;
  onFilter: () => void;
  filterCount: number;
}) {
  const [dimension, setDimension] = useState<GroupDimension>(
    board.length >= 3 ? "made" : "combos",
  );
  const [selection, setSelection] = useState<Selection | null>(null);
  const [scaled, setScaled] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const data = useMemo(
    () => buildGroupStudy(rows, actions.length, board, dimension),
    [rows, actions.length, board, dimension],
  );
  const { groups } = data;
  const group = groups.find((g) => g.id === selection?.group);
  const columnRows = selection?.column
    ? data.byType.get(selection.column)
    : undefined;
  const columnSet = useMemo(
    () => new Set(columnRows?.map((row) => row.combo)),
    [columnRows],
  );
  const visible = useMemo(
    () =>
      columnRows
        ? (group?.rows ?? data.rows).filter((row) => columnSet.has(row.combo))
        : (group?.rows ?? data.rows),
    [columnRows, columnSet, group, data.rows],
  );
  const subsetHeight = useMemo(
    () => strategyHeightForSubset(strategyHeight, visible, board),
    [strategyHeight, visible, board],
  );
  const raw=useRawConditionalFrequencies();
  const shares = groupActionShare(visible, actions.length);
  const displayedShares=projectConditionalFrequency(shares,actions.length,raw);
  const order = actionDisplayOrder(actions);
  const allMass = data.coveredMass;
  const maxMass = Math.max(...groups.map((g) => g.mass), Number.EPSILON);
  const bars = (frequencies: (number | null)[],mass:number) => {
    const display=projectConditionalFrequency(frequencies,actions.length,raw);
    return order.map(({action,index})=><i key={index} style={{
      width:(display.values[index]??0)*100+"%",background:strategyReachPaint(actionColor(action,actions),strategyShareEmphasis(mass,reachPresentation?.verified===true,raw))
    }}/>);
  };
  if (!available || !data.rows.length)
    return (
      <div className="hu-empty">
        <strong>
          {available
            ? studyText("noMixedStrategiesToGroup")
            : studyText("selectADecisionNodeForTheActingSeat")}
        </strong>
      </div>
    );
  const selectedLabel = group
    ? studyText("pattern01", groups.indexOf(group) + 1, selection?.column ? " · " + (dimension === "combos" ? display(selection.column) : studyTerm(selection.column)) : "")
    : studyText("allGroups");
  return (
    <section className="hu-group-study" aria-label={studyText("strategyGrouping")}>
      <div className="hu-group-tools">
        <label>{studyText("groupBy")}{" "}
          <select
            value={dimension}
            onChange={(e) => {
              setDimension(e.target.value as GroupDimension);
              setSelection(null);
            }}
          >
            {dimensions.map(([key, title]) => (
              <option
                key={key}
                value={key}
                disabled={
                  (board.length < 3 && (key === "made" || key === "draw")) ||
                  (!data.equityComplete && (key === "equity" || key === "fine"))
                }
              >
                {studyTerm(title)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-pressed={scaled}
          onClick={() => setScaled(!scaled)}
        >{studyText("scaleByShare")}</button>
        <button type="button" onClick={onFilter}>{studyText("handFilter")}{filterCount ? ` (${filterCount})` : ""}
        </button>
        {selection && (
          <button type="button" onClick={() => setSelection(null)}>{studyText("clearSelection")}</button>
        )}
        <span className="group-measure">
          {dimension === "combos" ? studyText("exactCombo") : studyText("cellShareByColumn")}
        </span>
        <StudyHelp label={studyText("strategyPatternsAndShares")}>
          <p>{studyText("eachRowGroupsCombosWithSimilarActionFrequencies")}</p>
          <p>{studyText("eachCellGivesTheShareOfAHand")}</p>
          <p>{studyText("theRightPanelHasIndependentFiltersForThis")}</p>
        </StudyHelp>
      </div>
      <div className="hu-group-grid">
        <table aria-label={studyText("strategyPatternsByHandClass")}>
          <thead>
            <tr>
              <th scope="col">{studyText("strategyPattern")}</th>
              {dimension === "combos" ? (
                <th scope="col">{studyText("suitedCombinations")}</th>
              ) : (
                data.columns.map((c) => (
                  <th key={c} scope="col">
                    {studyTerm(c)}
                  </th>
                ))
              )}
            </tr>
          </thead>
          <tbody>
            {groups.map((g, n) => {
              const members = new Set(g.combos);
              return (
                <tr key={g.id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="hu-group-mode"
                      aria-pressed={
                        selection?.group === g.id && !selection.column
                      }
                      aria-label={studyText("pattern01OfGroupedRange", n + 1, formatProbability(g.mass / allMass))}
                      onClick={() => setSelection({ group: g.id })}
                    >
                      <span>{studyText("pattern")}{n + 1} <b>{formatProbability(g.mass / allMass)}</b>
                      </span>
                      <span className="hu-group-track">
                        <span
                          style={{
                            width: scaled ? 100*g.mass/maxMass+"%" : "100%",
                          }}
                        >
                          {bars(g.frequencies,g.mass)}
                        </span>
                      </span>
                    </button>
                  </th>
                  {dimension === "combos" ? (
                    <td>
                      <div className="hu-group-combos">
                        {g.rows.map((row) => (
                          <button
                            key={row.combo}
                            type="button"
                            aria-pressed={
                              selection?.group === g.id &&
                              selection.column === row.combo
                            }
                            onClick={() => {
                              setSelection({ group: g.id, column: row.combo });
                              onCombo(row);
                            }}
                          >
                            {(row.combo.match(/.{2}/g) ?? []).map((card) => (
                              <span key={card} data-hu-suit-text={card[1]}>
                                {display(card)}
                              </span>
                            ))}
                          </button>
                        ))}
                      </div>
                    </td>
                  ) : (
                    data.columns.map((c) => {
                      const category = data.byType.get(c)!;
                      const intersection = massOf(
                        category.filter((row) => members.has(row.combo)),
                      );
                      const ofCategory = formatProbability(intersection / massOf(category));
                      const ofGroup = formatProbability(intersection / g.mass);
                      const label = studyText("pattern012OfClass3Of", n + 1, studyTerm(c), ofCategory, ofGroup);
                      return (
                        <td key={c}>
                          <button
                            type="button"
                            className="hu-group-cell"
                            title={label}
                            aria-label={label}
                            disabled={intersection === 0}
                            aria-pressed={
                              selection?.group === g.id &&
                              selection.column === c
                            }
                            onClick={() =>
                              setSelection({ group: g.id, column: c })
                            }
                          >
                            <span style={{ width: ofCategory }} />
                            <b>{ofCategory}</b>
                          </button>
                        </td>
                      );
                    })
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="hu-group-status" role="status">
        <b>{selectedLabel}</b>
        <span>
          {visible.length}{studyText("combosShareOfGroupedRange")}{" "}
          {formatProbability(massOf(visible) / allMass)}
        </span>
        {!data.equityComplete && (
          <span title={studyText("completeEquityIsNotAvailable")}>{studyText("equityBucketsUnavailable")}</span>
        )}
        {data.knownTotal > allMass + 1e-8 && (
          <span>{studyText("coverageOfKnownRange")}{formatProbability(allMass / data.knownTotal)}</span>
        )}
      </div>
      <div className="hu-group-detail">
        <div className="hu-main-matrix">
          <ResultMatrix
            rows={visible}
            classes={rangeClasses(visible)}
            actions={actions}
            metric="strategy"
            strategyHeight={subsetHeight}
            reachPresentation={reachPresentation} showRawReach={raw}
            showNumbers={false}
            selected={hand}
            onSelect={onHand}
            disableEmpty
            highlightAction={highlight}
          />
        </div>
        <aside className="hu-group-rollup" aria-label={studyText("actionFrequenciesInSelectedSubset")}>
          <span>{studyText("actionsInSelectedRange")}</span>
          {order.map(({ action, index }) => (
            <button
              type="button"
              key={index}
              aria-pressed={highlight === action}
              data-accent
              style={
                {
                  "--hu-action-color": actionColor(action, actions),
                } as CSSProperties
              }
              onClick={() =>
                setHighlight(highlight === action ? undefined : action)
              }
            >
              <span>{actionLabel(action, sizeContext, getProductLocale())}</span>
              <b>{conditionalFrequencyLabel(displayedShares,index)}</b>
            </button>
          ))}
        </aside>
      </div>
    </section>
  );
}
