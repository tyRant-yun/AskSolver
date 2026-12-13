import type { CSSProperties } from "react";
import { rangeWeightStyle } from "../../shared/range-heat";
import { handClasses } from "../study/domain";
import { actionLabel, type ActionSizeContext } from "./action-label";
export { actionLabel } from "./action-label";
import s from "./ResultViews.module.css";
import type { ActionLineReach } from "./action-line-reach";
import { formatEntryReach, strategyHeightFraction, type StrategyHeightView } from "./strategy-range-height";
import {
  reachBandIndex,
  reachBands,
  reachBandVariables,
} from "./reach-palette";
import {
  actionPaint as actionColor,
  actionDisplayOrder,
} from "./action-colors";
export { actionPaint as actionColor } from "./action-colors";
export type ResultRow = {
  combo: string;
  hand: string;
  conditionalProbability: number | null;
  ownReachWeight?: number;
  compatibleMass?: number;
  allocation: number[] | null;
  equity: number | null;
  evBb: number | null;
  actionEvBb: number[] | null;
  availability: string;
};
const pct = (v: number | null) =>
  v === null ? "—" : `${(v * 100).toFixed(1)}%`;
export function ActionDistribution({
  values,
  sizeContext,
  emptyMessage = "切换到当前行动方查看策略分布。",
}: {
  values: { action: string; frequency: number | null }[];
  sizeContext?: ActionSizeContext;
  emptyMessage?: string;
}) {
  return (
    <figure className={s.distribution} aria-label="当前范围行动分布">
      <figcaption>当前范围的行动</figcaption>
      {values.some((v) => v.frequency !== null) ? (
        <>
          <div className={s.stack}>
            {values.map((v) => (
              <span
                key={v.action}
                title={`${actionLabel(v.action, sizeContext)} ${pct(v.frequency)}`}
                style={{
                  width: `${(v.frequency ?? 0) * 100}%`,
                  background: actionColor(
                    v.action,
                    values.map((v) => v.action),
                  ),
                }}
              />
            ))}
          </div>
          <div className={s.legend}>
            {values.map((v) => (
              <span key={v.action}>
                <i
                  style={{
                    background: actionColor(
                      v.action,
                      values.map((v) => v.action),
                    ),
                  }}
                />
                {actionLabel(v.action, sizeContext)} <b>{pct(v.frequency)}</b>
              </span>
            ))}
          </div>
        </>
      ) : (
        <p>{emptyMessage}</p>
      )}
    </figure>
  );
}
export function ResultMatrix({
  rows,
  classes,
  actions,
  metric,
  selected,
  onSelect,
  label = "真实结果矩阵",
  showStrategyEv = false,
  highlightAction,
  disableEmpty = false,
  lineReach,
  onLineReachError,
  lineReachScope = "preflop",
  strategyHeight,
}: {
  rows: ResultRow[];
  classes: { hand: string; probability: number | null }[];
  actions: string[];
  metric: "strategy" | "weight" | "equity" | "ev" | "line-reach";
  lineReach?: ActionLineReach;
  onLineReachError?: string;
  lineReachScope?: "preflop" | "postflop";
  strategyHeight?: StrategyHeightView;
  selected: string;
  onSelect: (hand: string) => void;
  label?: string;
  showStrategyEv?: boolean;
  highlightAction?: string;
  disableEmpty?: boolean;
}) {
  const heightView = metric === "strategy" ? strategyHeight : undefined;
  const reachDescription =
    lineReachScope === "postflop"
      ? "固定当前公共牌，从本解起点持有该牌类，双方走到此节点的行动概率。不乘发牌概率。"
      : "从翻前起点固定持有该牌类，双方按策略走到当前节点的概率。各格独立，不合计为 100%。";
  const maxEv = Math.max(0.001, ...rows.map((r) => Math.abs(r.evBb ?? 0)));
  const displayOrder = actionDisplayOrder(actions);
  return (
    <>
      <div className={s.matrix} aria-label={label} data-matrix-metric={metric}
        data-strategy-height={heightView?.mode}>
        {handClasses.map((h) => {
          const probability =
              classes.find((c) => c.hand === h.label)?.probability ?? null,
            mass = probability ?? 0,
            group = rows.filter(
              (r) => r.hand === h.label && (r.conditionalProbability ?? 0) > 0,
            ),
            weight = group.reduce((n, r) => n + r.conditionalProbability!, 0);
          const mean = (field: "equity" | "evBb") =>
            weight > 0 && group.every((r) => r[field] !== null)
              ? group.reduce(
                  (n, r) => n + r.conditionalProbability! * r[field]!,
                  0,
                ) / weight
              : null;
          const equity = mean("equity"),
            ev = mean("evBb");
          const reach = lineReach?.[h.label] ?? null;
          const reachLabel =
            reach !== null && reach > 0 && reach < 0.001 ? "<0.1%" : pct(reach);
          let background: string | undefined;
          const strategyMix:[string,number][]=[];
          const reachBand =
            metric === "line-reach" ? reachBandIndex(reach) : undefined;
          if (reachBand !== undefined) background = "var(--reach-fill)";
          if (
            metric === "strategy" &&
            weight > 0 &&
            group.every(
              (r) =>
                r.allocation?.length === actions.length &&
                r.allocation.every(Number.isFinite),
            )
          ) {
            let end = 0;
            const stops = displayOrder.flatMap(({ action: a, index: i }) => {
              const from = end;
              end +=
                (group.reduce(
                  (n, r) => n + r.conditionalProbability! * r.allocation![i],
                  0,
                ) /
                  weight) *
                100;
              if (end <= from) return [];
              strategyMix.push([a,end-from]);
              return [
                `${highlightAction && highlightAction !== a ? "var(--hu-action-muted, #e4edf1)" : actionColor(a, actions)} ${from}% ${end}%`,
              ];
            });
            if (stops.length)
              background = `linear-gradient(to right,${stops.join(",")})`;
          }
          const entryWeight=heightView?.entry?.[h.label];
          const strategyFill=heightView?background:undefined;
          const height=heightView
            ? strategyHeightFraction(heightView.mode,entryWeight,heightView.classMaximum,Boolean(strategyFill))
            : 0;
          if(heightView)background="var(--hu-empty-cell,#f3f6fa)";
          if (metric === "weight")
            background = rangeWeightStyle(mass).background;
          if (metric === "equity" && equity !== null)
            background = `rgba(32,146,116,${0.06 + equity * 0.75})`;
          if (metric === "ev" && ev !== null)
            background = `rgba(${ev < 0 ? "191,65,65" : "32,146,116"},${0.06 + (Math.abs(ev) / maxEv) * 0.75})`;
          const matrixStyle: CSSProperties & {
            "--matrix-fill"?: string;
            "--hu-weight-lightness"?: string;
            "--matrix-ink"?: string;
          } = {
            background,
            "--matrix-fill": background,
            ...(reachBand !== undefined
              ? {
                  ...reachBandVariables(reachBand),
                  "--matrix-ink": "var(--reach-ink)",
                }
              : {}),
            "--hu-weight-lightness":
              metric === "weight"
                ? String(Math.min(100, mass * 6500)) + "%"
                : undefined,
            ...(metric === "weight"
              ? {
                  color: rangeWeightStyle(mass).color,
                  "--matrix-ink": rangeWeightStyle(mass).color,
                }
              : {}),
          };
          return (
            <button
              key={h.label}
              className={heightView?s.strategyHeightCell:undefined}
              data-strategy-weight={heightView?entryWeight??undefined:undefined}
              data-strategy-height-value={heightView?height:undefined}
              disabled={disableEmpty && mass <= 0}
              data-no-range={
                metric === "line-reach"
                  ? reach === 0 || undefined
                  : probability === 0 || undefined
              }
              data-reach-band={reachBand}
              data-line-reach={
                metric === "line-reach" ? (reach ?? undefined) : undefined
              }
              aria-pressed={selected === h.label}
              title={
                heightView
                  ? [h.label,heightView.entry?"当前牌类自身到达权重 "+formatEntryReach(entryWeight??null):"本节点缺少自身到达权重；仅按有策略满格。",
                      strategyMix.length?"横向行动频率 "+strategyMix.map(([a,p])=>actionLabel(a)+" "+p.toFixed(2)+"%").join(" / "):"当前筛选下无可绘策略"].join(" · ")
                  : metric === "line-reach"
                  ? `${h.label} · 持有此牌类时，双方走到此节点：${reachLabel}`
                  : `${h.label} 条件占比 ${pct(probability)} · 权益 ${pct(equity)} · EV ${ev === null ? "—" : ev.toFixed(4)} bb`
              }
              style={matrixStyle}
              onClick={() => onSelect(h.label)}
            >
              {strategyFill && height>0 && <i aria-hidden="true" className={s.strategyHeightFill}
                data-strategy-fill style={{height:height*100+"%",background:strategyFill}}/>}
              <span
                className={
                  background && metric !== "weight" ? s.handLabel : undefined
                }
              >
                {h.label}
              </span>
              {heightView?.entry && !showStrategyEv && entryWeight!=null && entryWeight>0 &&
                <small className={s.strategyHeightNumber} data-entry-height-number>{formatEntryReach(entryWeight)}</small>}
              {metric === "line-reach" && <small>{reachLabel}</small>}
              {metric === "weight" && probability !== null && (
                <small>{pct(probability)}</small>
              )}
              {metric === "equity" && mass > 0 && <small>{pct(equity)}</small>}
              {(metric === "ev" || (metric === "strategy" && showStrategyEv)) &&
                mass > 0 && (
                  <small data-matrix-ev>{ev?.toFixed(2) ?? "—"}</small>
                )}
            </button>
          );
        })}
      </div>
      <div
        className={s.scale}
        aria-label="矩阵色标"
        title={metric === "line-reach" ? reachDescription : undefined}
      >
        {metric === "strategy" ? (
          heightView
            ? heightView.mode==="full"
              ? "满格高度：只给当前合法且有策略的牌绘色，横向色段仍是实际行动频率。"
              : "高度：自身到达权重；横向：当前行动频率。"+(heightView.mode==="normalized"?" 最高 "+formatEntryReach(heightView.classMaximum)+" 满格，数值未归一化。":" 100% 满格。")
            : "色长为行动频率。橙色下注／加注，绿色过牌／跟注，蓝色弃牌。"
        ) : metric === "weight" ? (
          "浅 → 深：当前条件分布中的牌类占比；低于0.1%为白色，原始权重保留。"
        ) : metric === "line-reach" ? (
          onLineReachError ? (
            "未能读取行动线数据，未将未知值填成 0%。"
          ) : !lineReach ? (
            "正在读取行动线到达率…"
          ) : (
            <span className={s.reachLegend} aria-label={reachDescription}>
              {reachBands.map(({ label }, index) => (
                <span key={label}>
                  <i
                    aria-hidden="true"
                    data-reach-band={index}
                    style={reachBandVariables(index)}
                  />
                  {label}
                </span>
              ))}
              <span>
                <i aria-hidden="true" data-reach-band={-1} />
                无值
              </span>
            </span>
          )
        ) : metric === "equity" ? (
          "权益：0%（浅）→ 100%（深）；灰色为无数据。"
        ) : (
          `EV：红色负值 ← 0 → 绿色正值；本节点色标 ±${maxEv.toFixed(2)} bb。`
        )}
      </div>
    </>
  );
}
export function HeroEvChart({
  row,
  actions,
  sizeContext,
}: {
  row: ResultRow;
  actions: string[];
  sizeContext?: ActionSizeContext;
}) {
  const max = Math.max(0.001, ...(row.actionEvBb ?? []).map(Math.abs));
  return (
    <figure className={s.ev} aria-label="Hero行动EV图">
      <figcaption>
        各行动 EV <small>当前节点 · bb · 中线为0</small>
      </figcaption>
      {actions.map((a, i) => {
        const value = row.actionEvBb?.[i] ?? null,
          width = value === null ? 0 : (Math.abs(value) / max) * 48;
        return (
          <div key={a} className={s.evRow}>
            <span>
              {actionLabel(a, sizeContext)}{" "}
              <small>{pct(row.allocation?.[i] ?? null)}</small>
            </span>
            <div className={s.plot}>
              <i className={s.axis} />
              {value !== null && (
                <i
                  style={{
                    left: `${value < 0 ? 50 - width : 50}%`,
                    width: `${width}%`,
                    background: actionColor(a, actions),
                  }}
                />
              )}
            </div>
            <b>{value === null ? "—" : value.toFixed(3)}</b>
          </div>
        );
      })}
    </figure>
  );
}
export function NodePath({
  labels,
  onSelect,
  rootLabel = "根节点",
}: {
  labels: string[];
  onSelect: (depth: number) => void;
  rootLabel?: string;
}) {
  return (
    <nav className={s.path} aria-label="研究行动路径">
      <button onClick={() => onSelect(0)}>{rootLabel}</button>
      {labels.map((label, i) => (
        <span key={i}>
          {" "}
          →{" "}
          <button
            onClick={() => onSelect(i + 1)}
            aria-current={i === labels.length - 1 ? "step" : undefined}
          >
            {label}
          </button>
        </span>
      ))}
    </nav>
  );
}
