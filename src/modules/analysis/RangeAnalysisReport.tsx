import { useState } from "react";
import { handByCombo } from "../study/domain";
import { tr } from "./studio-scene";
import type { AnalysisReport } from "./studio-analysis.worker";
import type { RangeSnapshot } from "./studio-snapshot";
import { describeStructure } from "./studio-preflop-analysis";
import type { BoardReport } from "./studio-equity";
import type { Side } from "./studio-pair";
import css from "./RangeAnalysis.module.css";

const seats = ["oop", "ip"] as const;
const names = [
  ["高牌", "High card"],
  ["一对", "Pair"],
  ["两对", "Two pair"],
  ["三条", "Trips"],
  ["顺子", "Straight"],
  ["同花", "Flush"],
  ["葫芦", "Full house"],
  ["四条", "Quads"],
  ["同花顺", "Straight flush"],
];
const category = (id: number) => tr(names[id][0], names[id][1]);
export function precision(x: number, places = 2) {
  if (x !== 0 && Math.abs(x) < 0.5 * 10 ** -places)
    return Number(x.toPrecision(2)).toString();
  return String(Number(x.toFixed(places)));
}
export const percentage = (p: number | null, places = 2) =>
  p === null ? "—" : precision(100 * p, places) + "%";
export const delta = (now: number, before: number) =>
  (now > before ? "+" : "") + precision((now - before) * 100, 2) + " pp";

export function Overview({
  report: r,
  previous,
  before,
  source,
}: {
  report: AnalysisReport;
  previous?: AnalysisReport;
  before: string;
  source: RangeSnapshot;
}) {
  const post = r.method === "enumerated-showdown" ? r : null;
  const board = post?.board ?? [];
  const structure = {
    oop: describeStructure(source.oop, board),
    ip: describeStructure(source.ip, board),
  };
  const groups = [
    ["pairs", tr("口袋对子", "Pairs")],
    ["suited", tr("同花", "Suited")],
    ["offsuit", tr("非同花", "Offsuit")],
    ["high", tr("双高张 T+", "Both T+")],
  ] as const;
  return (
    <>
      <div className={css.overview}>
        {seats.map((p) => (
          <div key={p} data-side={p}>
            <strong>
              {p.toUpperCase()} · {source.seats[p]}
            </strong>
            <span className={css.number} data-seat-eq={p}>
              {percentage(r[p].equity)}
            </span>
            {previous && (
              <span className={css.diff}>
                {delta(r[p].equity, previous[p].equity)}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className={css.split} aria-hidden>
        <i style={{ width: percentage(r.oop.equity, 5) }} />
      </div>
      <div className={css.note}>
        {previous && <span>{before}</span>}
        {r.method === "sampled-showdown" ? (
          <span>
            {tr(
              "翻前估算 · 49,152 次 · 标准误 ±",
              "Preflop estimate · 49,152 deals · SE ±",
            )}
            {precision(100 * r.standardError, 3)} pp
          </span>
        ) : (
          <span>
            {tr("摊牌穷举 · 每对相容私牌 ", "Showdown enumeration · ")}
            {r.runoutsPerPair}
            {tr(" 种后续牌", " runouts per compatible pair")}
          </span>
        )}
        <span>
          {tr("平分 ", "Ties ")}
          {percentage(r.oop.tie)}
        </span>
        <span>
          {tr("相容联合量 ", "Joint mass ")}
          {precision(r.jointMass)}
        </span>
      </div>
      <div className={css.headline}>
        <h3>{tr("范围结构", "Range structure")}</h3>
        <span
          title={tr(
            "公牌排除后，按实体组合逐个取两席权重的小值求和，除以大值之和。",
            "After board removal, sum of minimum weights divided by sum of maximum weights.",
          )}
        >
          {tr("加权重叠 ", "Overlap ")}
          {percentage(r.overlap)} · {precision(r.intersection)}{" "}
          {tr("组交集", "in common")}
        </span>
      </div>
      <table className={css.table}>
        <thead>
          <tr>
            <th>{tr("席位", "Seat")}</th>
            <th>{tr("原始", "Raw")}</th>
            <th>{tr("公牌后", "Live")}</th>
            {groups.map(([key, label]) => (
              <th key={key}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {seats.map((p) => (
            <tr key={p}>
              <th data-side={p}>{p.toUpperCase()}</th>
              <td>{precision(structure[p].raw)}</td>
              <td>{precision(structure[p].live)}</td>
              {groups.map(([key]) => (
                <td key={key} title={precision(structure[p][key], 5)}>
                  {percentage(structure[p][key] / structure[p].live, 1)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {tr(
          "原始与公牌后列为加权组合数。牌型占本席公牌后范围，双高张与前三类重叠。",
          "Raw and live are weighted counts. Shares use own live combos. Both T+ overlaps the other types.",
        )}
      </p>
      {post && (
        <>
          <div className={css.headline}>
            <h3>{tr("当前牌力", "Made hands")}</h3>
            <span>{tr("坚果占比", "Current nuts")}</span>
            {seats.map((p) => (
              <b data-side={p} key={p}>
                {p.toUpperCase()}{" "}
                <span data-seat-nuts={p}>{percentage(post[p].nuts)}</span>
                {previous?.method === "enumerated-showdown" && (
                  <small> {delta(post[p].nuts, previous[p].nuts)}</small>
                )}
              </b>
            ))}
          </div>
          <div className={css.chart}>
            {names.map((_, i) => (
              <div className={css.made} key={i}>
                <span>{category(i)}</span>
                {seats.map((p) => (
                  <div
                    key={p}
                    data-side={p}
                    title={
                      p.toUpperCase() +
                      " " +
                      category(i) +
                      " " +
                      percentage(post[p].made[i], 4)
                    }
                  >
                    <span>
                      <i style={{ width: percentage(post[p].made[i], 5) }} />
                    </span>
                    <b>{percentage(post[p].made[i], 1)}</b>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p>
            {tr(
              "按相容联合量加权。坚果为当前公牌下所有合法两张私牌能组成的最高牌力，含公共牌成牌。摊牌权益不含下注、弃牌或抽水。",
              "Weighted by compatible pairs. Nuts are the strongest possible holding on this board, including board-only hands. Showdown equity ignores betting, folds and rake.",
            )}
          </p>
        </>
      )}
    </>
  );
}

export function HoldingRows({
  report: r,
  source,
}: {
  report: BoardReport;
  source: RangeSnapshot;
}) {
  const [side, choose] = useState<Side>("oop"),
    [filter, search] = useState(""),
    [page, move] = useState(0),
    [sort, order] = useState("share");
  const term = filter.toLowerCase().trim();
  const rows = r[side].rows.filter(
    ({ combo }) =>
      combo.toLowerCase().includes(term) ||
      handByCombo[combo].toLowerCase().includes(term),
  );
  const val = (v: (typeof rows)[number]) =>
    sort === "share"
      ? v.share
      : sort === "block"
        ? v.blockedShare
        : (v.equity ?? -1);
  rows.sort((a, b) => val(b) - val(a));
  const count = 13,
    last = Math.max(0, Math.ceil(rows.length / count) - 1),
    current = Math.min(last, page);
  return (
    <>
      <div className={css.headline}>
        <h3>{tr("实体组合", "Holdings")}</h3>
        <span>{rows.length}</span>
      </div>
      <div className={css.tools}>
        {seats.map((p) => (
          <button
            key={p}
            data-side={p}
            type="button"
            aria-pressed={side === p}
            onClick={() => {
              choose(p);
              move(0);
            }}
          >
            {p.toUpperCase()} · {source.seats[p]}
          </button>
        ))}
        <input
          aria-label={tr("筛选手牌", "Filter hands")}
          value={filter}
          maxLength={8}
          placeholder="AKs / AsKs"
          onChange={(e) => {
            search(e.target.value);
            move(0);
          }}
        />
        <select
          aria-label={tr("组合排序", "Sort hands")}
          value={sort}
          onChange={(e) => {
            order(e.target.value);
            move(0);
          }}
        >
          <option value="share">{tr("份额", "Share")}</option>
          <option value="eq">{tr("权益", "Equity")}</option>
          <option value="block">{tr("阻断", "Blockers")}</option>
        </select>
      </div>
      <table className={css.table}>
        <thead>
          <tr>
            <th>{tr("手牌", "Hand")}</th>
            <th>{tr("权重", "Weight")}</th>
            <th>{tr("阻断", "Block")}</th>
            <th>{tr("份额", "Share")}</th>
            <th>EQ</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(current * count, current * count + count).map((v) => (
            <tr key={v.combo}>
              <th title={category(v.category)}>
                <span>{v.combo}</span>
                {v.isNuts ? <sup>★</sup> : null}
              </th>
              <td>{percentage(v.own, 1)}</td>
              <td
                title={
                  tr("相容对手 ", "Compatible ") + precision(v.compatible, 6)
                }
              >
                {percentage(v.blockedShare, 1)}
              </td>
              <td>{percentage(v.share, 3)}</td>
              <td>{percentage(v.equity, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <p>{tr("此筛选下没有公牌后组合。", "No live combos match.")}</p>
      )}
      {last > 0 && (
        <div className={css.tools}>
          <button
            type="button"
            disabled={!current}
            onClick={() => move(current - 1)}
          >
            {tr("上一页", "Previous")}
          </button>
          <span>
            {current + 1} / {last + 1}
          </span>
          <button
            type="button"
            disabled={current === last}
            onClick={() => move(current + 1)}
          >
            {tr("下一页", "Next")}
          </button>
        </div>
      )}
      <p>
        {tr(
          "★ 当前坚果。阻断为该组合排除的对手有效权重比例。份额按本组合权重乘相容对手量计算。没有相容对手时 EQ 显示 —。",
          "★ Current nuts. Block is the share of the opponent’s live range removed by this hand. Share uses own weight times compatible opponent mass. — means no compatible opponent.",
        )}
      </p>
    </>
  );
}
