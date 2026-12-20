import { ComboCards } from "../../shared/ui";
import { allCombos, type HandClass, type RangeWeights } from "../study/domain";
import type { BrushPreview } from "./RangeBuilderMatrix";
import { type RangeShape } from "./range-builder-model";
import s from "./RangeInput.module.css";

export function amount(value: number, digits = 2) {
  if (value > 0 && value < 10 ** -digits) return "<" + 10 ** -digits;
  return String(Number(value.toFixed(digits)));
}

export function BrushControls({
  label,
  weights,
  hand,
  blocked,
  value,
  brush,
  stroke,
  onValue,
  onApply,
}: {
  label: string;
  weights: RangeWeights;
  hand: HandClass;
  blocked: Set<string>;
  value: string;
  brush?: number;
  stroke?: BrushPreview;
  onValue: (v: string) => void;
  onApply: (combos: string[], weight: number) => void;
}) {
  const percent = Number(value);
  const valid = value !== "" && percent >= 0 && percent <= 100;
  const removed = hand.combos.filter((c) => blocked.has(c)).length;
  const raw =
    hand.combos.reduce((sum, c) => sum + (weights[c] ?? 0), 0) / 10000;
  const erasing = (stroke?.weight ?? brush) === 0;
  const live =
    hand.combos.reduce(
      (n, c) => n + (blocked.has(c) ? 0 : (weights[c] ?? 0)),
      0,
    ) / 10000;
  return (
    <section className={s.inspector} aria-label={label + "权重与具体组合"}>
      <div className={s.weight} role="group" aria-label="画笔权重">
        <span>
          {erasing ? "擦除" : brush !== undefined ? "拖绘" : "画笔权重"}
        </span>
        {stroke ? (
          <span className={s.stroke}>{stroke.visited.size} 类 · Esc 取消</span>
        ) : (
          <input
            type="range"
            className={s.brushSlider}
            style={
              {
                "--level": (valid && !erasing ? percent : 0) + "%",
              } as React.CSSProperties
            }
            aria-label={label + "画笔权重滑块"}
            min={0}
            max={100}
            step={1}
            value={valid && !erasing ? percent : 0}
            onChange={(e) => onValue(e.target.value)}
          />
        )}
        <input
          aria-label={label + "输入权重"}
          type="number"
          min={0}
          max={100}
          step="any"
          value={erasing ? "0" : value}
          aria-invalid={!valid}
          onChange={(e) => onValue(e.target.value)}
        />{" "}
        %
      </div>
      <div className={s.shortcuts}>
        {[0, 25, 50, 75, 100].map((p) => (
          <button
            key={p}
            aria-pressed={erasing ? p === 0 : valid && percent === p}
            onClick={() => onValue(String(p))}
          >
            {p}%
          </button>
        ))}
      </div>
      <div className={s.actions}>
        <button
          className={s.primary}
          disabled={!valid || erasing}
          onClick={() => onApply(hand.combos, percent * 100)}
        >
          应用到本牌类
        </button>
        <button onClick={() => onApply(hand.combos, 0)}>清除本牌类</button>
      </div>

      <div className={s.hand}>
        <strong>{hand.label}</strong>
        <span className={s.mean} title="原始权重之和除以本类实体组合数">
          均重 <b>{amount((raw / hand.combos.length) * 100)}%</b>
        </span>
        <span title="公共牌占用的组合也会保留在原始输入中">
          {removed ? "阻断 " + removed : "可用 " + hand.combos.length} /{" "}
          {hand.combos.length}
        </span>
        <span>
          有效加权 <b>{amount(live, 3)}</b>
        </span>
      </div>
      <div
        className={s.combos}
        data-combo-columns={
          hand.combos.length === 12 ? 4 : hand.combos.length === 6 ? 3 : 2
        }
      >
        {hand.combos.map((c) => {
          const w = weights[c] ?? 0;
          const dead = blocked.has(c);
          const target = brush ?? (w > 0 ? 0 : percent * 100);
          const description = [
            dead ? "被公共牌阻断，保留输入权重" : "未阻断",
            "原始权重 " + w / 100 + "%",
            target === 0 ? "点击清除" : "点击赋权 " + target / 100 + "%",
          ].join(" · ");
          return (
            <button
              key={c}
              aria-label={label + "组合 " + c}
              aria-pressed={w > 0}
              data-blocked={dead || undefined}
              aria-description={description}
              title={description}
              disabled={!valid && brush === undefined}
              onClick={() => {
                onApply([c], target);
              }}
            >
              <ComboCards combo={c} />
              <span className={s.comboWeight}>{amount(w / 100, 3)}%</span>
              {dead && (
                <span aria-hidden="true" className={s.block}>
                  ⊘
                </span>
              )}
              {w > 0 && (
                <i aria-hidden="true" style={{ width: w / 100 + "%" }} />
              )}
            </button>
          );
        })}
      </div>
      <div role={valid ? undefined : "alert"} className={s.hint}>
        {valid
          ? (erasing
              ? "点击组合或拖动牌类擦除"
              : brush !== undefined
                ? "左键赋权，右键拖动擦除"
                : "点击组合赋权或清除") + " · ⊘ 公牌阻断，保留输入"
          : "画笔权重须在 0–100% 内"}
      </div>
    </section>
  );
}

export type GeneratorSettings = {
  shape: RangeShape;
  upper: string;
  lower: string;
};
const modes = [
  ["linear", "线性", "按示例牌力顺序填充，边界牌类按比例分配。"],
  ["polar", "极化", "优先分配 25% 给同花 A、K 与连张等，余量按线性顺序填充。"],
  [
    "band",
    "裁剪",
    "按示例顺序，截取本席原始加权范围的一段，边界牌类按原花色比例保留。",
  ],
] as const;
function PercentControl({
  title,
  value,
  onValue,
}: {
  title: string;
  value: string;
  onValue: (v: string) => void;
}) {
  return (
    <div className={s.percent}>
      <label className={s.weight}>
        {title}
        <input
          type="number"
          min={0}
          max={100}
          step="any"
          value={value}
          onChange={(e) => onValue(e.target.value)}
        />{" "}
        %
      </label>
      <input
        aria-label={title + "滑块"}
        style={{ "--level": (Number(value) || 0) + "%" } as React.CSSProperties}
        type="range"
        min={0}
        max={100}
        step={0.25}
        value={Number(value)}
        onChange={(e) => onValue(e.target.value)}
      />
    </div>
  );
}
export function GeneratorControls({
  studioHint,
  label,
  settings,
  onSettings,
  issue,
  onApply,
  onCancel,
  available,
  current,
  generated,
}: {
  label: string;
  studioHint?: string;
  settings: GeneratorSettings;
  onSettings: (v: GeneratorSettings) => void;
  issue: string;
  onApply: () => void;
  onCancel: () => void;
  available: number;
  current: number;
  generated: number;
}) {
  const { shape, upper, lower } = settings;
  const band = shape === "band";
  return (
    <section className={s.generator} aria-label={label + "范围生成预览"}>
      <div className={s.heading}>
        <strong>生成预览</strong>
        <span>模拟范围 · 非 GTO</span>
      </div>
      <div className={s.shortcuts}>
        {modes.map(([key, title]) => (
          <button
            key={key}
            aria-pressed={shape === key}
            onClick={() => {
              if (key !== shape)
                onSettings({
                  shape: key,
                  lower: "0",
                  upper: key === "band" ? "50" : band ? "15" : upper,
                });
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <div className={s.hint}>
        {studioHint && band
          ? "按示例牌力顺序截取本席上游到达范围的一段，保留花色比例。"
          : modes.find(([key]) => shape === key)?.[2]}
      </div>
      {band && (
        <PercentControl
          title="排除前段"
          value={lower}
          onValue={(lower) => onSettings({ ...settings, lower })}
        />
      )}
      <PercentControl
        title={band ? "截取至" : "目标覆盖率"}
        value={upper}
        onValue={(upper) => onSettings({ ...settings, upper })}
      />
      {!band && (
        <div className={s.shortcuts}>
          {[3, 8, 15, 25, 50, 100].map((p) => (
            <button
              key={p}
              aria-pressed={Number(upper) === p}
              onClick={() => onSettings({ ...settings, upper: String(p) })}
            >
              {p}%
            </button>
          ))}
        </div>
      )}
      {issue ? (
        <div role="alert">{issue}</div>
      ) : (
        <>
          <div className={s.compare} aria-label="应用前后覆盖率">
            <span>当前覆盖</span>
            <span aria-hidden="true" />
            <span>预览覆盖</span>
            <b>{amount((current / allCombos.length) * 100)}%</b>
            <span aria-hidden="true">→</span>
            <strong>{amount((generated / allCombos.length) * 100)}%</strong>
            <div className={s.coverageBar} aria-hidden="true">
              <i
                style={{ width: (generated / allCombos.length) * 100 + "%" }}
              />
              <b style={{ left: (current / allCombos.length) * 100 + "%" }} />
            </div>
            <span>加权 {amount(current)}</span>
            <span aria-hidden="true">→</span>
            <span>加权 {amount(generated)}</span>
          </div>
          <div className={s.hint}>
            {studioHint ?? (
              <>
                仅替换 {label} · 公牌排除后有效 {available} 组 · 可撤销
              </>
            )}
          </div>
        </>
      )}
      <div className={s.actions}>
        <button
          className={s.primary}
          disabled={!!issue || !available}
          onClick={onApply}
        >
          应用到 {label}
        </button>
        <button onClick={onCancel}>取消预览</button>
      </div>
    </section>
  );
}
