import { percentageWeight } from "./range-text";
import { isSetupEnglish, setupLabel } from "../../i18n/study-setup";
import { ScrubSlider } from "../../shared/ScrubSlider";
import { ComboCards } from "../../shared/ui";
import { allCombos, type HandClass, type RangeWeights } from "../study/domain";
import { basisMass, isFrontHand, condensedFront, slowplayFor, profileEntries, slowplayReserve, type ProfileContext, type ProfileOverrides, type ProfileShape, type ReactionBasis, type ReactionShape, type ReactionSplit, type TargetBasis } from "./range-studio-profile";
import type { BrushPreview } from "./RangeBuilderMatrix";
import { type RangeShape } from "./range-builder-model";
import s from "./RangeInput.module.css";
import { allocateStudioReaction, studioReactionCurves, type ReactionOverrides } from "./studio-profile-settings";
import { condensedBudget, backFromTotal, totalPercent, frontLabels, type CondensedSource } from "./studio-condensed";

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
          onClick={() => onApply(hand.combos, percentageWeight(percent))}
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
          const target = brush ?? (w > 0 || !valid ? 0 : percentageWeight(percent));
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
  frontPct?: number;
  frontByHand?: Record<string, number>;
  backCombos?: number;
  backInput?: string;
  shape: RangeShape | "tune" | "fit" | "condensed" | "reaction";
  upper: string;
  lower: string;
  relative?: boolean;
  basis?: TargetBasis;
  overrides?: ProfileOverrides;
  reactionShape?: ReactionShape;
  reactionBasis?: ReactionBasis;
  premiumSlowplay?: number;
  individualSlowplay?: Record<string, number>;
  reactionView?: "call" | "raise";
  reactionOverrides?: ReactionOverrides;
  continuing?: boolean;
};
type ProfileControls = CondensedSource & { context?: ProfileContext; parentMass: number; selected: HandClass; preview?: RangeWeights };
const tr = (zh: string, en: string) => isSetupEnglish() ? en : zh;
const getModes = () => [
  ["linear", setupLabel("线性"), tr("按牌力曲线逐手增加频率", "Increase frequencies along hand strength curves")],
  ["polar", setupLabel("极化"), tr("兼顾强牌与阻断牌候选", "Mix strong hands with blocker candidates")],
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
  canReact,
  reactionSource,
  combinedPreview,
  reaction,
  linked,
  profile,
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
  canReact?: boolean;
  reactionSource?: RangeWeights;
  combinedPreview?: boolean;
  reaction?: ReactionSplit;
  linked?: ReactionSplit;
  profile?: ProfileControls;
}) {
  const originalModes = getModes();
  const cropMode = canReact ? ["reaction", tr("裁剪", "Clip"), tr("从继续范围分拆反击和跟注", "Split the continuing range into reaction and call")] as const : profile ? ["band",tr("裁剪","Clip"),originalModes[2][2]] as const : originalModes[2];
  const modes = profile ? [originalModes[0], originalModes[1], ["condensed", tr("凝聚防守", "Condensed"), tr("偏向中部跟注候选；遵守上游与兄弟动作容量", "Middle calling candidates; respects parent and sibling capacity")] as const, cropMode] : originalModes;
  const { shape, upper, lower } = settings;
  const band = shape === "band";
  const reacting = shape === "reaction";
  const cropping = band || reacting;
  const adjusting = shape === "tune" || shape === "fit";
  const continuous = !!profile && !cropping && !adjusting;
  const parameterized = continuous || reacting;
  const reactionShape = settings.reactionShape ?? "polar";
  const reactionBasis = settings.reactionBasis ?? "source";
  const slowplay = settings.premiumSlowplay ?? slowplayFor(profile?.context);
  const reactionView = settings.reactionView ?? "call";
  const front = condensedFront(settings, profile?.context);
  const frozenMass = cropSourceMass ?? 0;
  const reactionDenom = reactionBasis === "source" ? frozenMass : 1326;
  let reactionMax=0;
  let reactionCurve: {score:number;width:number}|undefined;
  if(reacting&&profile?.context&&reactionSource&&frozenMass>0) {
    try {
      reactionCurve=studioReactionCurves(profile.context,reactionShape,settings.reactionOverrides)[profile.selected.label];
      reactionMax=allocateStudioReaction({source:reactionSource,context:profile.context,shape:reactionShape,basis:reactionBasis,percent:0,premiumSlowplayPct:slowplay,reactionOverrides:settings.reactionOverrides,individualSlowplay:settings.individualSlowplay}).maximumRaise;
    } catch { /* Invalid inputs remain explicit in the preview alert. */ }
  }
  const reactionCeiling = reactionDenom > 0 ? reactionMax/reactionDenom*100 : 0;
  const basis = settings.basis ?? "deck";
  const denom = profile ? basisMass(basis, profile.parentMass) : 1326;
  const currentBudget = (frontPct: number, frontByHand?: Record<string,number>) => {
    if (!profile) return;
    try { return condensedBudget(profile, {frontPct, frontByHand}); }
    catch { return; } // The preview reports invalid source data and disables Apply.
  };
  const budget = front === undefined ? undefined : currentBudget(front, settings.frontByHand);
  const back = settings.backCombos ?? (budget && backFromTotal(Number(upper) * denom / 100, budget));
  const maximumMass = budget?.maximum ?? (settings.continuing&&canReact ? profile?.parentMass??0 : (maximum??100)*1326/100);
  const maxTarget = denom > 0 ? Math.min(100, maximumMass * 100 / denom) : 0;
  function moveEnd(frontPct: number, frontByHand?: Record<string,number>, input?: string) {
    const next = currentBudget(frontPct, frontByHand);
    if (!next) return;
    const amount = input !== undefined ? Number(input) : Math.max(0, back ?? 0);
    onSettings({...settings, frontPct, frontByHand, backCombos:amount, backInput:input,
      relative:true, upper:input === "" ? "" : String(totalPercent(amount,next,denom))});
  }
  const entry = continuous && profile ? profileEntries(shape as ProfileShape, profile.context, settings.overrides).find(p => p.hand.label === profile.selected.label) : undefined;
  const selectedHand=profile?.selected;
  function changeReactionCurve(key:"score"|"width",value:number) {
    if(!selectedHand||!reactionCurve||!Number.isFinite(value)||value<(key==="score"?-200:.05)||value>(key==="score"?200:20))return;
    onSettings({...settings,reactionOverrides:{...settings.reactionOverrides,[selectedHand.label]:{score:reactionCurve.score,width:reactionCurve.width,[key]:value}}});
  }
  const sourceHandMass = profile?.selected.combos.reduce((sum,c)=>sum+(reactionSource?.[c]??0),0) ?? 0;
  const raisedHandMass = profile?.selected.combos.reduce((sum,c)=>sum+(reaction?.raise[c]??0),0) ?? 0;
  function setReactionBasis(next: ReactionBasis) {
    if (next === reactionBasis) return;
    const nextDenom = next === "source" ? frozenMass : 1326;
    onSettings({...settings,reactionBasis:next,upper: nextDenom>0 ? String(Number(upper)*reactionDenom/nextDenom) : upper});
  }
  function adjustSlowplay(next: number) {
    if(Number.isFinite(next)&&next>=0&&next<=100) onSettings({...settings,premiumSlowplay:next});
  }
  const selectedMass = profile?.selected.combos.reduce((sum, c) => sum + (profile.preview?.[c] ?? 0), 0) ?? 0;
  const parentHandMass = profile?.selected.combos.reduce((sum, c) => sum + (profile.parent[c] ?? 0), 0) ?? 0;
  function setBasis(next: TargetBasis) {
    if (!profile || next === basis) return;
    const nextDenom = basisMass(next, profile.parentMass);
    const value = Number(upper);
    onSettings({ ...settings, basis: next, backCombos:back, upper: nextDenom > 0 && Number.isFinite(value) ? String(value * denom / nextDenom) : upper });
  }
  function override(key: "onset" | "width", value: number) {
    if (!entry || !Number.isFinite(value) || value < (key === "width" ? 0.05 : 0) || value > 200) return;
    onSettings({ ...settings, overrides: { ...settings.overrides, [entry.hand.label]: { onset: entry.onset, width: entry.width, [key]: value } } });
  }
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
  const target = cropping
    ? studioHint && current > 0
      ? String(center)
      : "15"
    : upper;
  const start = (mode: "fit" | "tune") =>
    onSettings({
      shape: mode,
      relative: cropping || settings.relative,
      upper: continuous && basis === "parent" ? String(Number(target) * denom / 1326) : target,
      lower: "0",
    });
  return (
    <section className={s.generator} data-profile={parameterized ? "continuous" : undefined} data-condensed={budget ? "fixed" : undefined} data-reaction={reacting||undefined} aria-label={label + setupLabel("范围生成预览")}>
      <div className={s.heading}>
        <strong>{setupLabel("生成预览")}</strong>
        <span>{shape === "fit" ? setupLabel("实验拟合") : profile ? tr("启发式","Heuristic") : setupLabel("模拟范围")}{setupLabel(" · 非 GTO")}</span>
      </div>
      <div className={s.shortcuts}>
        {modes.map(([key, title]) => (
          <button
            key={key}
            aria-pressed={shape === key || (key === "reaction" && band)}
            aria-label={title}
            title={modes.find(m=>m[0]===key)?.[2]}
            onClick={() => {
              if (key === "reaction" && band) { onSettings({...settings,shape:"reaction",upper:"0",lower:"0"}); return; }
              if (key !== shape)
                onSettings({
                  shape: key,
                  lower: "0",
                  upper: key === "band" ? "100" : key === "reaction" ? "0" : target,
                  relative: key !== "band" && key !== "reaction" && (cropping || settings.relative),
                  basis: key === "band" || key === "reaction" ? undefined : continuous ? basis : "deck",
                  reactionBasis: key === "reaction" ? "source" : undefined,
                  reactionView: key === "reaction" ? "call" : undefined,
                  continuing: continuous && (key === "linear" || key === "polar" || key === "condensed") ? settings.continuing : undefined,
                  premiumSlowplay: key === "reaction" ? slowplayFor(profile?.context) : undefined,
                });
            }}
          >
            {profile && isSetupEnglish() && key === "polar" ? "Polar" : profile && isSetupEnglish() && key === "condensed" ? "Call bias" : title}
          </button>
        ))}
        {profile && current > 0 && (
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
      {canReact && cropping && !combinedPreview && <div className={s.shortcuts+" "+s.reactionMode} role="group" aria-label={tr("裁剪方式", "Clip mode")}>
        <button aria-pressed={reacting} onClick={()=>{if(!reacting) onSettings({...settings,shape:"reaction",upper:"0",lower:"0"});}}>{tr("反击降频", "Reaction split")}</button>
        <button aria-pressed={band} onClick={()=>{if(!band) onSettings({...settings,shape:"band",upper:"100",lower:"0"});}}>{tr("严格区间", "Strict interval")}</button>
      </div>}
      <div className={s.hint} data-profile-note={parameterized ? "true" : undefined}>
        {reacting ? tr(cropFromPreview ? "未应用继续范围" : "固定已应用继续范围",cropFromPreview ? "Unapplied continuing range" : "Frozen applied continuing range") + " · " + amount(frozenMass) + tr(" 组；只拆分跟注与反击", " combos; split call and reaction only")
          : band && cropFromPreview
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
              : linked && "method" in linked && linked.method === "studio-generator/1"
                ? tr("沿用节点精调，仅改总量。请到联合编辑切换形态。","Keeps this node’s tuning. Change the total here or the shape in Joint edit.")
              : budget ? tr("启发式 · 前段按来源固定，改总量只调后段", "Heuristic · premiums fixed to reach, total changes tail")
              : linked ? tr("自动跟注与反击按目标联合分配", "Call and raise targets allocated together")
              : continuous && !profile?.context ? tr("全牌模板 · 未假设位置或行动线", "Full deck · no assumed position or action line")
              : continuous ? tr("逐手混频 · 启发式", "Mixed frequencies · heuristic") : modes.find(([key]) => shape === key)?.[2]}
      </div>
      {front !== undefined && budget && (
        <div className={s.reactionSetup}>
          <label className={s.reactionSlowplay}>
            {tr("前段保留 · 占来源", "Premium · % of reach")}
            <input type="number" min={0} max={100} step="any" value={front}
              aria-label={tr("前段保留", "Premium share")}
              onChange={event => {
                const value = event.target.valueAsNumber;
                if (Number.isFinite(value) && value >= 0 && value <= 100)
                  moveEnd(value, settings.frontByHand);
              }} />%
          </label>
          <label className={s.reactionSlowplay}>
            {tr("后段组合数", "Tail combos")}
            <input type="number" step="any" min={0} max={budget.maximumBack} aria-label={tr("后段组合数", "Tail combos")}
              value={settings.backInput ?? (back != null && back >= 0 ? Number(back.toPrecision(10)) : "")}
              onChange={e => moveEnd(front,settings.frontByHand,e.target.value)} />
            / {amount(budget.maximumBack,3)}
          </label>
          {budget.maximumBack > 0 && <ScrubSlider aria-label={tr("后段组合数滑块","Tail combos slider")}
            min={0} max={100} step={0.01} value={Math.max(0,Math.min(100,100*(back||0)/budget.maximumBack))}
            onValue={v => moveEnd(front,settings.frontByHand,String(v===100 ? budget.maximumBack : budget.maximumBack*v/100))} />}
          <small>
            {tr("前段", "Premium")} {amount(budget.headMass,4)} / {amount(budget.frontReach,4)}
            {profile?.locks && Object.keys(profile.locks).length > 0 && <> · {tr("另锁跟注","Locked calls")} {amount(budget.budget.minimum.call,4)}</>}
            {budget.unassigned > 0 && <> · {tr("前段未分配","Unassigned premium")} {amount(budget.unassigned,4)}
              {tr(" 组，含未建模动作"," combos incl. unmodelled actions")}</>}
            {budget.conflict && <> · {budget.conflict} {tr("与手工份额冲突","conflicts with manual share")}</>}
          </small>
          <details className={s.profileDetail}>
            <summary>{tr("前段单手", "Per hand")} · {frontLabels.map(h=>settings.frontByHand?.[h] != null ? h+" "+settings.frontByHand[h]+"%" : h).join(" ")}</summary>
            <small>{tr("前后段互不挤占。改总量只调后段。锁定组合优先，空白沿用前段比例。","Each end holds the other fixed. Total edits change the tail. Locks win. Blank inherits the premium share.")}</small>
            <div className={s.profileRows}>
              {frontLabels.map(hand => <label key={hand}>{hand} %
                <input aria-label={hand+tr(" 前段保留"," premium share")} type="number" min={0} max={100} step="any"
                  value={settings.frontByHand?.[hand] ?? ""} placeholder={String(front)} onChange={e=>{
                    const overrides = {...settings.frontByHand};
                    if (e.target.value === "") delete overrides[hand];
                    else if (e.target.valueAsNumber >= 0 && e.target.valueAsNumber <= 100) overrides[hand] = e.target.valueAsNumber;
                    else return;
                    moveEnd(front,overrides);
                  }} />
              </label>)}
            </div>
            <button type="button" onClick={()=>moveEnd(condensedFront({shape:"condensed"},profile?.context)!)}>{tr("恢复前段默认","Restore default")}</button>
          </details>
        </div>
      )}
      {band && (
        <PercentControl
          title={setupLabel("排除前段")}
          value={lower}
          onValue={(lower) => onSettings({ ...settings, lower })}
        />
      )}
      {reacting && <div className={s.reactionSetup}>
        <div className={s.shortcuts} role="group" aria-label={tr("反击形状", "Reaction shape")}>
          <button aria-pressed={reactionShape==="linear"} onClick={()=>onSettings({...settings,reactionShape:"linear",reactionOverrides:undefined})}>{tr("线性反击","Linear reaction")}</button>
          <button aria-pressed={reactionShape==="polar"} onClick={()=>onSettings({...settings,reactionShape:"polar",reactionOverrides:undefined})}>{tr("极化反击","Polarized reaction")}</button>
        </div>
        <div className={s.shortcuts} role="group" aria-label={tr("反击分母","Reaction basis")}>
          <button aria-pressed={reactionBasis==="source"} onClick={()=>setReactionBasis("source")}>{tr("继续范围","Continuing range")}</button>
          <button aria-pressed={reactionBasis==="deck"} onClick={()=>setReactionBasis("deck")}>{tr("全牌覆盖","Deck coverage")}</button>
        </div>
        <small>{tr("反击上限","Reaction ceiling")} {amount(reactionCeiling,3)}% · {tr("冻结质量","Frozen mass")} {amount(frozenMass)}</small>
        <label className={s.reactionSlowplay} title={tr("AA、KK、QQ、AKs、AKo至少保留此前权重的该比例用于跟注；可在单手参数中覆盖", "Minimum fraction of AA, KK, QQ, AKs and AKo source kept for calling; adjustable per hand")} >{tr("强牌慢打保底","Premium slowplay floor")} <input type="number" aria-label={tr("强牌慢打保底","Premium slowplay floor")} min={0} max={100} step={1} value={slowplay} onChange={e=>adjustSlowplay(e.target.valueAsNumber)} />%</label>
      </div>}
      {continuous && profile?.context && (
        <div className={s.profileBasis}>
          {canReact && <div className={s.shortcuts} role="group" aria-label={tr("生成目标","Generation target")}>
            <button aria-pressed={!settings.continuing} onClick={()=>onSettings({...settings,continuing:false})}>{tr("当前动作","Current action")}</button>
            <button aria-pressed={!!settings.continuing} onClick={()=>onSettings({...settings,continuing:true,backCombos:undefined,backInput:undefined})}>{tr("继续范围","Continuing range")}</button>
          </div>}
          <div className={s.shortcuts} role="group" aria-label={tr("目标分母", "Target basis")}>
            <button aria-pressed={basis === "deck"} onClick={() => setBasis("deck")}>{tr("全牌 1,326", "Deck 1,326")}</button>
            <button aria-pressed={basis === "parent"} disabled={!profile.parentMass} onClick={() => setBasis("parent")}>{tr("上游范围", "Parent range")}</button>
          </div>
          <small>{tr("可达上限", "Available ceiling")} {amount(maxTarget, 3)}% · {tr("上游", "Parent")} {amount(profile.parentMass)} {tr("组", "combos")}</small>
        </div>
      )}
      <PercentControl
        title={reacting ? (reactionBasis === "source" ? tr("反击占继续范围","Reaction share of continuing range") : tr("反击占全牌覆盖","Reaction deck coverage")) : band ? setupLabel("截取至") : setupLabel("目标覆盖率")}
        fine={adjusting || reacting}
        ceiling={reacting ? Math.max(0.01, reactionCeiling) : adjusting ? maximum : budget ? maxTarget || 100 : 100}
        value={
          settings.relative && Number(upper) >= 0.0001
            ? String(Number(Number(upper).toFixed(4)))
            : upper
        }
        onValue={(upper) => onSettings({ ...settings, relative: false, upper, backCombos:undefined, backInput:undefined })}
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
      {!cropping && !adjusting && (
        <div className={s.shortcuts} data-profile-presets={continuous ? "true" : undefined}>
          {(continuous ? [1, 2, 11, 12, 25, 100] : [3, 8, 15, 25, 50, 100]).map((p) => (
            <button
              key={p}
              aria-pressed={Number(upper) === p}
              onClick={() => onSettings({ ...settings, upper: String(p), backCombos:undefined, backInput:undefined })}
            >
              {p}%
            </button>
          ))}
        </div>
      )}
      {continuous && profile && entry && !(front !== undefined && isFrontHand(entry.hand.label)) && (
        <details className={s.profileDetail}>
          <summary title={tr("越早进入、越窄增长，饱和越快；内部刻度，不是频率。", "Earlier entry and narrower ramp saturate faster; model units, not percentages.")}>{entry.hand.label} · {tr("激活参数", "Activation parameters")}</summary>
          <div className={s.profileRows}>
            <label>{tr("进入阈值", "Entry")}<input aria-label={tr("进入阈值", "Entry")} type="number" min={0} max={200} step={0.1} value={entry.onset} onChange={e => override("onset", e.target.valueAsNumber)} /></label>
            <label>{tr("增长宽度", "Ramp width")}<input aria-label={tr("增长宽度", "Ramp width")} type="number" min={0.05} max={200} step={0.1} value={entry.width} onChange={e => override("width", e.target.valueAsNumber)} /></label>
          </div>
          <div className={s.profileFrequency}>
            <span>{profile.context ? tr("绝对权重", "Absolute reach") : tr("本牌频率", "Hand frequency")} {amount(selectedMass / profile.selected.combos.length / 100, 3)}%</span>
            {profile.context && <span>{tr("上游内频率", "Within parent")} {parentHandMass ? amount(selectedMass / parentHandMass * 100, 3) + "%" : "—"}</span>}
          </div>
          <button onClick={() => { const overrides = { ...settings.overrides }; delete overrides[entry.hand.label]; onSettings({ ...settings, overrides }); }}>{tr("恢复本牌默认", "Reset this hand")}</button>
        </details>
      )}
      {reacting && selectedHand && reactionCurve && (
        <details className={s.profileDetail}>
          <summary title={tr("更高反击分表示更强反击倾向；宽度控制频率过渡。内部模型参数，不是求解策略。","Higher score favors reaction; width controls the mixing transition. Model parameters, not a solved strategy.")}>{selectedHand.label} · {tr("反击参数","Reaction parameters")}</summary>
          <div className={s.profileRows}>
            <label>{tr("反击分","Reaction score")}<input aria-label={tr("反击分","Reaction score")} type="number" min={-200} max={200} step={0.1} value={Number(reactionCurve.score.toFixed(3))} onChange={e=>changeReactionCurve("score",e.target.valueAsNumber)}/></label>
            <label>{tr("混频宽度","Mix width")}<input aria-label={tr("混频宽度","Mix width")} type="number" min={.05} max={20} step={.1} value={Number(reactionCurve.width.toFixed(3))} onChange={e=>changeReactionCurve("width",e.target.valueAsNumber)}/></label>
          </div>
          <label className={s.reactionSlowplay}>{tr("本牌慢打保底","Hand slowplay floor")} <input type="number" aria-label={tr("本牌慢打保底","Hand slowplay floor")} min={0} max={100} step={1} value={slowplayReserve(selectedHand.label,slowplay,settings.individualSlowplay)} onChange={e=>{const v=e.target.valueAsNumber;if(Number.isFinite(v)&&v>=0&&v<=100)onSettings({...settings,individualSlowplay:{...settings.individualSlowplay,[selectedHand.label]:v}});}} />%</label>
          <div className={s.profileFrequency}><span>{tr("源内反击","Reaction of source")} {sourceHandMass&&reaction?amount(raisedHandMass/sourceHandMass*100,3)+"%":"—"}</span></div>
          <button onClick={()=>{const reactionOverrides={...settings.reactionOverrides};const individualSlowplay={...settings.individualSlowplay};delete reactionOverrides[selectedHand.label];delete individualSlowplay[selectedHand.label];onSettings({...settings,reactionOverrides,individualSlowplay});}}>{tr("恢复本牌默认","Reset this hand")}</button>
        </details>
      )}
      {reacting && reaction && <div className={s.reactionTotals} role="group" aria-label={tr("继续范围分拆","Continuing range split") }>
        <button data-branch="call" aria-pressed={reactionView==="call"} onClick={()=>onSettings({...settings,reactionView:"call"})}><span>{tr("跟注","Call")}</span><strong>{amount(reaction.callMass/1326*100,3)}%</strong><small>{amount(reaction.callMass)} {tr("组","combos")} · {amount(reaction.callMass/reaction.sourceMass*100,2)}%</small></button>
        <button data-branch="raise" aria-pressed={reactionView==="raise"} onClick={()=>onSettings({...settings,reactionView:"raise"})}><span>{tr("反击","Reaction")}</span><strong>{amount(reaction.raiseMass/1326*100,3)}%</strong><small>{amount(reaction.raiseMass)} {tr("组","combos")} · {amount(reaction.raiseMass/reaction.sourceMass*100,2)}%</small></button>
        <small>{tr("合计固定继续范围","Total fixed continuing range")} {amount(reaction.sourceMass)} {tr("组","combos")} · {amount(reaction.sourceMass/1326*100,3)}%</small>
      </div>}
      {!reacting && generated !== undefined && (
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
          {continuous && basis === "parent" && denom > 0 && <small className={s.profileAchieved}>{tr("上游内实际频率", "Within-parent achieved")} {amount(generated / denom * 100, 3)}%</small>}
        </div>
      )}
      {issue ? (
        <div role="alert">{issue}</div>
      ) : (
        <div className={s.hint} data-profile-footer={parameterized ? "true" : undefined}>
          {adjusting && (
            <div>{setupLabel("有权重组合　")}{originalCount} → {available}{setupLabel(" 组")}</div>
          )}
          {linked ? tr("跟注 ", "Call ") + amount(linked.callMass) + tr(" 组 · 反击 ", " combos · Raise ") + amount(linked.raiseMass) + tr(" 组", " combos")
            : reacting ? tr("应用同时替换两条范围 · 可撤销","Apply both ranges together · undo available") : atLimit
            ? setupLabel("目标超过可用上限，将按 ") + amount(maximum) + setupLabel("% 应用。")
            : adjusting && studioHint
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
        >{reacting || linked ? tr("应用跟注与反击","Apply call & reaction") : settings.continuing&&canReact ? tr("拆分跟注与反击","Split call & reaction") : setupLabel("应用到 ") + label}
        </button>
        <button onClick={onCancel}>{setupLabel("取消预览")}</button>
      </div>
    </section>
  );
}
