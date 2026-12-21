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

const pct = (f: number | null) =>
  f == null ? "—" : `${(f * 100).toFixed(1)}%`;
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
  strategyHeight,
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
  const shares = groupActionShare(visible, actions.length);
  const order = actionDisplayOrder(actions);
  const allMass = data.coveredMass;
  const maxMass = Math.max(...groups.map((g) => g.mass), Number.EPSILON);
  const bars = (frequencies: (number | null)[]) =>
    order.map(({ action, index }) => (
      <i
        key={index}
        style={{
          width: pct(frequencies[index]),
          background: actionColor(action, actions),
        }}
      />
    ));
  if (!available || !data.rows.length)
    return (
      <div className="hu-empty">
        <strong>
          {available
            ? "没有可分组的有效混频数据"
            : "请选择当前行动方的决策节点"}
        </strong>
      </div>
    );
  const selectedLabel = group
    ? `模式 ${groups.indexOf(group) + 1}${selection?.column ? " · " + (dimension === "combos" ? display(selection.column) : selection.column) : ""}`
    : "全部分组";
  return (
    <section className="hu-group-study" aria-label="策略分组工作区">
      <div className="hu-group-tools">
        <label>
          分组维度{" "}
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
                {title}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-pressed={scaled}
          onClick={() => setScaled(!scaled)}
        >
          按占比缩放
        </button>
        <button type="button" onClick={onFilter}>
          手牌筛选{filterCount ? ` (${filterCount})` : ""}
        </button>
        {selection && (
          <button type="button" onClick={() => setSelection(null)}>
            清除选择
          </button>
        )}
        <span className="group-measure">
          {dimension === "combos" ? "具体组合" : "格内占比 · 按列"}
        </span>
        <StudyHelp label="策略模式与占比">
          <p>
            每一行把行动频率相近的组合归为一个模式。左侧色条表示该模式的行动构成。
          </p>
          <p>
            格内百分比表示该类手牌中属于这一模式的比例。悬停查看两种占比，选择格子查看交集。
          </p>
          <p>右栏使用当前节点和自己的筛选条件。</p>
        </StudyHelp>
      </div>
      <div className="hu-group-grid">
        <table aria-label="策略模式与手牌分类">
          <thead>
            <tr>
              <th scope="col">策略模式</th>
              {dimension === "combos" ? (
                <th scope="col">具体花色组合</th>
              ) : (
                data.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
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
                      aria-label={`模式 ${n + 1}，占可分组范围 ${pct(g.mass / allMass)}`}
                      onClick={() => setSelection({ group: g.id })}
                    >
                      <span>
                        模式 {n + 1} <b>{pct(g.mass / allMass)}</b>
                      </span>
                      <span className="hu-group-track">
                        <span
                          style={{
                            width: scaled ? pct(g.mass / maxMass) : "100%",
                          }}
                        >
                          {bars(g.frequencies)}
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
                      const ofCategory = pct(intersection / massOf(category));
                      const ofGroup = pct(intersection / g.mass);
                      const label = `模式 ${n + 1} · ${c}：占该类 ${ofCategory}，占该模式 ${ofGroup}`;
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
          {visible.length} 个组合 · 占可分组范围{" "}
          {pct(massOf(visible) / allMass)}
        </span>
        {!data.equityComplete && (
          <span title="当前数据不提供完整权益">EQ 分桶不可用</span>
        )}
        {data.knownTotal > allMass + 1e-8 && (
          <span>已覆盖已知范围 {pct(allMass / data.knownTotal)}</span>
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
            showNumbers={false}
            selected={hand}
            onSelect={onHand}
            disableEmpty
            highlightAction={highlight}
          />
        </div>
        <aside className="hu-group-rollup" aria-label="当前子集行动频率">
          <span>所选范围行动</span>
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
              <span>{actionLabel(action, sizeContext)}</span>
              <b>{pct(shares[index])}</b>
            </button>
          ))}
        </aside>
      </div>
    </section>
  );
}
