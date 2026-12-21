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
import { probabilityLabel } from "../play/probability-label";
import {
  distributionSegments,
  summarizeRange,
  adjacentQuantile,
  quantileLabel,
  segmentAtQuantile as atQuantile,
  type DistributionMetric,
  type RangeDistributionSeries,
} from "./range-distribution";
import s from "./RangeDistributionChart.module.css";
import { comboKey } from "./workbench-data";
import type { ChartStreet, ChartStreetOption } from "./chart-street-navigation";

const percent = (value: number | null) =>
  value !== null && Number.isFinite(value) ? probabilityLabel(value) : "未知";
const bb = (value: number | null) =>
  value !== null && Number.isFinite(value)
    ? `${value && Math.abs(value) < 0.005 ? value.toPrecision(2) : value.toFixed(2)} bb`
    : "未知";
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
  compact = false,
  equityOnly = false,
}: {
  series: [RangeDistributionSeries, RangeDistributionSeries];
  hero?: { player: 0 | 1; combo: string };
  quality?: string;
  board: string[];
  streetOptions?: ChartStreetOption[];
  onSelectStreet?: (street: ChartStreet) => void;
  onSelectCombo?: (player: 0 | 1, combo: string) => void;
  rangeWarning?: string;
  compact?: boolean;
  equityOnly?: boolean;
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
  const [quantile, updateQuantile] = useState(50);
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
  function setQuantile(next: Parameters<typeof updateQuantile>[0]) {
    cancelReading();
    setPinned(true);
    updateQuantile(next);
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
      series.map((item) => {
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
          ? "暂无范围数据"
          : incompleteProbability
            ? "条件概率不完整，分布与平均值未知"
            : summary.mass === 0
              ? "当前节点零到达，无可用分布"
              : !segments
                ? `正概率组合的${metric === "equity" ? "权益" : "EV"}不完整，无法绘制此分布`
                : null;
        return { ...item, summary, segments, incompleteProbability, reason };
      }),
    [series, metric],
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
  const probe = x(quantile / 100);
  const captionX = Math.max(left + 25, Math.min(right - 25, probe));
  const validHero = hero && /^(?:[2-9TJQKA][cdhs]){2}$/i.test(hero.combo);
  const heroItem = validHero ? data[hero.player] : undefined;
  const heroSegment = heroItem?.segments?.find(
    (segment) => comboKey(segment.combo) === comboKey(hero!.combo),
  );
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
      ? "翻牌"
      : board.length === 4
        ? "转牌"
        : board.length === 5
          ? "河牌"
          : "街道未知";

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
          {expanded ? "恢复曲线布局" : "放大曲线"}
        </button>
        <div className={s.heading}>
          <p className={s.eyebrow} aria-label="曲线当前街道">
            {street} · 当前固定解节点
          </p>
          <h3 id={`${id}-title`}>双方范围分布</h3>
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
            <span>{metric === "equity" ? "权益 %" : "EV · bb"}</span>
          </div>
        )}
        {compact && (
          <StudyHelp label="读图与快捷键">
            <p>
              横轴按各自范围的条件概率累计，纵轴是
              {metric === "equity" ? "权益" : "EV"}
              。同一分位的两手牌分别与对方范围比较。
            </p>
            <p>
              悬停查看，单击固定分位。滑块获得焦点后，方向键切换组合，Home 和
              End 跳至两端。
            </p>
            <p>圆环标记当前手牌。阶梯越宽，该组合的条件占比越高。</p>
          </StudyHelp>
        )}
        {!equityOnly && (
          <fieldset className={s.switch}>
            <legend className={s.srOnly}>选择分布指标</legend>
            {(["equity", "evBb"] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${id}-metric`}
                  value={value}
                  checked={metric === value}
                  onChange={() => setMetric(value)}
                />
                <span>{value === "equity" ? "权益分布" : "EV 分布"}</span>
              </label>
            ))}
          </fieldset>
        )}
      </div>

      <div
        className={`${s.streets} study-chart-streets`}
        aria-label="曲线公共牌与街道"
      >
        {[
          { label: "翻牌", cards: board.slice(0, 3) },
          { label: "转牌", cards: board.slice(3, 4) },
          { label: "河牌", cards: board.slice(4, 5) },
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
              aria-label={`切换到${label}范围曲线`}
              disabled={!enabled || street === label}
              onClick={() => onSelectStreet?.(value)}
              title={
                street === label
                  ? "当前街道"
                  : enabled
                    ? `读取${label}节点的完整范围与权益`
                    : (target?.reason ?? "当前视图没有可切换的已求解节点")
              }
            >
              <strong>
                {label}
                {street === label ? " · 当前" : ""}
              </strong>
              {shownCards.length ? (
                <Board cards={shownCards} small />
              ) : (
                <span className={s.hint}>
                  {enabled ? "已有节点 · 可切换" : "当前节点未发出"}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className={s.hint}>
        按当前范围的{metric === "equity" ? "权益" : "EV"}
        从低到高排列；最右端是范围内最高值。
      </p>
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
                <dt>平均权益</dt>
                <dd>
                  {percent(
                    item.incompleteProbability ? null : item.summary.meanEquity,
                  )}
                </dd>
              </div>
              <div>
                <dt>平均范围 EV</dt>
                <dd>
                  {bb(
                    item.incompleteProbability ? null : item.summary.meanEvBb,
                  )}
                </dd>
              </div>
              <div>
                <dt>范围组合数</dt>
                <dd>
                  {!item.rows.length
                    ? "未知"
                    : `${item.summary.positiveCombos}${item.incompleteProbability ? "（已知）" : ""}`}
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
            {metric === "equity" ? "权益（%）" : "范围组合 EV（bb）"}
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
              {metric === "equity" ? "权益" : "EV"}的条件概率加权分位阶梯图
            </title>
            <desc id={`${id}-svg-desc`}>
              横轴从弱到强，各方按当前指标独立排序，阶梯宽度为该组合的条件概率占比。
              实线为
              {series[0].label}，虚线为{series[1].label}。
              在图上点击、拖动，或用滑块读取任意分位的两方组合和数值。
            </desc>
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
                      ? `${Math.round(value * 100)}%`
                      : axisLabel(value, maxY - minY)}
                  </text>
                  <text
                    x={x(fraction)}
                    y={height - (compact ? 5 : 12)}
                    textAnchor="middle"
                    className={s.tick}
                  >
                    {fraction * 100}%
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
                  {quantileLabel(quantile)}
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
              ? `双方范围权重已读取；此节点缺少逐手${metric === "equity" ? "权益" : "EV"}，不能绘制该曲线。`
              : "当前指标暂无可绘制的完整范围分布"}
          </div>
        )}
        <figcaption>范围分位（累计概率）</figcaption>
      </figure>

      <div className={`${s.inspector} study-chart-inspector`}>
        {expanded && compact && (
          <div className="rl-curve-means">
            <strong>范围均值</strong>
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
            {compact ? "范围分位" : "查看范围分位"}{" "}
            <strong>{quantileLabel(quantile)}</strong>
          </label>
          <button
            type="button"
            aria-pressed={pinned}
            disabled={!hasCurve}
            title="单击图形固定分位，再次点此按钮可跟随指针"
            onClick={() => {
              cancelReading();
              setPinned(!pinned);
            }}
          >
            {pinned ? "已固定" : "跟随指针"}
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
          aria-valuetext={`${quantileLabel(quantile)} 范围分位`}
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
            aria-label="上一手范围组合"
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
            {compact ? "←" : "← 上一手"}
          </button>
          <button
            type="button"
            aria-label="下一手范围组合"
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
            {compact ? "→" : "下一手 →"}
          </button>
          <button
            type="button"
            aria-label={compact && !expanded ? "0%" : "最左 0%"}
            disabled={!hasCurve}
            onClick={() => setQuantile(0)}
          >
            {compact ? "0%" : "最左 0%"}
          </button>
          <button
            type="button"
            aria-label={compact && !expanded ? "100%" : "最右 100%"}
            disabled={!hasCurve}
            onClick={() => setQuantile(100)}
          >
            {compact ? "100%" : "最右 100%"}
          </button>
        </div>
        <p
          id={`${id}-inspection-hint`}
          className={`${s.hint} study-chart-instructions`}
        >
          悬停查看，单击固定分位。
        </p>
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
                      aria-label={`${item.label} 分位手牌 ${segment.combo}`}
                    >
                      <ComboCards combo={segment.combo} />
                      <b>{metricValue(segment.value, metric)}</b>
                      {onSelectCombo && (
                        <button
                          type="button"
                          aria-label={
                            compact && !expanded ? "定位" : "定位此组合"
                          }
                          onClick={() => {
                            onSelectCombo(player === 0 ? 0 : 1, segment.combo);
                            if (compact && expanded) setExpanded(false);
                          }}
                        >
                          {compact ? "定位" : "定位此组合"}
                        </button>
                      )}
                    </span>
                    <span className={s.probability}>
                      条件占比 {percent(row.conditionalProbability)}
                    </span>
                  </p>
                ) : (
                  <p>{item.reason ?? "组合与指标未知"}</p>
                )}
              </div>
            );
          })}
        </div>
        {validHero && (
          <p className={`${s.hero} study-chart-hero`}>
            <strong
              className={s.comboValue}
              aria-label={`Hero 手牌 ${hero.combo}`}
            >
              当前 <ComboCards combo={hero.combo} />
            </strong>
            （{series[hero.player].label}
            ）：
            {heroSegment
              ? `${metricValue(heroSegment.value, metric)} · 范围分位 ${quantileLabel(heroSegment.x0 * 100)}–${quantileLabel(heroSegment.x1 * 100)}`
              : "当前组合无可用分位。"}
          </p>
        )}
      </div>
      {!compact && quality !== "target-met" && (
        <p className={s.note}>当前解的精度尚未确认，不用于确定判错。</p>
      )}
      {compact && quality !== "target-met" && <p role="note">精度未确认</p>}
      {!compact && (
        <details className={s.note}>
          <summary>
            如何理解这张图
            {compact && quality !== "target-met" ? " · 精度未确认" : ""}
          </summary>
          <p>
            横轴是范围内组合的累计概率，纵轴是
            {metric === "equity" ? "对当前对手范围的权益" : "当前模型内的EV"}
            。两方独立排序，同一分位不表示两手牌互相对战。平均值按当前范围中正权重组合的条件概率加权，范围
            EV 仅描述当前节点。
          </p>
        </details>
      )}
    </section>
  );
  return compact && expanded ? (
    <dialog
      ref={dialog}
      className="rl-curve-focus"
      aria-label="双方范围分布"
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
