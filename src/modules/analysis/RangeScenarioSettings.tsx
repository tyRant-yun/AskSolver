import { useState } from "react";
import { archiveHint } from "./studio-archive-origin";
import { tableSchema, type TableFormat } from "./preflop-table-context";
import {
  defaultPreset,
  presetSlots,
  presetTargets,
  seatOptions,
} from "./studio-presets";
import type { CostForm } from "./studio-costs";
import { lineSchema, type LineKind } from "./studio-scenario";
import { limpLine, type PresetSlot } from "./studio-presets";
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
  "5bp": ["5BP · 跟 5-bet", "5BP · Call 5-bet"],
  "limp-reraise": [
    "平跟 · 隔离 · 再加注跟注",
    "Limp / isolate / reraise / call",
  ],
  limp: ["平跟 · 大盲过牌", "Limp / check"],
  iso: ["隔离加注 · 跟注", "Limp / isolate / call"],
  squeeze: ["挤压 · 冷跟者弃牌", "Squeeze / flatter folds"],
  custom: ["自定义 · 翻后两席", "Custom postflop pair"],
};
export const lineLabel = (line: LineKind) => tr(...lines[line]);
// Keep the complete history in the scene summary and the control's title.
// The narrow sidebar has about 68 px left after the native select arrow.
function lineChoice(line: LineKind) {
  switch (line) {
    case "srp": return tr("开池跟注", "Open/call");
    case "3bp": return tr("跟 3-bet", "Call 3-bet");
    case "4bp": return tr("跟 4-bet", "Call 4-bet");
    case "5bp": return tr("跟 5-bet", "Call 5-bet");
    case "limp-reraise": return tr("平跟再加注", "Limp raise");
    case "limp": return tr("平跟过牌", "Limp pot");
    case "iso": return tr("隔离跟注", "Iso / call");
    case "squeeze": return tr("挤压跟注", "Squeeze");
    case "custom": return tr("自定义", "Custom");
  }
}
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
function CostSettings({value:c,change}:{value:CostForm;change:(costs:CostForm)=>void}) {
  return <details className={styles.fees} open={c.rake!=="none" || Number(c.ante)>0 || undefined}>
    <summary>{tr("前注与抽水","Ante and rake")}</summary>
    <div className={styles.grid}>
      <Numeric title={tr("每人前注","Ante per player")} value={c.ante} set={ante=>change({...c,ante})}/>
      <label>{tr("抽水方式","Rake")}
        <select aria-label={tr("抽水方式","Rake")} value={c.rake} onChange={e=>{
          const ante=c.ante, threshold=c.rake==="none"?"0":c.threshold;
          change(e.target.value==="percent"?{ante,rake:"percent",rate:"5",cap:"3",threshold}:
            e.target.value==="fixed"?{ante,rake:"fixed",fixed:"0.5",threshold}:{ante,rake:"none"});
        }}>
          <option value="none">{tr("无抽水","None")}</option>
          <option value="percent">{tr("比例封顶","Capped %")}</option>
          <option value="fixed">{tr("固定金额","Fixed")}</option>
        </select>
      </label>
      {c.rake==="percent" && <>
        <Numeric title={tr("抽水比例","Rake rate")} unit="%" value={c.rate} set={rate=>change({...c,rate})}/>
        <Numeric title={tr("抽水封顶","Rake cap")} value={c.cap} set={cap=>change({...c,cap})}/>
      </>}
      {c.rake==="fixed" && <Numeric title={tr("固定抽水","Fixed rake")} value={c.fixed} set={fixed=>change({...c,fixed})}/>}
      {c.rake!=="none" && <Numeric title={tr("起收底池","Pot threshold")} value={c.threshold} set={threshold=>change({...c,threshold})}/>}
    </div>
    <p>{tr("每人等额前注，加到总额不含前注。见翻牌并达到门槛才收取一次，向下取整至 0.01 bb。自动目标随净池赔率调整，保留手填值。",
      "Equal antes are separate from raise-to amounts. Collect once at or above the threshold after a flop, rounded down to 0.01 bb. Net pot odds adjust suggested rates only.")}</p>
  </details>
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
  acceptProjection,
}: {
  form: SceneForm;
  step: SceneStep;
  change: (v: SceneForm) => void;
  apply: () => void;
  reset: () => void;
  dirty: boolean;
  keep: boolean;
  onKeep: (b: boolean) => void;
  acceptProjection: boolean;
}) {
  const { table, line } = f;
  const [clearFor,confirm] = useState<SceneForm>();
  const changedNodes=(["call","defend","last"] as const).filter(node=>
    step.form.line!=="custom" && (
      step.form.locks?.[node] && (f.line==="custom" || !f.locks?.[node]) ||
      step.form.styles?.[node] && (f.line==="custom" || !f.styles?.[node])
    ));
  const discarding=dirty&&changedNodes.length>0;
  const base = step.snapshot;
  const origin = line === "custom" && archiveHint(base.source.label);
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
      p.stagedSlowplay = f.stagedSlowplay;
      p.costs = f.costs;
      p.shape = f.shape;
      // Common raised paths share the user's positions and sizing.
      if (
        t === table &&
        ["srp", "3bp", "4bp", "5bp"].includes(f.line) &&
        ["srp", "3bp", "4bp", "5bp"].includes(l)
      ) {
        p.first = f.first;
        p.second = f.second;
        p.sizes = { ...p.sizes, ...f.sizes };
        if (l !== "5bp") delete p.sizes.five;
        p.targets = { ...f.targets };
        if (f.styles)
          p.styles = {
            ...(l === "5bp" && f.styles.last && { last: f.styles.last }),
            ...(f.styles.call && { call: f.styles.call }),
            ...(l !== "srp" && f.styles.defend && { defend: f.styles.defend }),
          };
        if (f.locks)
          p.locks = {
            ...(l === "5bp" && f.locks.last && { last: f.locks.last }),
            ...(f.locks.call && { call: f.locks.call }),
            ...(l !== "srp" && f.locks.defend && { defend: f.locks.defend }),
          };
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
      if (f.sizes.five && f.sizes.five !== defaults.sizes.five)
        next.sizes.five = f.sizes.five;
      change({
        ...next,
        shape: f.shape,
        slowplay: f.slowplay,
        stagedSlowplay: f.stagedSlowplay,
        costs: f.costs,
        targets: f.targets,
      });
    }
  }
  const limp = limpLine(line);
  const names: Record<PresetSlot, string> = {
    open: limp ? tr("平跟", "Limp") : tr("开池", "Open"),
    call: tr("跟注", "Call"),
    three: limp
      ? tr("隔离", "Iso")
      : line === "squeeze"
        ? tr("挤压", "Squeeze")
        : "3-bet",
    defend: limp ? tr("跟隔离", "Call iso") : tr("跟 3-bet", "Call 3-bet"),
    four: limp ? tr("平跟再加注", "Limp raise") : "4-bet",
    last: limp ? tr("跟再加注", "Call reraise") : tr("跟 4-bet", "Call 4-bet"),
    five: "5-bet",
    finish: tr("跟 5-bet", "Call 5-bet"),
  };
  let rates = null;
  let missingPrice = false;
  if(f.line!=="custom"){
    try { rates=presetTargets(f,true); }
    catch {
      // Keep the controls mounted while an amount is being typed.
      missingPrice=true;
      rates=presetTargets({...f,costs:undefined},true);
    }
  }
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
      {origin && (
        <p role="note" title={base.source.label}>
          <strong>{tr("档案来源", "Archive source")} · {origin.digest.slice(0, 10)} / {origin.path}</strong>
          <br />
          {tr(
            "原翻前位置未知。仅沿用翻后 OOP / IP，下面的桌型与位置用于新输入。",
            "Original preflop seats unknown. Only postflop OOP / IP carry over. The table and seats below apply to your new input.",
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
            title={lineLabel(line)}
            value={line}
            onChange={(e) => select(table, lineSchema.parse(e.target.value))}
          >
            {lineSchema.options.map((l) => (
              <option
                key={l}
                value={l}
                disabled={(table === "hu" && l === "squeeze") || (l==="custom" && !!step.plan?.costs && !acceptProjection)}
              >
                {lineChoice(l)}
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
            {(["stack", "open", "three", "four", "five"] as const)
              .filter(
                (k) =>
                  k === "stack" ||
                  k === "open" ||
                  (k === "three" && (!limp || line === "limp-reraise")) ||
                  (k === "four" && !limp && line !== "srp") ||
                  (k === "five" && line === "5bp"),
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
                        line === "limp-reraise"
                          ? tr("再加到", "Reraise to")
                          : line === "squeeze"
                            ? tr("挤压到", "Squeeze to")
                            : tr("3-bet 到", "3-bet to"),
                      four: tr("4-bet 到", "4-bet to"),
                      five: tr("5-bet 到", "5-bet to"),
                    }[k]
                  }
                  value={f.sizes[k] ?? ""}
                  set={(v) => change({ ...f, sizes: { ...f.sizes, [k]: v } })}
                />
              ))}
          </>
        )}
      </div>
      {f.line !== "custom" && <CostSettings value={f.costs??{ante:"0",rake:"none"}} change={costs=>change({...f,costs})}/>}
      {missingPrice && <p className={styles.error}>{tr("请补全费用和金额。暂不显示自动目标。","Complete the fees and sizes to see suggested rates.")}</p>}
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
                value={f.targets[k] ?? (missingPrice?"":String(rates[k]))}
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
            {(!limp || line === "limp-reraise") && (
              <>
                <label>
                  <input type="checkbox" checked={!!f.stagedSlowplay}
                    onChange={e=>change({...f,stagedSlowplay:e.target.checked?true:undefined,
                      slowplay:e.target.checked?"5":f.slowplay})} />
                  {tr("分节点慢打下限 · 面对开池 5%、3-bet 12%、4-bet 18%（启发式）",
                    "Slowplay floors vs open 5%, 3-bet 12%, 4-bet 18% (heuristic)")}
                </label>
                {!f.stagedSlowplay && <Numeric
                  title={tr("强牌慢打下限", "Slowplay floor")}
                  unit="%"
                  value={f.slowplay}
                  set={(slowplay) => change({ ...f, slowplay })}
                />}
              </>
            )}
          </div>
          {Object.keys(f.styles??{}).length>0 && <div className={styles.callout}>
            <p>{tr("上方形态与慢打仅影响未单独精调的节点。","Style and slowplay apply to nodes without their own settings.")}</p>
            <button type="button" className={styles.link} onClick={()=>change({...f,styles:undefined})}>
              {tr("恢复统一形态与慢打", "Use shared settings")}
            </button>
          </div>}
          <p>
            {line === "limp"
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
          "等筹码，仅两席进入翻后。暂不支持大盲前注、全下、边池及多人翻后。",
          "Equal stacks. Two players see the flop. No big blind ante, all-ins, side pots or multiway flops.",
        )}
      </p>
      <div className={styles.update}>
        {discarding && (
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={clearFor === f}
              onChange={(e) => confirm(e.target.checked ? f : undefined)}
            />
            {tr("清除原节点不再适用的锁定或精调 · ", "Clear unavailable locks or tuning · ")}
            {changedNodes.map((n) => n === "call"
              ? tr("面对开池", "vs open")
              : n === "last"
                ? tr("面对 4-bet", "vs 4-bet")
                : tr("原加注者回应", "opener response")
            ).join(" / ")}
          </label>
        )}
        <div className={styles.row}>
          <button
            type="button"
            className={styles.mainButton}
            disabled={!dirty || (discarding && clearFor !== f)}
            onClick={apply}
          >
            {tr("更新双方范围", "Rebuild pair")}
          </button>
          <button type="button" disabled={!dirty} onClick={reset}>
            {tr("还原输入", "Reset edits")}
          </button>
        </div>
      </div>
    </>
  );
}
