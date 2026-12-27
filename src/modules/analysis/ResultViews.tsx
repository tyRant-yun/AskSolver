import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies,setRawConditionalFrequencies} from "./conditional-frequency-display";
import { comboKey } from "./workbench-data";
import { strategyShareEmphasis,strategyReachPaint,type ReachPresentation } from "./effective-reach";
import { formatProbability, rawProbability, getProbabilityUnit } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyText } from "../../i18n/study-copy";
import { formatNodePercent as pct, resultEv, resultFrequency } from "./result-display";
import type { CSSProperties } from "react";
import { useStudyPreference } from "./use-study-preference";
import { rangeWeightPaint } from "../../shared/range-heat";
import { handClasses } from "../study/domain";
import { actionLabel, type ActionSizeContext } from "./action-label";
export { actionLabel } from "./action-label";
import s from "./ResultViews.module.css";
import type { ActionLineReach } from "./action-line-reach";
import {
  formatEntryReach,
  strategyHeightFraction,
  type StrategyHeightView,
} from "./strategy-range-height";
import {
  reachBandIndex,
  reachBands,
  reachBandVariables,
  probabilityHeatMax,probabilityHeatIntensity,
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
export function ActionDistribution({
  values,
  sizeContext,
  emptyMessage = studyText("selectTheActingSeatToSeeItsStrategy"),
}: {
  values: { action: string; frequency: number | null }[];
  sizeContext?: ActionSizeContext;
  emptyMessage?: string;
}) {
  const raw=useRawConditionalFrequencies();
  const display=projectConditionalFrequency(values.map(v=>v.frequency),values.length,raw);
  return (
    <figure className={s.distribution} aria-label={studyText("actionDistributionForThisRange")}>
      <figcaption>{studyText("currentRangeActions")}</figcaption>
      {values.some((v) => v.frequency !== null) ? (
        <>
          <div className={s.stack}>
            {values.map((v,i) => (
              <span
                key={v.action}
                title={`${actionLabel(v.action, sizeContext, getProductLocale())} ${conditionalFrequencyLabel(display,i)}`}
                style={{
                  width: `${(display.values[i]??0) * 100}%`,
                  background: actionColor(
                    v.action,
                    values.map((v) => v.action),
                  ),
                }}
              />
            ))}
          </div>
          <div className={s.legend}>
            {values.map((v,i) => (
              <span key={v.action}>
                <i
                  style={{
                    background: actionColor(
                      v.action,
                      values.map((v) => v.action),
                    ),
                  }}
                />
                {actionLabel(v.action, sizeContext, getProductLocale())} <b>{conditionalFrequencyLabel(display,i)}</b>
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
  onPreview,
  previewHand,
  showNumbers = true,
  showMetricValues = true,
  matrixRole = "strategy",
  label = studyText("solvedStrategyMatrix"),
  seatLabel,
  strategyOverlay = null,
  highlightAction,
  disableEmpty = false,
  lineReach,
  onLineReachError,
  lineReachScope = "preflop",
  strategyHeight, reachPresentation, showRawReach,
}: {
  rows: ResultRow[];
  classes: { hand: string; probability: number | null }[];
  actions: string[];
  metric: "strategy" | "weight" | "equity" | "ev" | "line-reach";
  lineReach?: ActionLineReach;
  onLineReachError?: string;
  lineReachScope?: "preflop" | "postflop";
  strategyHeight?: StrategyHeightView;
  reachPresentation?: ReachPresentation; showRawReach?:boolean;
  selected: string;
  onSelect: (hand: string) => void;
  label?: string;
  matrixRole?: "strategy" | "range";
  seatLabel?: string;
  previewHand?: string;
  onPreview?: (hand?: string) => void;
  showNumbers?: boolean;
  showMetricValues?: boolean;
  strategyOverlay?: "ev" | "equity" | null;
  highlightAction?: string;
  disableEmpty?: boolean;
}) {
  const raw=useRawConditionalFrequencies();
  const rawFrequency=showRawReach??raw;
  const heightView = metric === "strategy" ? strategyHeight : undefined;
  const [heatScale,setHeatScale]=useStudyPreference("asksolver.matrix.probabilityColor.v1",["local","absolute"] as const,"local");
  const probabilityMetric=metric==="line-reach"||metric==="weight";
  const maxHeat=probabilityHeatMax(metric==="line-reach"?handClasses.map(h=>lineReach?.[h.label]):handClasses.map(h=>classes.find(c=>c.hand===h.label)?.probability),heatScale);
  const en=getProductLocale()==="en";
  const scaleLabel=heatScale==="local"?(en?"Local color · max ":"节点色阶 · 最大 ")+(maxHeat>0?formatProbability(maxHeat):(en?"no positive values":"无正值")):(en?"Absolute color · 0–":"绝对色阶 · 0–")+formatProbability(1);
  const scaleHelp=en?(heatScale==="absolute"&&metric==="line-reach"?"Fixed absolute probability bands; colors are comparable across nodes.":"Colors use a square-root scale for contrast; displayed values remain in the selected unit."):(heatScale==="absolute"&&metric==="line-reach"?"固定绝对概率色阶，可跨节点比较。":"色彩使用平方根映射加强对比；数值仍按所选单位显示，不做归一化。");
  const reachDescription =
    lineReachScope === "postflop"
      ? studyText("givenThisBoardAndHandClassAtThe")
      : studyText("probabilityOfBothPlayersReachingThisNodeFrom");
  const maxEv = Math.max(0.001, ...rows.map((r) => Math.abs(r.evBb ?? 0)));
  const displayOrder = actionDisplayOrder(actions);
  const live = new Map<string, ResultRow[]>();
  for (const row of rows) {
    if ((row.conditionalProbability ?? 0) <= 0) continue;
    const group = live.get(row.hand) ?? [];
    group.push(row);
    live.set(row.hand, group);
  }
  let preview: React.ReactNode;
  return (
    <>
      <div
        className={s.matrix}
        aria-label={label}
        data-matrix-role={matrixRole}
        data-matrix-metric={metric}
        data-strategy-overlay={metric==="strategy" ? strategyOverlay ?? undefined : undefined}
        onPointerLeave={() => onPreview?.()}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onPreview?.();
        }}
        data-strategy-height={heightView?.mode}
        data-probability-color={probabilityMetric?heatScale:undefined}
        data-probability-color-max={probabilityMetric?maxHeat:undefined}
      >
        {handClasses.map((h) => {
          const probability =
              classes.find((c) => c.hand === h.label)?.probability ?? null,
            mass = probability ?? 0,
            group = live.get(h.label) ?? [],
            weight = group.reduce((n, r) => n + r.conditionalProbability!, 0);
          const mean = (field: "equity" | "evBb") =>
            weight > 0 && group.every((r) => typeof r[field] === "number" && Number.isFinite(r[field]))
              ? group.reduce(
                  (n, r) => n + r.conditionalProbability! * r[field]!,
                  0,
                ) / weight
              : null;
          const equity = mean("equity"),
            ev = mean("evBb");
          const reach = lineReach?.[h.label] ?? null;
          const reachLabel = formatProbability(reach);
          const muted = metric==="strategy"&&!showRawReach&&group.length>0&&group.every(row=>reachPresentation?.rows.get(comboKey(row.combo))?.status==="effective-zero");
          const emphasis=strategyShareEmphasis(probability,reachPresentation?.verified===true,rawFrequency);
          let background: string | undefined;
          const strategyMix: [string, number,string][] = [];
          let projectedClass=false;
          const intensity=probabilityMetric?probabilityHeatIntensity(metric==="line-reach"?reach:probability,maxHeat):null;
          const reachBand = metric==="line-reach"?reachBandIndex(heatScale==="absolute"?reach:intensity):metric==="weight"&&intensity===null?-1:undefined;
          if (reachBand !== undefined) background = "var(--reach-fill)";
          if (
            metric === "strategy" && !muted &&
            weight > 0 &&
            group.every(
              (r) =>
                r.allocation?.length === actions.length &&
                r.allocation.every(Number.isFinite),
            )
          ) {
            const rawClass=actions.map((_,i)=>group.reduce((n,r)=>n+r.conditionalProbability!*r.allocation![i],0)/weight);
            const display=projectConditionalFrequency(rawClass,actions.length,rawFrequency);
            projectedClass=display.projected;
            let end=0;
            const stops=displayOrder.flatMap(({action:a,index:i})=>{
              const from=end;end+=(display.values[i]??0)*100;
              if(end<=from)return [];
              strategyMix.push([a,end-from,conditionalFrequencyLabel(display,i)]);
              return [`${highlightAction&&highlightAction!==a?"var(--hu-action-muted, #e4edf1)":strategyReachPaint(actionColor(a,actions),emphasis)} ${from}% ${end}%`];
            });
            if (stops.length)
              background = `linear-gradient(to right,${stops.join(",")})`;
          }
          if (metric === "strategy" && !muted && h.label === previewHand && weight > 0) {
            preview = (
              <div className="rl-matrix-summary" aria-label={studyText("weightedHandClassSummary")}>
                <b>
                  {seatLabel && seatLabel + " · "}
                  {h.label} · <i className="rl-mean-scope">{studyText("handClass")}</i>{" "}{studyText("mean")}</b>
                {equity != null && <> EQ {resultFrequency(equity,2)}</>}
                {ev != null && <> EV {resultEv(ev, 2)} bb</>}
                {strategyMix.map(([act, , label]) => (
                  <span
                    key={act}
                    style={
                      {
                        "--rl-move": actionColor(act, actions),
                      } as CSSProperties
                    }
                  >
                    {actionLabel(act, undefined, getProductLocale())}{" "}
                    {label}
                  </span>
                ))}
              </div>
            );
          }
          const entryWeight = heightView?.entry?.[h.label];
          const strategyFill = heightView ? background : undefined;
          const height = heightView
            ? strategyHeightFraction(
                heightView.mode,
                entryWeight,
                heightView.classMaximum,
                Boolean(strategyFill),
              )
            : 0;
          if (heightView) background = "var(--hu-empty-cell,#f3f6fa)";
          const weightPaint=metric==="weight"&&intensity!==null?rangeWeightPaint(intensity*intensity):undefined;
          if (metric === "weight"&&weightPaint)background=weightPaint.background;
          if (metric === "equity" && equity !== null)
            background = `color-mix(in srgb, var(--matrix-weight) ${6 + equity * 75}%, var(--matrix-blank))`;
          if (metric === "ev" && ev !== null)
            background = `color-mix(in srgb, var(${ev < 0 ? "--mix-raise" : "--matrix-weight"}) ${6 + (Math.abs(ev) / maxEv) * 75}%, var(--matrix-blank))`;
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
              metric === "weight"&&intensity!==null
                ? String(intensity*100) + "%"
                : undefined,
            ...(weightPaint
              ? {
                  color: weightPaint.color,
                  "--matrix-ink": weightPaint.color,
                }
              : {}),
          };
          return (
            <button
              key={h.label}
              className={heightView ? s.strategyHeightCell : undefined}
              data-strategy-weight={
                heightView ? (entryWeight ?? undefined) : undefined
              }
              data-strategy-height-value={heightView ? height : undefined}
              disabled={disableEmpty && mass <= 0}
              data-no-range={
                metric === "line-reach"
                  ? reach === 0 || undefined
                  : probability === 0 || undefined
              }
              data-effective-muted={muted||undefined}
              data-reach-emphasis={metric==="strategy"?emphasis:undefined}
              data-conditional-frequency-projected={projectedClass||undefined}
              data-reach-band={reachBand}
              data-heat-intensity={probabilityMetric?intensity??undefined:undefined}
              data-heat-unavailable={probabilityMetric&&intensity===null||undefined}
              data-line-reach={
                metric === "line-reach" ? (reach ?? undefined) : undefined
              }
              aria-pressed={selected === h.label}
              title={
                muted ? h.label+" · "+studyText("effectiveZeroReach")+" · "+rawProbability(probability) : heightView
                  ? [
                      h.label,
                      heightView.entry
                        ? studyText("ownReachOfSelectedHandClass") +
                          formatEntryReach(entryWeight ?? null)
                        : studyText("ownReachUnavailableFullHeightMarksAvailableStrategy"),
                      strategyMix.length
                        ? studyText("horizontalActionFrequencies") +
                          strategyMix
                            .map(
                              ([a, , label]) =>
                                actionLabel(a, undefined, getProductLocale()) + " " + label,
                            )
                            .join(" / ")
                        : studyText("noStrategyMatchesTheseFilters"),
                    ].join(" · ")
                  : metric === "line-reach"
                    ? studyText("value0LineProbabilityGivenThisHandClass1", h.label, reachLabel)+" · "+rawProbability(reach)+" · "+reachDescription
                    : studyText("value0ConditionalShare1Equity2Ev3", h.label, formatProbability(probability), pct(equity), resultEv(ev, 4))+(metric==="weight"?" · "+rawProbability(probability)+" · "+scaleLabel:"")
              }
              style={matrixStyle}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") onPreview?.(h.label);
              }}
              onFocus={(event) => {
                if (event.target.matches(":focus-visible"))
                  onPreview?.(h.label);
              }}
              onKeyDown={(event) => {
                if (!onPreview) return;
                if (event.key === "Escape") onPreview();
                const offset = (
                  {
                    ArrowRight: 1,
                    ArrowLeft: -1,
                    ArrowUp: -13,
                    ArrowDown: 13,
                  } as Record<string, number>
                )[event.key];
                if (!offset) return;
                event.preventDefault();
                const cells =
                  event.currentTarget.parentElement?.querySelectorAll("button");
                if (cells)
                  cells[
                    Array.from(cells).indexOf(event.currentTarget) + offset
                  ]?.focus();
              }}
              onClick={() => onSelect(h.label)}
            >
              {strategyFill && height > 0 && (
                <i
                  aria-hidden="true"
                  className={s.strategyHeightFill}
                  data-strategy-fill
                  style={{
                    height: height * 100 + "%",
                    background: strategyFill,
                  }}
                />
              )}
              <span
                className={
                  background && metric !== "weight" ? s.handLabel : undefined
                }
              >
                {h.label}
              </span>
              {showNumbers && !muted &&
                heightView?.entry &&
                !strategyOverlay &&
                entryWeight != null &&
                entryWeight > 0 && (
                  <small
                    className={s.strategyHeightNumber}
                    data-entry-height-number
                  >
                    {formatEntryReach(entryWeight)}
                  </small>
                )}
              {metric === "line-reach" && <small>{reachLabel}</small>}
              {showMetricValues &&
                metric === "weight" && <small>{formatProbability(probability)}</small>}
              {showMetricValues && (metric === "equity" || (metric === "strategy" && strategyOverlay==="equity")) && mass > 0 && (
                <small data-matrix-eq data-metric-ready={equity!==null}>{resultFrequency(equity,2)}</small>
              )}
              {showMetricValues && !muted &&
                (metric === "ev" ||
                  (metric === "strategy" && strategyOverlay==="ev")) &&
                mass > 0 && (
                  <small data-matrix-ev>{resultEv(ev, 2)}</small>
                )}
            </button>
          );
        })}
      </div>
      <div
        className={s.scale}
        data-surface="matrix-legend" aria-label={studyText("matrixLegend")}
        title={metric === "line-reach" ? reachDescription : undefined}
      >
        {preview ??
          (metric === "strategy" ? (
            heightView ? (
              heightView.mode === "full" ? (
                studyText("fullHeightForAvailableStrategiesWidthsShowAction")
              ) : (
                studyText("heightOwnReachWidthActionFrequency") +
                (heightView.mode === "normalized"
                  ? studyText("highest") +
                    formatEntryReach(heightView.classMaximum) +
                    studyText("atFullHeightRawValuesPreserved")
                  : studyText("probabilityFullHeight",formatProbability(1)))
              )
            ) : (
              studyText("redBetRaiseGreenCheckCallBlueFold")
            )
          ) : metric === "weight" ? (
            <span>{studyText("lightToDarkHandClassShareOfConditional")}</span>
          ) : metric === "line-reach" ? (
            onLineReachError ? (
              studyText("couldNotReadLineReachUnknownValuesAre")
            ) : !lineReach ? (
              studyText("readingLineReach")
            ) : (
              <span className={s.reachLegend} aria-label={reachDescription}>
                {lineReachScope === "preflop" && <span>{en ? "Hand classes only; no suit-level data" : "按手牌类别，不提供花色组合数据"}</span>}
                {heatScale==="absolute"?reachBands.map(({ label }, index) => (
                  <span key={label}>
                    <i
                      aria-hidden="true"
                      data-reach-band={index}
                      style={reachBandVariables(index)}
                    />
                    {getProbabilityUnit()==="%"?label:label.replace(/(\d+)/g,value=>String(Number(value)*10)).replace("%","‰")}
                  </span>
                )):<><span><i aria-hidden="true" data-reach-band={0} style={reachBandVariables(0)}/>{formatProbability(0)}</span><span><i aria-hidden="true" data-reach-band={reachBands.length-1} style={reachBandVariables(reachBands.length-1)}/>{formatProbability(maxHeat)}</span></>}
                <span>
                  <i aria-hidden="true" data-reach-band={-1} />{studyText("unavailable")}</span>
              </span>
            )
          ) : metric === "equity" ? (
            studyText("probabilityEquityLegend", resultFrequency(0),resultFrequency(1))
          ) : (
            studyText("evNegativeRedToPositiveGreenScale0", maxEv.toFixed(2))
          ))}
        {metric==="strategy"&&showRawReach===undefined&&rows.some(row=>row.allocation?.length===actions.length)&&<button type="button" aria-pressed={rawFrequency} onClick={()=>setRawConditionalFrequencies(!rawFrequency)}>{getProductLocale()==="en"?(rawFrequency?"Mute tiny":"Show raw"):(rawFrequency?"淡化近零":"显示近零原值")}</button>}
        {probabilityMetric&&<button type="button" className={s.heatScaleToggle} data-heat-scale-toggle={heatScale}
          title={scaleHelp} onClick={()=>setHeatScale(heatScale==="local"?"absolute":"local")}>{scaleLabel}</button>}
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
  const raw=useRawConditionalFrequencies();
  const display=projectConditionalFrequency(row.allocation,actions.length,raw);
  const max = Math.max(0.001, ...(row.actionEvBb ?? []).map(Math.abs));
  return (
    <figure className={s.ev} data-surface="hero-ev" aria-label={studyText("heroActionEvChart")}>
      <figcaption>{studyText("evByAction")}<small>{studyText("currentNodeBbCenteredOnZero")}</small>
      </figcaption>
      {actions.map((a, i) => {
        const value = row.actionEvBb?.[i] ?? null,
          width = value === null ? 0 : (Math.abs(value) / max) * 48;
        return (
          <div key={a} className={s.evRow}>
            <span>
              {actionLabel(a, sizeContext, getProductLocale())}{" "}
              <small>{conditionalFrequencyLabel(display,i)}</small>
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
            <b>{resultEv(value, 3)}</b>
          </div>
        );
      })}
    </figure>
  );
}
export function NodePath({
  labels,
  onSelect,
  rootLabel = studyText("root"),
}: {
  labels: string[];
  onSelect: (depth: number) => void;
  rootLabel?: string;
}) {
  return (
    <nav className={s.path} aria-label={studyText("studyActionLine")}>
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
