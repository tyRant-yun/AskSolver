import { formatProbability, formatStrategyProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { comboKey } from "./workbench-data";
import { rawJointShare,strategyReachEmphasis,strategyReachPaint,type ReachEmphasis, type ReachPresentation } from "./effective-reach";
import { resultEv } from "./result-display";
import { useMemo, useState } from "react";
import { ComboCards } from "../../shared/ui";
import type { ActionSizeContext } from "./action-label";
import type { ResultRow } from "./ResultViews";
import {
  comboStrategyEntries,
} from "./combo-strategy";

type SortKey = "combo" | "conditionalProbability" | "evBb" | "equity";
const columns = [
  ["combo", "手牌"],
  ["conditionalProbability", "范围"],
  ["evBb", "EV (bb)"],
  ["equity", "EQ"],
] as const;
const number = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
function HuInspectorMix({
  row,
  actions,
  sizeContext,raw,emphasis="normal",
}: {
  raw?:boolean;emphasis?:ReachEmphasis;
  row: ResultRow;
  actions: string[];
  sizeContext?: ActionSizeContext;
}) {
  const entries = comboStrategyEntries(row, actions, sizeContext, getProductLocale(),raw??false);
  if (!entries.length) return null;
  const text = entries
    .map(({ label, displayLabel }) => `${label} ${displayLabel}`)
    .join(" / ");
  return (
    <>
      <div className="study-mix-labels" aria-hidden="true">
        {entries.map(({ action, name, color, label, displayLabel, raiseSize }) => (
          <div key={action}>
            <i style={{ background: strategyReachPaint(color,emphasis) }} />
            <span className="mix-action" title={label}>
              {name}
              {raiseSize && <small> {raiseSize}</small>}
            </span>
            <span className="mix-brief" title={label}>
              {name.replace(/\s*bb$/i, "").replace(studyText("to"), " ")}
              {raiseSize && <small> {raiseSize}</small>}
            </span>
            <b>{displayLabel}</b>
          </div>
        ))}
      </div>
      <div
        className="hu-inspector-mix"
        role="img"
        aria-label={text}
        title={text}
      >
        {entries.map(({ action, color, frequency }) => (
          <span
            key={action}
            aria-hidden="true"
            style={{ background: strategyReachPaint(color,emphasis), flexGrow: frequency }}
          />
        ))}
      </div>
    </>
  );
}

export function HuComboSummary({
  rows,
  actions,
  sizeContext,
  preflop,
  onInspect, reachPresentation, showRawReach,
}: {
  rows: ResultRow[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  preflop: boolean;
  onInspect: (combo: string) => void;
  reachPresentation?: ReachPresentation; showRawReach?: boolean;
}) {
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({
    key: "conditionalProbability",
    ascending: false,
  });
  const sorted = useMemo(
    () =>
      rows
        .filter((row) => (number(row.conditionalProbability) ?? 0) > 0)
        .sort((a, b) => {
          if (sort.key === "combo") {
            return a.combo.localeCompare(b.combo) * (sort.ascending ? 1 : -1);
          }
          const left = number(a[sort.key]);
          const right = number(b[sort.key]);
          if (left === null)
            return right === null ? a.combo.localeCompare(b.combo) : 1;
          if (right === null) return -1;
          return (
            (left - right) * (sort.ascending ? 1 : -1) ||
            a.combo.localeCompare(b.combo)
          );
        }),
    [rows, sort],
  );
  const heading = ([key, label]: (typeof columns)[number]) => (
    <th
      key={key}
      scope="col"
      aria-sort={
        sort.key === key
          ? sort.ascending
            ? "ascending"
            : "descending"
          : "none"
      }
    >
      <button
        type="button"
        onClick={() =>
          setSort({
            key,
            ascending: sort.key === key ? !sort.ascending : key === "combo",
          })
        }
      >
        {studyTerm(label)}
        {sort.key === key && (
          <span aria-hidden="true">{sort.ascending ? " ↑" : " ↓"}</span>
        )}
      </button>
    </th>
  );
  if (!sorted.length)
    return <p className="hu-preflop-note">{studyText("noVisibleCombosInThisRange")}</p>;
  return (
    <table aria-label={studyText("handSummary")} className="hu-combo-summary">
      <thead>
        <tr>
          {heading(columns[0])}
          {!!actions.length && <th scope="col">{studyText("strategy")}</th>}
          {heading(columns[1])}
          {!preflop && columns.slice(2).map(heading)}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => {
          const status=reachPresentation?.rows.get(comboKey(row.combo))?.status;
          const emphasis=strategyReachEmphasis(status,showRawReach);
          const muted=emphasis==="muted";
          return <tr key={row.combo} data-effective-reach={status} data-effective-muted={muted||undefined} data-reach-emphasis={emphasis}>
            <td>
              <button
                type="button"
                aria-label={studyText("view0", row.combo)}
                onClick={() => onInspect(row.combo)}
              >
                <ComboCards combo={row.combo} />
              </button>
            </td>
            {!!actions.length && (
              <td>
                {muted ? <span className="rl-reach-note">{studyText("effectiveZeroReach")}</span> : <HuInspectorMix
                  row={row}
                  actions={actions}
                  sizeContext={sizeContext} raw={showRawReach} emphasis={emphasis}
                />}
              </td>
            )}
            <td
              title={
                row.conditionalProbability == null
                  ? undefined
                  : rawJointShare(row.conditionalProbability)
              }
            >
              {formatProbability(row.conditionalProbability,{digits:1})}
            </td>
            {!preflop && <td>{muted ? "—" : resultEv(row.evBb, 2)}</td>}
            {!preflop && <td>{muted ? "—" : formatStrategyProbability(row.equity,{digits:2})}</td>}
          </tr>
        })}
      </tbody>
    </table>
  );
}
