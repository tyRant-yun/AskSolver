import { formatStrategyProbability } from "./probability-display";
import { formatProbability, getProbabilityUnit } from "./probability-display";
import { studyText } from "../../i18n/study-copy";
import { StudyHelp } from "./StudyHelp";
import { ScrubSlider } from "../../shared/ScrubSlider";
import {
  useLayoutEffect,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Board, ComboCards } from "../../shared/ui";
import { formatNodeEv, formatNodePercent } from "./result-display";
import {
  distributionSegments,
  summarizeRange,
  adjacentQuantile,
  segmentAtQuantile as atQuantile,
  type DistributionMetric,
  type RangeDistributionSeries,
} from "./range-distribution";
import s from "./RangeDistributionChart.module.css";
import { comboKey } from "./workbench-data";
import type { ChartStreet, ChartStreetOption } from "./chart-street-navigation";

const percent = (value: number | null) =>
  value !== null && Number.isFinite(value) ? formatNodePercent(value) : studyText("unknown");
const bb = (value: number | null) =>
  value !== null && Number.isFinite(value)
    ? formatNodeEv(value)
    : studyText("unknown");
const metricValue = (value: number | null, metric: DistributionMetric) =>
  metric === "equity" ? percent(value) : bb(value);

function axisLabel(value: number, span: number) {
  if (Math.abs(value) < span * 1e-10) return "0";
  const step = span / 4;
  return step < 0.001 || Math.abs(value) >= 10000
    ? value.toExponential(1)
    : String(
        Number(value.toFixed(Math.max(1, 1 - Math.floor(Math.log10(step))))),
      );
}

export function RangeDistributionChart({
  series,
  hero,
  quality,
  board,
  streetOptions,
  onSelectStreet,
  onSelectCombo,
  rangeWarning,
  equityNotice,
  compact = false,
  equityOnly = false,
  requestValues,
  evNotice,
}: {
  series: [RangeDistributionSeries, RangeDistributionSeries];
  hero?: { player: 0 | 1; combo: string };
  quality?: string;
  board: string[];
  streetOptions?: ChartStreetOption[];
  onSelectStreet?: (street: ChartStreet) => void;
  onSelectCombo?: (player: 0 | 1, combo: string) => void;
  rangeWarning?: string;
  equityNotice?: readonly (string | undefined)[];
  compact?: boolean;
  equityOnly?: boolean;
  requestValues?: () => void;
  evNotice?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const expandControl = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);
  useLayoutEffect(() => {
    if (!compact) return;
    if (expanded) dialog.current?.showModal();
    else if (wasExpanded.current)
      expandControl.current?.focus({ preventScroll: true });
    wasExpanded.current = expanded;
  }, [compact, expanded]);
  const [metric, setMetric] = useState<DistributionMetric>("equity");
  const [inspection, updateQuantile] = useState<number>();
  const [pinned, setPinned] = useState(false);
  const slider = useRef<HTMLInputElement>(null);
  const lastRepeat = useRef(0);
  const pointerFrame = useRef<number | null>(null);
  function cancelReading() {
    if (pointerFrame.current !== null)
      cancelAnimationFrame(pointerFrame.current);
    pointerFrame.current = null;
  }
  useEffect(() => cancelReading, []);
  function setQuantile(next: number | ((previous: number) => number)) {
    cancelReading();
    setPinned(true);
    updateQuantile(previous => typeof next === "function" ? next(previous ?? quantile) : next);
  }
  function readPointer(rect: SVGRectElement, clientX: number, clientY: number) {
    const transform = rect.getScreenCTM();
    if (!transform) return;
    const xView = new DOMPoint(clientX, clientY).matrixTransform(
      transform.inverse(),
    ).x;
    const value = Math.max(
      0,
      Math.min(
        100,
        ((xView - rect.x.baseVal.value) / rect.width.baseVal.value) * 100,
      ),
    );
    if (pointerFrame.current !== null)
      cancelAnimationFrame(pointerFrame.current);
    pointerFrame.current = requestAnimationFrame(() => {
      pointerFrame.current = null;
      updateQuantile(value);
    });
  }
  const id = useId();
  const data = useMemo(
    () =>
      series.map((item, player) => {
        const summary = summarizeRange(item.rows);
        const incompleteProbability = item.rows.some(
          (row) =>
            row.conditionalProbability === null ||
            !Number.isFinite(row.conditionalProbability) ||
            row.conditionalProbability < 0,
        );
        const segments = incompleteProbability
          ? null
          : distributionSegments(item.rows, metric);
        const reason = !item.rows.length
          ? studyText("noRangeData")
          : incompleteProbability
            ? studyText("incompleteConditionalProbabilitiesDistributionAndMeanUnavailable")
            : summary.mass === 0
              ? studyText("zeroReachNoDistribution")
              : !segments
                ? (metric === "equity" ? equityNotice?.[player] : evNotice) ??
                  studyText("incomplete0ForPositiveWeightCombosNoDistribution", metric === "equity" ? "权益" : "EV")
                : null;
        return { ...item, summary, segments, incompleteProbability, reason };
      }),
    [series, metric, equityNotice, evNotice],
  );
  // The endpoints are already ordered by the selected metric.
  const low =
    metric === "equity"
      ? 0
      : Math.min(0, ...data.map((d) => d.segments?.[0]?.value ?? 0));
  const high =
    metric === "equity"
      ? 1
      : Math.max(0, ...data.map((d) => d.segments?.at(-1)?.value ?? 0));
  const span = high - low;
  const minY = metric === "evBb" && span === 0 ? -1 : low;
  const maxY = metric === "evBb" && span === 0 ? 1 : high;
  const svgRef = useRef<SVGSVGElement>(null);
  const [viewport, setViewport] = useState({ width: 720, height: 322 });
  const width = compact ? viewport.width : 720;
  const height = compact ? viewport.height : 322;
  const left = compact
    ? metric === "equity"
      ? 39
      : width < 380
        ? 53
        : 63
    : 88;
  const right = width - (compact ? 20 : 28);
  const top = compact ? 25 : 44;
  const bottom = height - (compact ? 23 : 48);
  const x = (value: number) => left + value * (right - left);
  const y = (value: number) =>
    bottom - ((value - minY) / (maxY - minY)) * (bottom - top);
  // Rebuild the staircase only for new data, metrics or plot sizes, never during scrubbing.
  const paths = useMemo(
    () =>
      data.map(({ segments }) =>
        segments
          ?.map(
            (segment, index) =>
              `${index === 0 ? "M" : "L"}${x(segment.x0)},${y(segment.value)} H${x(segment.x1)}`,
          )
          .join(" "),
      ),
    [data, left, right, top, bottom, minY, maxY],
  );
  const validHero = hero && /^(?:[2-9TJQKA][cdhs]){2}$/i.test(hero.combo);
  const heroItem = validHero ? data[hero.player] : undefined;
  const heroSegment = heroItem?.segments?.find(
    (segment) => comboKey(segment.combo) === comboKey(hero!.combo),
  );
  // A requested physical hand need not be the median. Start inside its
  // weighted interval, then leave pointer, pin and keyboard choices alone.
  const quantile = inspection ?? (heroSegment ? 100 * ((heroSegment.x0 + heroSegment.x1) / 2) : 50);
  const probe = x(quantile / 100);
  const captionX = Math.max(left + 25, Math.min(right - 25, probe));
  const hasCurve = data.some((item) => item.segments?.length);
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!compact || !hasCurve || !svg) return;
    const measure = () => {
      const box = svg.getBoundingClientRect();
      const width = Math.round(box.width),
        height = Math.round(box.height);
      if (width < 100 || height < 80) return;
      setViewport((p) =>
        p.width === width && p.height === height ? p : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [compact, hasCurve, expanded]);
  const street =
    board.length === 3
      ? studyText("flop")
      : board.length === 4
        ? studyText("turn")
        : board.length === 5
          ? studyText("river")
          : studyText("unknownStreet");

  const chart = (
    <section
      className={`${s.root} study-range-chart${compact ? " hu-chart-compact" : ""}${expanded ? " study-chart-expanded" : ""}`}
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        if (expanded && compact) return;
        if (expanded) setExpanded(false);
        else setPinned(false);
      }}
    >
      <div className={`${s.header} study-chart-header`}>
        <button
          type="button"
          className={s.expand}
          ref={expandControl}
          aria-pressed={expanded}
          onClick={() => {
            cancelReading();
            setExpanded(!expanded);
          }}
        >
          {expanded ? studyText("restoreChartLayout") : studyText("enlargeChart")}
        </button>
        <div className={s.heading}>
          <p className={s.eyebrow} aria-label={studyText("currentChartStreet")}>
            {street}{studyText("currentSolvedNode")}</p>
          <h3 id={`${id}-title`}>{studyText("rangeDistributions")}</h3>
        </div>
        {compact && expanded && (
          <div className="rl-curve-board">
            <b>{street}</b>
            <Board cards={board} small />
          </div>
        )}
        {compact && (
          <div className={s.legend}>
            {data.map((item, seat) => (
              <strong key={seat} className={s.player}>
                <i className={seat === 0 ? s.green : s.blue} />
                {item.label}
              </strong>
            ))}
            <span>{metric === "equity" ? studyText("equity").replace("%",getProbabilityUnit()) : "EV · bb"}</span>
          </div>
        )}
        {compact && (
          <StudyHelp label={studyText("readingTheChartAndKeyboardControls")}>
            <p>{studyText("theXAxisIsCumulativeProbabilityInEach")}{metric === "equity" ? studyText("equity2") : "EV"}{studyText("atTheSamePercentileEachHandFacesThe")}</p>
            <p>{studyText("hoverToInspectClickToPinWithThe")}</p>
            <p>{studyText("theRingMarksTheCurrentComboAWider")}</p>
          </StudyHelp>
        )}
        {!equityOnly && (
          <fieldset className={s.switch}>
            <legend className={s.srOnly}>{studyText("distributionMetric")}</legend>
            {(["equity", "evBb"] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${id}-metric`}
                  value={value}
                  checked={metric === value}
                  onChange={() => { if(value==="evBb") requestValues?.(); setMetric(value); }}
                />
                <span>{value === "equity" ? studyText("equityDistribution") : studyText("evDistribution")}</span>
              </label>
            ))}
          </fieldset>
        )}
      </div>

      <div
        className={`${s.streets} study-chart-streets`}
        aria-label={studyText("boardAndStreet")}
      >
        {[
          { label: studyText("flop"), cards: board.slice(0, 3) },
          { label: studyText("turn"), cards: board.slice(3, 4) },
          { label: studyText("river"), cards: board.slice(4, 5) },
        ].map(({ label, cards }, index) => {
          const value = (index + 1) as ChartStreet;
          const target = streetOptions?.find(
            (option) => option.street === value,
          );
          const shownCards = cards;
          const enabled = !!onSelectStreet && !!target?.available;
          return (
            <button
              type="button"
              key={label}
              className={s.street}
              aria-current={street === label ? "step" : undefined}
              aria-label={studyText("switchToThe0RangeCurve", label)}
              disabled={!enabled || street === label}
              onClick={() => onSelectStreet?.(value)}
              title={
                street === label
                  ? studyText("currentStreet")
                  : enabled
                    ? studyText("loadFullRangesAndEquityForThe0", label)
                    : (target?.reason ?? studyText("noOtherSolvedNodeAvailableHere"))
              }
            >
              <strong>
                {label}
                {street === label ? studyText("current") : ""}
              </strong>
              {shownCards.length ? (
                <Board cards={shownCards} small />
              ) : (
                <span className={s.hint}>
                  {enabled ? studyText("availableSolvedNode") : studyText("notDealtAtThisNode")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className={s.hint}>{studyText("withinEachRangeSort")}{metric === "equity" ? studyText("equity2") : "EV"}{studyText("fromLowToHighTheRightmostValueIs")}</p>
      {rangeWarning && (
        <p className={s.unavailable} role="note">
          {rangeWarning}
        </p>
      )}
      <div className={`${s.summaries} study-chart-summaries`}>
        {data.map((item, player) => (
          <div className={s.summary} key={player}>
            <strong className={s.player}>
              <i className={player === 0 ? s.green : s.blue} />
              {item.label}
            </strong>
            <dl>
              <div>
                <dt>{studyText("meanEquity")}</dt>
                <dd>
                  {percent(
                    item.incompleteProbability ? null : item.summary.meanEquity,
                  )}
                </dd>
              </div>
              <div>
                <dt>{studyText("meanRangeEv")}</dt>
                <dd>
                  {bb(
                    item.incompleteProbability ? null : item.summary.meanEvBb,
                  )}
                </dd>
              </div>
              <div>
                <dt>{studyText("rangeComboCount")}</dt>
                <dd>
                  {!item.rows.length
                    ? studyText("unknown")
                    : studyText("value01", item.summary.positiveCombos, item.incompleteProbability ? "（已知）" : "")}
                </dd>
              </div>
            </dl>
            {item.reason && <p className={s.unavailable}>{item.reason}</p>}
          </div>
        ))}
      </div>

      <figure className={`${s.figure} study-chart-figure`}>
        {!compact && (
          <p className={s.axisTitle}>
            {metric === "equity" ? studyText("equity3").replace("%",getProbabilityUnit()) : studyText("comboEvBb")}
          </p>
        )}
        {hasCurve ? (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            className={s.chart}
            role="img"
            aria-labelledby={`${id}-svg-title ${id}-svg-desc`}
          >
            <title id={`${id}-svg-title`}>
              {metric === "equity" ? studyText("equity2") : "EV"}{studyText("weightedPercentileCurve")}</title>
            <desc id={`${id}-svg-desc`}>{studyText("eachRangeIsSortedIndependentlyFromLowTo")}{series[0].label}{studyText("dashed")}{series[1].label}{studyText("clickDragOrMoveTheSliderToCompare")}</desc>
            {(compact && right - left >= 540
              ? [0.125, 0.375, 0.625, 0.875]
              : []
            ).map((f) => (
              <line
                key={f}
                x1={x(f)}
                x2={x(f)}
                y1={top}
                y2={bottom}
                className={s.minorGrid}
              />
            ))}
            {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
              const value = minY + (maxY - minY) * fraction;
              return (
                <g key={fraction}>
                  <line
                    x1={x(fraction)}
                    x2={x(fraction)}
                    y1={top}
                    y2={bottom}
                    className={s.minorGrid}
                  />
                  <line
                    x1={left}
                    x2={right}
                    y1={y(value)}
                    y2={y(value)}
                    className={s.grid}
                  />
                  <text
                    x={left - (compact ? 7 : 12)}
                    y={y(value) + (compact ? 4 : 7)}
                    textAnchor="end"
                    className={s.tick}
                  >
                    {metric === "equity"
                      ? formatStrategyProbability(value)
                      : axisLabel(value, maxY - minY)}
                  </text>
                  <text
                    x={x(fraction)}
                    y={height - (compact ? 5 : 12)}
                    textAnchor="middle"
                    className={s.tick}
                  >
                    {formatProbability(fraction)}
                  </text>
                </g>
              );
            })}
            {metric === "evBb" && minY < 0 && maxY > 0 && (
              <line
                x1={left}
                x2={right}
                y1={y(0)}
                y2={y(0)}
                className={s.zero}
              />
            )}
            <line
              x1={x(quantile / 100)}
              x2={x(quantile / 100)}
              y1={top}
              y2={bottom}
              className={s.cursor}
            />
            {compact && (
              <g
                className={s.probeLabel}
                transform={`translate(${captionX} 10)`}
              >
                <rect x={-26} y={-9} width={52} height={18} rx={4} />
                <text textAnchor="middle" y={4}>
                  {formatProbability(quantile/100)}
                </text>
              </g>
            )}
            {data.map((item, player) =>
              item.segments ? (
                <g
                  key={player}
                  className={player === 0 ? s.greenCurve : s.blueCurve}
                >
                  <path d={paths[player]} className={s.curve} />
                  <g
                    transform={`translate(${probe} ${y(atQuantile(item.segments, quantile / 100)!.value)})`}
                  >
                    {player === 0 ? (
                      <circle r={compact ? 4.5 : 6} className={s.point} />
                    ) : (
                      <rect
                        x={-4}
                        y={-4}
                        width={8}
                        height={8}
                        transform="rotate(45)"
                        className={s.point}
                      />
                    )}
                  </g>
                </g>
              ) : null,
            )}
            {heroSegment && (
              <g className={hero!.player === 0 ? s.greenCurve : s.blueCurve}>
                <circle
                  cx={x((heroSegment.x0 + heroSegment.x1) / 2)}
                  cy={y(heroSegment.value)}
                  r={compact ? 5.5 : 9}
                  className={s.heroPoint}
                />
                <title>
                  Hero {hero!.combo}：{metricValue(heroSegment.value, metric)}
                </title>
              </g>
            )}
            <rect
              x={left}
              y={top}
              width={right - left}
              height={bottom - top}
              fill="transparent"
              className={s.hitArea}
              data-range-plot
              aria-hidden="true"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                slider.current?.focus({ preventScroll: true });
                setPinned(true);
                readPointer(e.currentTarget, e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (
                  (!pinned && e.pointerType === "mouse") ||
                  e.currentTarget.hasPointerCapture(e.pointerId)
                )
                  readPointer(e.currentTarget, e.clientX, e.clientY);
              }}
              onPointerUp={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  readPointer(e.currentTarget, e.clientX, e.clientY);
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
            />
          </svg>
        ) : (
          <div className={s.empty}>
            {data.every(
              (item) => !item.incompleteProbability && item.summary.mass > 0,
            )
              ? studyText("rangeWeightsLoadedButPerHand0Is", metric === "equity" ? "权益" : "EV")
              : studyText("noCompleteDistributionAvailableForThisMetric")}
          </div>
        )}
        <figcaption>{studyText("rangePercentileCumulativeProbability")}</figcaption>
      </figure>

      <div className={`${s.inspector} study-chart-inspector`}>
        {expanded && compact && (
          <div className="rl-curve-means">
            <strong>{studyText("rangeMean")}</strong>
            {data.map((d, i) => (
              <div key={i}>
                <b>{d.label}</b>
                <span>
                  {percent(
                    d.incompleteProbability ? null : d.summary.meanEquity,
                  )}
                </span>
                <span>
                  {bb(d.incompleteProbability ? null : d.summary.meanEvBb)}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className={s.inspectionTitle}>
          <label className={s.sliderLabel} htmlFor={`${id}-quantile`}>
            {compact ? studyText("rangePercentile") : studyText("inspectRangePercentile")}{" "}
            <strong>{formatProbability(quantile/100)}</strong>
          </label>
          <button
            type="button"
            aria-pressed={pinned}
            disabled={!hasCurve}
            title={studyText("clickTheChartToPinClickHereAgain")}
            onClick={() => {
              cancelReading();
              if (!pinned) updateQuantile(quantile);
              setPinned(!pinned);
            }}
          >
            {pinned ? studyText("pinned") : studyText("followPointer")}
          </button>
        </div>
        <ScrubSlider
          ref={slider}
          id={`${id}-quantile`}
          className={s.slider}
          min={0}
          max={100}
          step="any"
          value={quantile}
          disabled={!hasCurve}
          aria-valuetext={studyText("value0RangePercentile", formatProbability(quantile/100))}
          aria-describedby={`${id}-inspection-hint`}
          onGrab={() => {
            cancelReading();
            setPinned(true);
          }}
          onValue={setQuantile}
          onKeyDown={(event) => {
            const direction = ["ArrowRight", "ArrowUp"].includes(event.key)
              ? 1
              : ["ArrowLeft", "ArrowDown"].includes(event.key)
                ? -1
                : undefined;
            if (direction) {
              event.preventDefault();
              const now = performance.now();
              if (event.repeat && now - lastRepeat.current < 140) return;
              lastRepeat.current = now;
              setQuantile(
                (value) =>
                  100 *
                  adjacentQuantile(
                    data.map((d) => d.segments),
                    value / 100,
                    direction,
                  ),
              );
            } else if (
              ["Home", "End", "PageUp", "PageDown"].includes(event.key)
            ) {
              event.preventDefault();
              setQuantile((value) =>
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? 100
                    : Math.max(
                        0,
                        Math.min(
                          100,
                          value + (event.key === "PageUp" ? 10 : -10),
                        ),
                      ),
              );
            }
          }}
        />
        <div className={`${s.sliderControls} study-chart-controls`}>
          <button
            type="button"
            aria-label={studyText("previousRangeCombo")}
            disabled={!hasCurve || quantile === 0}
            onClick={() =>
              setQuantile(
                100 *
                  adjacentQuantile(
                    data.map((d) => d.segments),
                    quantile / 100,
                    -1,
                  ),
              )
            }
          >
            {compact ? "←" : studyText("previous")}
          </button>
          <button
            type="button"
            aria-label={studyText("nextRangeCombo")}
            disabled={!hasCurve || quantile === 100}
            onClick={() =>
              setQuantile(
                100 *
                  adjacentQuantile(
                    data.map((d) => d.segments),
                    quantile / 100,
                    1,
                  ),
              )
            }
          >
            {compact ? "→" : studyText("next")}
          </button>
          <button
            type="button"
            aria-label={compact && !expanded ? formatProbability(0) : studyText("leftmost0").replace("0%",formatProbability(0))}
            disabled={!hasCurve}
            onClick={() => setQuantile(0)}
          >
            {compact ? formatProbability(0) : studyText("leftmost0").replace("0%",formatProbability(0))}
          </button>
          <button
            type="button"
            aria-label={compact && !expanded ? formatProbability(1) : studyText("rightmost100").replace("100%",formatProbability(1))}
            disabled={!hasCurve}
            onClick={() => setQuantile(100)}
          >
            {compact ? formatProbability(1) : studyText("rightmost100").replace("100%",formatProbability(1))}
          </button>
        </div>
        <p
          id={`${id}-inspection-hint`}
          className={`${s.hint} study-chart-instructions`}
        >{studyText("hoverToInspectClickToPin")}</p>
        <div
          className={`${s.readouts} study-chart-readouts`}
          aria-live="polite"
          aria-atomic="true"
        >
          {data.map((item, player) => {
            const segment = atQuantile(item.segments, quantile / 100);
            const row = segment
              ? item.rows.find((candidate) => candidate.combo === segment.combo)
              : undefined;
            return (
              <div key={player} className={s.readout} data-side={player}>
                <strong className={s.player}>
                  {!compact && (
                    <i className={player === 0 ? s.green : s.blue} />
                  )}
                  {item.label}
                </strong>
                {segment && row ? (
                  <p>
                    <span
                      className={s.comboValue}
                      data-surface="percentile-hand" aria-label={studyText("value0PercentileHand1", item.label, segment.combo)}
                    >
                      <ComboCards combo={segment.combo} />
                      <b>{metricValue(segment.value, metric)}</b>
                      {onSelectCombo && (
                        <button
                          type="button"
                          aria-label={
                            compact && !expanded ? studyText("locate") : studyText("locateThisCombo")
                          }
                          onClick={() => {
                            onSelectCombo(player === 0 ? 0 : 1, segment.combo);
                            if (compact && expanded) setExpanded(false);
                          }}
                        >
                          {compact ? studyText("locate") : studyText("locateThisCombo")}
                        </button>
                      )}
                    </span>
                    <span className={s.probability}>{studyText("conditionalShare")}{percent(row.conditionalProbability)}
                    </span>
                  </p>
                ) : (
                  <p>{item.reason ?? studyText("comboAndMetricUnknown")}</p>
                )}
              </div>
            );
          })}
        </div>
        {validHero && (
          <p className={`${s.hero} study-chart-hero`}>
            <strong
              className={s.comboValue}
              aria-label={studyText("heroHand0", hero.combo)}
            >{studyText("current2")}<ComboCards combo={hero.combo} />
            </strong>
            （{series[hero.player].label}
            ）：
            {heroSegment
              ? studyText("value0RangePercentile12", metricValue(heroSegment.value, metric), formatProbability(heroSegment.x0), formatProbability(heroSegment.x1))
              : studyText("noPercentileForTheCurrentCombo")}
          </p>
        )}
      </div>
      {!compact && quality !== "target-met" && (
        <p className={s.note}>{studyText("solutionAccuracyIsUnverifiedDoNotUseIt")}</p>
      )}
      {compact && quality !== "target-met" && <p role="note">{studyText("accuracyUnverified")}</p>}
      {!compact && (
        <details className={s.note}>
          <summary>{studyText("howToReadThisChart")}{compact && quality !== "target-met" ? studyText("accuracyUnverified2") : ""}
          </summary>
          <p>{studyText("theXAxisIsCumulativeComboProbabilityIn")}{metric === "equity" ? studyText("equityAgainstTheCurrentOpponentRange") : studyText("evInTheCurrentModel")}{studyText("theRangesAreRankedSeparatelyHandsAtThe")}</p>
        </details>
      )}
    </section>
  );
  return compact && expanded ? (
    <dialog
      ref={dialog}
      className="rl-curve-focus"
      aria-label={studyText("rangeDistributions")}
      onCancel={(e) => {
        e.preventDefault();
        setExpanded(false);
      }}
    >
      {chart}
    </dialog>
  ) : (
    chart
  );
}
