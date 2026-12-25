import { setupLabel } from "../../i18n/study-setup";
import { ScrubSlider } from "../../shared/ScrubSlider";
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
    <section className={s.inspector} aria-label={label + setupLabel("权重与具体组合")}>
      <div className={s.weight} role="group" aria-label={setupLabel("画笔权重")}>
        <span>
          {erasing ? setupLabel("擦除") : brush !== undefined ? setupLabel("拖绘") : setupLabel("画笔权重")}
        </span>
        {stroke ? (
          <span className={s.stroke}>{stroke.visited.size}{setupLabel(" 类 · Esc 取消")}</span>
        ) : (
          <ScrubSlider
            className={s.brushSlider}
            aria-label={label + setupLabel("画笔权重滑块")}
            min={0}
            max={100}
            step={1}
            value={valid && !erasing ? percent : 0}
            onValue={(v) => onValue(String(v))}
          />
        )}
        <input
          aria-label={label + setupLabel("输入权重")}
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
        >{setupLabel("应用到本牌类")}</button>
        <button onClick={() => onApply(hand.combos, 0)}>{setupLabel("清除本牌类")}</button>
      </div>

      <div className={s.hand}>
        <strong>{hand.label}</strong>
        <span className={s.mean} title={setupLabel("原始权重之和除以本类实体组合数")}>{setupLabel("均重 ")}<b>{amount((raw / hand.combos.length) * 100)}%</b>
        </span>
        <span title={setupLabel("公共牌占用的组合也会保留在原始输入中")}>
          {removed ? setupLabel("阻断 ") + removed : setupLabel("可用 ") + hand.combos.length} /{" "}
          {hand.combos.length}
        </span>
        <span>{setupLabel("有效加权 ")}<b>{amount(live, 3)}</b>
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
            dead ? setupLabel("被公共牌阻断，保留输入权重") : setupLabel("未阻断"),
            setupLabel("原始权重 ") + w / 100 + "%",
            target === 0 ? setupLabel("点击清除") : setupLabel("点击赋权 ") + target / 100 + "%",
          ].join(" · ");
          return (
            <button
              key={c}
              aria-label={label + setupLabel("组合 ") + c}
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
              ? setupLabel("点击组合或拖动牌类擦除")
              : brush !== undefined
                ? setupLabel("左键赋权，右键拖动擦除")
                : setupLabel("点击组合赋权或清除")) + setupLabel(" · ⊘ 公牌阻断，保留输入")
          : setupLabel("画笔权重须在 0–100% 内")}
      </div>
    </section>
  );
}

export type GeneratorSettings = {
  shape: RangeShape | "tune" | "fit";
  upper: string;
  lower: string;
  relative?: boolean;
};
const getModes = () => [
  ["linear", setupLabel("线性"), setupLabel("按示例牌力顺序填充，边界牌类按比例分配。")],
  ["polar", setupLabel("极化"), setupLabel("优先分配 25% 给同花 A、K 与连张等，余量按线性顺序填充。")],
  [
    "band",
    setupLabel("裁剪"),
    setupLabel("按示例顺序，截取本席原始加权范围的一段，边界牌类按原花色比例保留。"),
  ],
] as const;
function PercentControl({
  title,
  value,
  onValue,
  fine = false,
  ceiling = 100,
}: {
  title: string;
  value: string;
  onValue: (v: string) => void;
  fine?: boolean;
  ceiling?: number;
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
      <ScrubSlider
        aria-label={title + setupLabel("滑块")}
        min={0}
        max={ceiling}
        step={fine ? 0.01 : 0.25}
        value={Number(value)}
        onValue={(v) => onValue(String(v))}
      />
    </div>
  );
}
export function GeneratorControls({
  studioHint,
  fitCount,
  maximum,
  originalCount,
  label,
  settings,
  onSettings,
  issue,
  onApply,
  onCancel,
  available,
  current,
  generated,
  cropFromPreview,
  cropSourceMass,
}: {
  label: string;
  studioHint?: string;
  fitCount?: number;
  maximum?: number;
  originalCount?: number;
  settings: GeneratorSettings;
  onSettings: (v: GeneratorSettings) => void;
  issue: string;
  onApply: () => void;
  onCancel: () => void;
  available: number;
  current: number;
  generated: number | undefined;
  cropFromPreview?: boolean;
  cropSourceMass?: number;
}) {
  const modes = getModes();
  const { shape, upper, lower } = settings;
  const band = shape === "band";
  const adjusting = shape === "tune" || shape === "fit";
  const center = (current / allCombos.length) * 100;
  const atLimit =
    adjusting && maximum !== undefined && Number(upper) > maximum + 1e-9;
  function nudge(delta: number) {
    const cap = maximum ?? 100;
    const next = Math.max(
      0,
      Math.min(cap, Math.min(cap, Number(upper)) + delta),
    );
    const reset = !delta || Math.abs(next - center) < 1e-9;
    onSettings({
      ...settings,
      relative: true,
      upper: String(reset ? center : next),
    });
  }
  const target = band
    ? studioHint && current > 0
      ? String(center)
      : "15"
    : upper;
  const start = (mode: "fit" | "tune") =>
    onSettings({
      shape: mode,
      relative: band || settings.relative,
      upper: target,
      lower: "0",
    });
  return (
    <section className={s.generator} aria-label={label + setupLabel("范围生成预览")}>
      <div className={s.heading}>
        <strong>{setupLabel("生成预览")}</strong>
        <span>{shape === "fit" ? setupLabel("实验拟合") : setupLabel("模拟范围")}{setupLabel(" · 非 GTO")}</span>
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
                  upper: key === "band" ? "100" : target,
                  relative: key !== "band" && (band || settings.relative),
                });
            }}
          >
            {title}
          </button>
        ))}
        {studioHint && current > 0 && (
          <button aria-pressed={shape === "tune"} onClick={() => start("tune")}>{setupLabel("微调")}</button>
        )}
        {fitCount !== undefined && (
          <button
            aria-pressed={shape === "fit"}
            disabled={!fitCount}
            title={
              fitCount
                ? setupLabel("按同来源的其他位置拟合跟注权重")
                : setupLabel("需匹配同源工作区跟开池预设或 100 bb 多位置范围包，并关闭重分配")
            }
            onClick={() => start("fit")}
          >{setupLabel("拟合")}</button>
        )}
      </div>
      <div className={s.hint}>
        {band && cropFromPreview
          ? cropSourceMass !== undefined
            ? setupLabel("基于未应用的生成预览裁剪 · 加权 ") + amount(cropSourceMass) + setupLabel(" 组")
            : setupLabel("基于未应用的生成预览裁剪")
          : shape === "tune"
          ? setupLabel("先调已有混频，再扩展或收缩牌类。")
          : shape === "fit"
            ? setupLabel("按其他开池位的 ") + fitCount + setupLabel(" 条线拟合，可能增加低频组合。")
            : studioHint && band
              ? current > 0
                ? setupLabel("从当前动作范围裁剪，保留花色和权重比例。")
                : setupLabel("当前动作范围为空，从本席上游到达范围裁剪。")
              : modes.find(([key]) => shape === key)?.[2]}
      </div>
      {band && (
        <PercentControl
          title={setupLabel("排除前段")}
          value={lower}
          onValue={(lower) => onSettings({ ...settings, lower })}
        />
      )}
      <PercentControl
        title={band ? setupLabel("截取至") : setupLabel("目标覆盖率")}
        fine={adjusting}
        ceiling={adjusting ? maximum : 100}
        value={
          settings.relative && Number(upper) >= 0.0001
            ? String(Number(Number(upper).toFixed(4)))
            : upper
        }
        onValue={(upper) => onSettings({ ...settings, relative: false, upper })}
      />
      {adjusting && (
        <div className={s.shortcuts}>
          {[-1, -0.1, 0, 0.1, 1].map((delta) => (
            <button
              key={delta}
              title={delta ? setupLabel("按全牌覆盖率调整（百分点）") : setupLabel("回到当前覆盖率")}
              onClick={() => nudge(delta)}
            >
              {delta === 0 ? setupLabel("当前") : (delta > 0 ? "+" : "") + delta}
            </button>
          ))}
        </div>
      )}
      {!band && !adjusting && (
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
      {generated !== undefined && (
        <div className={s.compare} aria-label={setupLabel("应用前后覆盖率")}>
          <span>{setupLabel("当前覆盖")}</span>
          <span aria-hidden="true" />
          <span>{setupLabel("预览覆盖")}</span>
          <b>{amount((current / allCombos.length) * 100)}%</b>
          <span aria-hidden="true">→</span>
          <strong>{amount((generated / allCombos.length) * 100)}%</strong>
          <div className={s.coverageBar} aria-hidden="true">
            <i style={{ width: (generated / allCombos.length) * 100 + "%" }} />
            <b style={{ left: (current / allCombos.length) * 100 + "%" }} />
          </div>
          <span>{setupLabel("加权 ")}{amount(current)}</span>
          <span aria-hidden="true">→</span>
          <span>{setupLabel("加权 ")}{amount(generated)}</span>
        </div>
      )}
      {issue ? (
        <div role="alert">{issue}</div>
      ) : (
        <div className={s.hint}>
          {adjusting && (
            <div>{setupLabel("有权重组合　")}{originalCount} → {available}{setupLabel(" 组")}</div>
          )}
          {atLimit
            ? setupLabel("目标超过可用上限，将按 ") + amount(maximum) + setupLabel("% 应用。")
            : adjusting
              ? setupLabel("下游超额将同步收缩 · 可撤销")
              : (studioHint ?? (
                  <>{setupLabel("仅替换 ")}{label}{setupLabel(" · 公牌排除后有效 ")}{available}{setupLabel(" 组 · 可撤销")}</>
                ))}
        </div>
      )}
      <div className={s.actions}>
        <button
          className={s.primary}
          disabled={!!issue || !available}
          onClick={onApply}
        >{setupLabel("应用到 ")}{label}
        </button>
        <button onClick={onCancel}>{setupLabel("取消预览")}</button>
      </div>
    </section>
  );
}
