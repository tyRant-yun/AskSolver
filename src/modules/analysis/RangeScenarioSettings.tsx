import { tableSchema, type TableFormat } from "./preflop-table-context";
import {
  defaultPreset,
  presetSlots,
  presetTargets,
  seatOptions,
} from "./studio-presets";
import { lineSchema, type LineKind } from "./studio-scenario";
import type { Slot } from "./studio-line";
import {
  hasOverrides,
  tr,
  type SceneForm,
  type SceneStep,
} from "./studio-scene";
import styles from "./RangeScenarios.module.css";

const lines: Record<LineKind, [string, string]> = {
  srp: ["SRP · 开池跟注", "SRP · Open / call"],
  "3bp": ["3BP · 跟 3-bet", "3BP · Call 3-bet"],
  "4bp": ["4BP · 跟 4-bet", "4BP · Call 4-bet"],
  limp: ["平跟 · 大盲过牌", "Limp / check"],
  iso: ["隔离加注 · 跟注", "Limp / isolate / call"],
  squeeze: ["挤压 · 冷跟者弃牌", "Squeeze / flatter folds"],
  custom: ["自定义 · 翻后两席", "Custom postflop pair"],
};
export const lineLabel = (line: LineKind) => tr(...lines[line]);
export const tableLabel = (table: TableFormat) =>
  table === "hu"
    ? "HU"
    : table === "6max"
      ? tr("六人桌", "6-max")
      : tr("九人桌", "9-max");

function Numeric({
  title,
  label,
  value,
  set,
  unit = "bb",
}: {
  title: string;
  label?: string;
  value: string;
  set: (v: string) => void;
  unit?: string;
}) {
  return (
    <label className={styles.field}>
      <span>{title}</span>
      <span>
        <input
          aria-label={label ?? title + " " + unit}
          value={value}
          inputMode="decimal"
          maxLength={16}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => set(e.target.value)}
        />
        <small>{unit}</small>
      </span>
    </label>
  );
}
export function RangeScenarioSettings({
  form: f,
  step,
  change,
  apply,
  reset,
  dirty,
  keep,
  onKeep,
}: {
  form: SceneForm;
  step: SceneStep;
  change: (v: SceneForm) => void;
  apply: () => void;
  reset: () => void;
  dirty: boolean;
  keep: boolean;
  onKeep: (b: boolean) => void;
}) {
  const { table, line } = f;
  const base = step.snapshot;
  const optionLine = line === "custom" ? "srp" : line;
  const options = seatOptions(table, optionLine);
  const selected = options.filter((x) => x.first === f.first);
  function select(t: TableFormat, l: LineKind) {
    if (l === "custom") {
      const { first, second } = t === table ? f : defaultPreset(t);
      change({
        table: t,
        line: l,
        first,
        second,
        pot: f.line === "custom" ? f.pot : String(base.potCbb / 100),
        stack: f.line === "custom" ? f.stack : String(base.stackCbb / 100),
      });
      return;
    }
    const p = defaultPreset(t, l);
    if (f.line !== "custom") {
      p.sizes.stack = f.sizes.stack;
      p.slowplay = f.slowplay;
      p.shape = f.shape;
      // Common SRP / 3BP / 4BP paths share the user's positions and sizing.
      if (
        t === table &&
        ["srp", "3bp", "4bp"].includes(f.line) &&
        ["srp", "3bp", "4bp"].includes(l)
      ) {
        p.first = f.first;
        p.second = f.second;
        p.sizes = { ...f.sizes };
        p.targets = { ...f.targets };
      }
    }
    change(p);
  }
  function seat(key: "first" | "second" | "coldCaller", value: string) {
    const candidates = options.filter(
      (p) =>
        p[key] === value &&
        (key === "first" || p.first === f.first) &&
        (key !== "coldCaller" || p.second === f.second),
    );
    const found =
      candidates.find(
        (p) =>
          p.second === f.second &&
          p.coldCaller === (f.line === "custom" ? undefined : f.coldCaller),
      ) ??
      candidates.find((p) => p.second === f.second) ??
      candidates.at(-1);
    if (!found) return;
    if (f.line === "custom")
      change({ ...f, first: found.first, second: found.second });
    else {
      const next = defaultPreset(table, f.line, found);
      const defaults = defaultPreset(table, f.line, f);
      // Keep intentional amounts. New suggested prices follow the new positions.
      for (const k of ["stack", "open", "three", "four"] as const)
        if (f.sizes[k] !== defaults.sizes[k]) next.sizes[k] = f.sizes[k];
      change({
        ...next,
        shape: f.shape,
        slowplay: f.slowplay,
        targets: f.targets,
      });
    }
  }
  const limp = line === "limp" || line === "iso";
  const names: Record<Slot, string> = {
    open: limp ? tr("平跟", "Limp") : tr("开池", "Open"),
    call: tr("跟注", "Call"),
    three: limp
      ? tr("隔离", "Iso")
      : line === "squeeze"
        ? tr("挤压", "Squeeze")
        : "3-bet",
    defend:
      line === "iso" ? tr("跟隔离", "Call iso") : tr("跟 3-bet", "Call 3-bet"),
    four: "4-bet",
    last: tr("跟 4-bet", "Call 4-bet"),
  };
  const rates = f.line !== "custom" ? presetTargets(f, true) : null;
  const labelFirst = limp
    ? tr("平跟者", "Limper")
    : line === "custom"
      ? tr("前位", "Earlier seat")
      : tr("开池者", "Opener");
  const labelSecond =
    line === "custom" ? tr("后位", "Later seat") : tr("应对席", "Responder");
  const fields = f.line === "custom" ? [] : presetSlots[f.line];
  return (
    <>
      {step.fromSnapshot && !dirty && (
        <p className={styles.callout}>
          {tr(
            "载入的是已有范围。可直接调整，或选择场景重新生成。",
            "Loaded pair. Edit it directly or choose a scene to rebuild.",
          )}
        </p>
      )}
      <div className={styles.grid}>
        <label>
          {tr("桌型", "Table")}
          <select
            aria-label={tr("桌型", "Table")}
            value={table}
            onChange={(e) =>
              select(
                tableSchema.parse(e.target.value),
                line === "squeeze" && e.target.value === "hu" ? "srp" : line,
              )
            }
          >
            {tableSchema.options.map((t) => (
              <option key={t} value={t}>
                {tableLabel(t)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr("行动线", "Line")}
          <select
            aria-label={tr("行动线", "Line")}
            value={line}
            onChange={(e) => select(table, lineSchema.parse(e.target.value))}
          >
            {lineSchema.options.map((l) => (
              <option
                key={l}
                value={l}
                disabled={table === "hu" && l === "squeeze"}
              >
                {lineLabel(l)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {labelFirst}
          <select
            aria-label={labelFirst}
            value={f.first}
            onChange={(e) => seat("first", e.target.value)}
          >
            {Array.from(new Set(options.map((p) => p.first))).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          {labelSecond}
          <select
            aria-label={labelSecond}
            value={f.second}
            onChange={(e) => seat("second", e.target.value)}
          >
            {Array.from(new Set(selected.map((p) => p.second))).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {f.line === "squeeze" && (
          <label>
            {tr("冷跟后弃牌", "Cold caller")}
            <select
              value={f.coldCaller}
              onChange={(e) => seat("coldCaller", e.target.value)}
            >
              {selected
                .filter((x) => x.second === f.second)
                .map((x) => (
                  <option key={x.coldCaller}>{x.coldCaller}</option>
                ))}
            </select>
          </label>
        )}
        {f.line === "custom" ? (
          <>
            <Numeric
              title={tr("底池", "Pot")}
              value={f.pot}
              set={(pot) => change({ ...f, pot })}
            />
            <Numeric
              title={tr("有效后手", "Behind")}
              value={f.stack}
              set={(stack) => change({ ...f, stack })}
            />
          </>
        ) : (
          <>
            {(["stack", "open", "three", "four"] as const)
              .filter(
                (k) =>
                  k === "stack" ||
                  k === "open" ||
                  (!limp && (k === "three" || line !== "srp")),
              )
              .map((k) => (
                <Numeric
                  key={k}
                  title={
                    {
                      stack: tr("初始筹码", "Start stack"),
                      open: limp
                        ? tr("隔离到", "Iso to")
                        : tr("开池到", "Open to"),
                      three:
                        line === "squeeze"
                          ? tr("挤压到", "Squeeze to")
                          : tr("3-bet 到", "3-bet to"),
                      four: tr("4-bet 到", "4-bet to"),
                    }[k]
                  }
                  value={f.sizes[k]}
                  set={(v) => change({ ...f, sizes: { ...f.sizes, [k]: v } })}
                />
              ))}
          </>
        )}
      </div>
      {f.line !== "custom" && rates ? (
        <section>
          <div className={styles.row}>
            <strong>{tr("目标频率", "Target rates")}</strong>
            <button
              type="button"
              className={styles.link}
              onClick={() => change({ ...f, targets: {} })}
            >
              {tr("恢复建议", "Reset targets")}
            </button>
          </div>
          <p>
            {tr(
              "以本席到达量为分母。加注填本街总额。",
              "Relative to the acting seat’s reach. Prices are totals.",
            )}
          </p>
          <div className={styles.grid}>
            {fields.map((k) => (
              <Numeric
                key={k}
                title={names[k]}
                unit="%"
                label={
                  names[k] +
                  tr(
                    names[k].includes("bet") ? " 目标 %" : "目标 %",
                    " target %",
                  )
                }
                value={f.targets[k] ?? String(rates[k])}
                set={(value) =>
                  change({ ...f, targets: { ...f.targets, [k]: value } })
                }
              />
            ))}
            <label>
              {tr("加注形态", "Raise style")}
              <select
                value={f.shape}
                onChange={(e) =>
                  change({
                    ...f,
                    shape: e.target.value === "linear" ? "linear" : "polar",
                  })
                }
              >
                <option value="polar">{tr("极化", "Polarized")}</option>
                <option value="linear">{tr("线性", "Linear")}</option>
              </select>
            </label>
            {!limp && (
              <Numeric
                title={tr("强牌慢打下限", "Slowplay floor")}
                unit="%"
                value={f.slowplay}
                set={(slowplay) => change({ ...f, slowplay })}
              />
            )}
          </div>
          <p>
            {limp
              ? tr(
                  "大盲面对平跟，可过牌。",
                  "The big blind can check for free.",
                )
              : tr(
                  "QQ+、AK 继续量中保留跟注的下限。单一目标允许纯动作。",
                  "Minimum call share of continuing QQ+, AK. A single target can stay pure.",
                )}
          </p>
        </section>
      ) : (
        <p>
          {tr(
            "保留双方的最终权重，自行指定位置和金额。不推断翻前行动。",
            "Keep final weights and specify seats and amounts. No action history is inferred.",
          )}
        </p>
      )}
      {hasOverrides(base) > 0 && line !== "custom" && (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={keep}
            onChange={(e) => onKeep(e.target.checked)}
          />
          {tr("保留同席手调", "Keep same-seat overrides")}
        </label>
      )}
      <p>
        {tr(
          "仅无抽水、无前注、等筹码。最终两席进入翻后。暂不支持全下、边池及多人翻后。",
          "No rake or ante. Equal stacks. Two seats reach postflop. No all-ins, side pots or multiway flops.",
        )}
      </p>
      <div className={styles.row + " " + styles.update}>
        <button
          type="button"
          className={styles.mainButton}
          disabled={!dirty}
          onClick={apply}
        >
          {tr("更新双方范围", "Rebuild pair")}
        </button>
        <button type="button" disabled={!dirty} onClick={reset}>
          {tr("还原输入", "Reset edits")}
        </button>
      </div>
    </>
  );
}
