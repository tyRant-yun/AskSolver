import { useRef, useState, type PointerEvent } from "react";
import {
  curveRanks,
  defaultGenerator,
  strengthBands,
  type Generator,
} from "./studio-generator";
import { tr } from "./studio-scene";
import type { DecisionRequest, JointPlan } from "./studio-decision-plan";
import s from "./RangeGenerator.module.css";

type Props = {
  request: DecisionRequest;
  change: (next: DecisionRequest) => void;
};
type Split = JointPlan["current"];
const names = () => ({
  linear: tr("线性", "Linear"),
  polar: tr("极化", "Polar"),
  merged: tr("合并", "Merged"),
  curve: tr("自定义曲线", "Draw curve"),
});

export function GeneratorChoice({ request, change }: Props) {
  const g = request.preferences.generator;
  const shape = request.raise.shape;
  const label = tr("加注形状", "Raising style");
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={g ? "tune-" + g.style : shape}
        onChange={(e) => {
          const style = e.target.value;
          const next = style.startsWith("tune-")
            ? (style.slice(5) as Generator["style"])
            : undefined;
          const generator = next
            ? g
              ? { ...g, style: next }
              : defaultGenerator(next)
            : undefined;
          change({
            ...request,
            raise: {
              ...request.raise,
              shape: next ? shape : (style as typeof shape),
            },
            preferences: { ...request.preferences, generator },
          });
        }}
      >
        <optgroup label={tr("标准", "Standard")}>
          <option value="polar">{tr("极化", "Polar")}</option>
          <option value="linear">{tr("线性", "Linear")}</option>
          {shape === "condensed" && (
            <option value="condensed">{tr("凝聚", "Condensed")}</option>
          )}
        </optgroup>
        <optgroup label={tr("精调", "Tuned")}>
          {Object.entries(names()).map(([k, name]) => (
            <option key={k} value={"tune-" + k}>
              {tr("精调 · ", "Tune · ") + name}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}

const step = 42;
const x = (i: number) => 30 + i * step,
  y = (p: number) => 115 - p;
function measured(split: Split) {
  const slots = curveRanks.map(() => ({ c: 0, r: 0 }));
  for (const { hand, percentile } of strengthBands) {
    const i = curveRanks.findIndex(
      (v, i) =>
        i === curveRanks.length - 1 || percentile < (v + curveRanks[i + 1]) / 2,
    );
    for (const c of hand.combos) {
      slots[i].r += split.raise[c] ?? 0;
      slots[i].c += split.call[c] ?? 0;
    }
  }
  return slots.map(({ r, c }) => (r + c ? (100 * r) / (r + c) : null));
}
function Curve({
  g,
  write,
  split,
}: {
  g: Generator;
  write: (g: Generator) => void;
  split?: Split;
}) {
  const [active, setActive] = useState(1);
  const held = useRef<{ id: number; index: number } | undefined>(undefined);
  const observed = split ? measured(split) : [];
  function set(i: number, value: number) {
    setActive(i);
    write({
      ...g,
      knots: g.knots.map((v, index) =>
        index === i ? Math.round(Math.max(0, Math.min(100, value))) : v,
      ),
    });
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const drag = held.current;
    if (!drag || drag.id !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    set(drag.index, 115 - (140 * (e.clientY - box.top)) / box.height);
  }
  const title = (i: number) => tr("强度前 ", "Top ") + curveRanks[i] + "%";
  return (
    <div className={s.curve}>
      <div className={s.legend}>
        <b>{title(active)}</b>
        <span>
          {tr("意愿", "Input")} {g.knots[active]}%
        </span>
        <strong>
          {tr("区间实际", "Band mix")}{" "}
          {observed[active] == null ? "—" : observed[active]!.toFixed(1) + "%"}
        </strong>
      </div>
      <svg
        viewBox="0 0 340 140"
        role="group"
        aria-label={tr("加注意愿曲线", "Raise propensity")}
        onPointerDown={(e) => {
          if (e.button !== 0 || held.current) return;
          const box = e.currentTarget.getBoundingClientRect();
          const i = Math.min(
            g.knots.length - 1,
            Math.max(
              0,
              Math.round(
                ((340 * (e.clientX - box.left)) / box.width - 30) / step,
              ),
            ),
          );
          e.currentTarget.setPointerCapture(e.pointerId);
          held.current = { id: e.pointerId, index: i };
          move(e);
        }}
        onPointerMove={move}
        onLostPointerCapture={() => {
          held.current = undefined;
        }}
      >
        {[0, 50, 100].map((n) => (
          <g key={n}>
            <line x1="30" x2="324" y1={y(n)} y2={y(n)} />
            <text x="22" y={y(n) + 4} textAnchor="end">
              {n}
            </text>
          </g>
        ))}
        <polyline
          points={g.knots.map((v, i) => [x(i), y(v)].join(",")).join(" ")}
        />
        {observed.map((p, i) =>
          p == null ? null : (
            <g key={i} className={s.actual}>
              {i > 0 && observed[i - 1] != null && (
                <line
                  x1={x(i - 1)}
                  x2={x(i)}
                  y1={y(observed[i - 1]!)}
                  y2={y(p)}
                />
              )}
              <rect x={x(i) - 3} y={y(p) - 3} width="6" height="6" />
            </g>
          ),
        )}
        {curveRanks.map((n, i) => (
          <g key={n}>
            <text x={x(i)} y="135" textAnchor="middle">
              {n}%
            </text>
            <circle
              tabIndex={0}
              role="slider"
              aria-label={title(i)}
              aria-valuenow={g.knots[i]}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-orientation="vertical"
              cx={x(i)}
              cy={y(g.knots[i])}
              r={i === active ? 6 : 5}
              onFocus={() => setActive(i)}
              onKeyDown={(e) => {
                const action: Record<string, number> = {
                  ArrowUp: 1,
                  ArrowRight: 1,
                  ArrowDown: -1,
                  ArrowLeft: -1,
                  PageUp: 10,
                  PageDown: -10,
                };
                if (
                  Object.hasOwn(action, e.key) ||
                  e.key === "Home" ||
                  e.key === "End"
                ) {
                  e.preventDefault();
                  set(
                    i,
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? 100
                        : g.knots[i] + action[e.key],
                  );
                }
              }}
            />
          </g>
        ))}
      </svg>
      <small>
        {tr(
          "横轴按线性牌力的全牌组合百分位分段。拖动圆点或按 ↑ ↓ 调整继续后的加注意愿。方点为各区间实际加注占比，无继续量时留空。",
          "Full-deck rank percentiles, strong to weak. Drag dots or use ↑ ↓ to set the tendency to raise after continuing. Squares show each band’s realized raise share when reached.",
        )}
      </small>
    </div>
  );
}

export function GeneratorControls({
  request,
  change,
  split,
}: Props & { split?: Split }) {
  const g = request.preferences.generator;
  if (!g) return null;
  const write = (generator: Generator) =>
    change({ ...request, preferences: { ...request.preferences, generator } });
  if (
    [
      request.call.overrides,
      request.raise.overrides,
      request.preferences.reactionOverrides,
    ].some((x) => Object.keys(x ?? {}).length)
  )
    return (
      <button
        type="button"
        onClick={() =>
          change({
            ...request,
            call: { ...request.call, overrides: undefined },
            raise: { ...request.raise, overrides: undefined },
            preferences: {
              ...request.preferences,
              reactionOverrides: undefined,
            },
          })
        }
      >
        {tr("本次预览重置旧曲线", "Reset old curves in this preview")}
      </button>
    );
  const slider = (
    k:
      | "mix"
      | "polarization"
      | "speculative"
      | "blockers"
      | "position"
      | "risk",
    title: string,
  ) => (
    <label>
      <span>{title}</span>
      <input
        aria-label={title}
        type="range"
        min={0}
        max={100}
        step={1}
        value={g[k]}
        onChange={(e) => write({ ...g, [k]: Number(e.target.value) })}
      />
      <b>{g[k]}</b>
    </label>
  );
  const adaptive = g.style === "merged" || g.style === "polar";
  const note =
    g.style === "linear"
      ? tr(
          "依次选强牌。边缘混频越低，分界越清晰。",
          "Strongest first. Less mixing makes the cutoff sharper.",
        )
      : g.style === "curve"
        ? tr(
            "总量由目标决定，慢打与锁定优先。需要固定比例时，请在下方锁定。",
            "Totals follow the targets. Slowplay and locks take precedence. Lock a hand below for exact frequencies.",
          )
        : g.opponent === "caller"
          ? tr(
              "对手宽跟，更看重中强牌的价值，减少轻加注。",
              "Against wide calls, favor thinner value and fewer bluff raises.",
            )
          : g.opponent === "overfold"
            ? tr(
                "对手过弃，倾向用阻断牌、投机牌替代一部分中段价值。",
                "Against overfolding, shift some thin value to blockers and speculative hands.",
              )
            : g.style === "polar"
              ? tr(
                  "强牌做价值，中段偏跟注，部分阻断和投机牌参与加注。",
                  "Raise value and some blockers or speculative hands. Keep the middle for calls.",
                )
              : tr(
                  "中强牌也可主动加注，兼顾面对跟注的价值。",
                  "Include medium-strength value hands that can be called by worse.",
                );
  return (
    <section className={s.tuning}>
      <h3>
        {tr("节点精调", "Tune this node")}
        <button type="button" onClick={() => write(defaultGenerator(g.style))}>
          {tr("重置参数", "Reset tuning")}
        </button>
      </h3>
      {adaptive && (
        <label>
          {tr("对手假设", "Opponent assumption")}
          <select
            aria-label={tr("对手假设", "Opponent assumption")}
            value={g.opponent}
            onChange={(e) =>
              write({ ...g, opponent: e.target.value as Generator["opponent"] })
            }
          >
            <option value="neutral">{tr("中性", "Neutral")}</option>
            <option value="caller">{tr("宽跟注", "Wide calls")}</option>
            <option value="overfold">{tr("过度弃牌", "Overfolds")}</option>
          </select>
        </label>
      )}
      {g.style === "curve" && <Curve g={g} write={write} split={split} />}
      <small>{note}</small>
      <div className={s.scales}>
        {slider("mix", tr("边缘混频", "Edge mixing"))}
        {g.style === "polar" &&
          slider("polarization", tr("极化程度", "Polarization"))}
        {adaptive && slider("blockers", tr("强牌阻断", "Blockers"))}
        {g.style !== "linear" &&
          slider("speculative", tr("投机牌", "Speculation"))}
        {g.style !== "linear" && slider("position", tr("位置影响", "Position"))}
        {adaptive && slider("risk", tr("风险偏好", "Risk appetite"))}
      </div>
      <small>
        {tr(
          "滑块为启发式偏好，范围总量不变。",
          "Sliders adjust heuristic preferences at fixed totals.",
        )}
      </small>
    </section>
  );
}
