import { useMemo, useState } from "react";
import { ComboCards } from "../../shared/ui";
import { actionLabel, type ActionSizeContext } from "./action-label";
import { actionDisplayOrder } from "./action-colors";
import { actionColor, type ResultRow } from "./ResultViews";

type SortKey = "combo" | "conditionalProbability" | "evBb" | "equity";
const columns = [
  ["combo", "手牌"],
  ["conditionalProbability", "范围"],
  ["evBb", "EV (bb)"],
  ["equity", "EQ"],
] as const;
const number = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const pct = (value: number | null) =>
  number(value) === null
    ? "—"
    : value! > 0 && value! < 0.001
      ? "<0.1%"
      : `${(100 * value!).toFixed(1)}%`;

export function HuInspectorMix({
  row,
  actions,
  sizeContext,
}: {
  row: ResultRow;
  actions: string[];
  sizeContext?: ActionSizeContext;
}) {
  if (!row.allocation || !actions.length) return null;
  const entries = actionDisplayOrder(actions).flatMap(({ index }) => {
    const value = number(row.allocation?.[index]);
    if (value === null || value <= 0) return [];
    const action = actions[index];
    return [
      {
        value,
        name: actionLabel(action, sizeContext).split(" · ")[0],
        label: `${actionLabel(action, sizeContext)} ${pct(value)}`,
        color: actionColor(action, actions),
      },
    ];
  });
  if (!entries.length) return null;
  const text = entries.map(({ label }) => label).join(" / ");
  return (
    <>
      <div className="study-mix-labels" aria-hidden="true">
        {entries.map(({ name, color, label, value }) => (
          <div key={label}>
            <i style={{ background: color }} />
            <span className="mix-action" title={label}>{name}</span>
            <span className="mix-brief" title={label}>{name.replace(/\s*bb$/i,"").replace("至 "," ")}</span>
            <b>{pct(value)}</b>
          </div>
        ))}
      </div>
      <div
        className="hu-inspector-mix"
        role="img"
        aria-label={text}
        title={text}
      >
        {entries.map(({ label, color, value }) => (
          <span
            key={label}
            aria-hidden="true"
            style={{ background: color, flexGrow: value }}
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
  onInspect,
}: {
  rows: ResultRow[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  preflop: boolean;
  onInspect: (combo: string) => void;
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
        {label}
        {sort.key === key && (
          <span aria-hidden="true">{sort.ascending ? " ↑" : " ↓"}</span>
        )}
      </button>
    </th>
  );
  if (!sorted.length)
    return <p className="hu-preflop-note">当前范围内没有可见的具体手牌。</p>;
  return (
    <table aria-label="逐手汇总" className="hu-combo-summary">
      <thead>
        <tr>
          {heading(columns[0])}
          {!!actions.length && <th scope="col">策略</th>}
          {heading(columns[1])}
          {!preflop && columns.slice(2).map(heading)}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => (
          <tr key={row.combo}>
            <td>
              <button
                type="button"
                aria-label={`查看 ${row.combo}`}
                onClick={() => onInspect(row.combo)}
              >
                <ComboCards combo={row.combo} />
              </button>
            </td>
            {!!actions.length && (
              <td>
                <HuInspectorMix
                  row={row}
                  actions={actions}
                  sizeContext={sizeContext}
                />
              </td>
            )}
            <td
              title={
                row.conditionalProbability == null
                  ? undefined
                  : (row.conditionalProbability * 100).toFixed(4) + "%"
              }
            >
              {pct(row.conditionalProbability)}
            </td>
            {!preflop && <td>{number(row.evBb)?.toFixed(2) ?? "—"}</td>}
            {!preflop && <td>{pct(row.equity)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
