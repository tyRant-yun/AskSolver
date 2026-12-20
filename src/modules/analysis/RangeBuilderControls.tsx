import { ComboCards } from "../../shared/ui";
import { type HandClass, type RangeWeights } from "../study/domain";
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
  onValue,
  onApply,
}: {
  label: string;
  weights: RangeWeights;
  hand: HandClass;
  blocked: Set<string>;
  value: string;
  onValue: (v: string) => void;
  onApply: (combos: string[], weight: number) => void;
}) {
  const percent = Number(value);
  const valid = value !== "" && percent >= 0 && percent <= 100;
  const removed = hand.combos.filter((c) => blocked.has(c)).length;
  const live =
    hand.combos.reduce(
      (n, c) => n + (blocked.has(c) ? 0 : (weights[c] ?? 0)),
      0,
    ) / 10000;
  return (
    <section className={s.inspector} aria-label={label + "权重与具体组合"}>
      <label className={s.weight}>
        画笔权重
        <input
          aria-label={label + "输入权重"}
          type="number"
          min={0}
          max={100}
          step="any"
          value={value}
          aria-invalid={!valid}
          onChange={(e) => onValue(e.target.value)}
        />{" "}
        %
      </label>
      <div className={s.shortcuts}>
        {[0, 25, 50, 75, 100].map((p) => (
          <button
            key={p}
            aria-pressed={valid && percent === p}
            onClick={() => onValue(String(p))}
          >
            {p}%
          </button>
        ))}
      </div>
      <div className={s.actions}>
        <button
          className={s.primary}
          disabled={!valid}
          onClick={() => onApply(hand.combos, percent * 100)}
        >
          应用到本牌类
        </button>
        <button onClick={() => onApply(hand.combos, 0)}>清除本牌类</button>
      </div>

      <div className={s.hand}>
        <strong>{hand.label}</strong>
        <span>
          可用 {hand.combos.length - removed} / {hand.combos.length}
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
          const description = [
            dead ? "被公共牌阻断，保留输入权重" : "未阻断",
            "原始权重 " + w / 100 + "%",
            w ? "点击清除" : "点击赋权",
          ].join(" · ");
          return (
            <button
              key={c}
              aria-label={label + "组合 " + c}
              aria-pressed={w > 0}
              data-blocked={dead || undefined}
              aria-description={description}
              title={description}
              disabled={!valid}
              onClick={() => {
                onApply([c], w > 0 ? 0 : percent * 100);
              }}
            >
              <ComboCards combo={c} />
              <span className={s.comboWeight}>
                {dead && <span aria-hidden="true">⊘ </span>}
                {amount(w / 100, 3)}%
              </span>
            </button>
          );
        })}
      </div>
      <div role={valid ? undefined : "alert"} className={s.hint}>
        {valid
          ? "点击组合赋权或清除 · ⊘ 公牌阻断，保留输入"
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
      <div className={s.hint}>{modes.find(([key]) => shape === key)?.[2]}</div>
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
          <div className={s.compare}>
            原始加权组合{" "}
            <strong>
              {amount(current)} → {amount(generated)}
            </strong>
          </div>
          <div className={s.hint}>
            应用后仅替换 {label} 原始范围，公牌排除后有效 {available}{" "}
            组。可撤销。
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
