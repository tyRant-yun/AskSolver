import { isSetupEnglish, setupDiagnostic } from "../../i18n/study-setup";
import { archiveEdit } from "./studio-archive-origin.ts";
import { allCombos } from "../study/domain";
import {
  asCustom,
  changeSeat,
  customSnapshot,
  type CustomForm,
  type Side,
} from "./studio-pair";
import {
  generatePreset,
  type Preset,
  type PresetResult,
} from "./studio-presets";
import type { StudioData } from "./studio-session";
import type { RangeSnapshot } from "./studio-snapshot";
import type { StudioAction } from "./studio-scenario";

export const tr = (zh: string, en: string) => (isSetupEnglish() ? en : zh);
export type SceneForm = Preset | (CustomForm & { line: "custom" });
export type SceneStep = {
  snapshot: RangeSnapshot;
  baseline: RangeSnapshot;
  form: SceneForm;
  plan?: PresetResult;
  fromSnapshot?: boolean;
  editingLine?: StudioData;
};
export function loadedStep(
  snapshot: RangeSnapshot,
  recipe?: Preset,
): SceneStep {
  const plan = recipe ? generatePreset(recipe) : undefined;
  return {
    snapshot,
    baseline: plan?.snapshot ?? snapshot,
    form: recipe ?? { line: "custom", ...asCustom(snapshot) },
    plan,
    fromSnapshot: !recipe && snapshot.line !== "custom",
  };
}
export const hasOverrides = (s: RangeSnapshot) =>
  s.overrides.oop.length + s.overrides.ip.length;
export function buildStep(
  f: SceneForm,
  previous?: SceneStep,
  keep = true,
): SceneStep {
  if (f.line === "custom") {
    const snapshot = customSnapshot(
      f,
      previous?.snapshot ?? { oop: {}, ip: {} },
    );
    const old = previous?.snapshot;
    // Custom inputs are indexed by OOP/IP, even when a new table or
    // preflop position is assigned. The copied weights have not changed.
    if (old?.line === "custom") {
      snapshot.overrides = old.overrides;
      snapshot.source = old.source;
    } else if (
      old &&
      old.table === snapshot.table &&
      old.seats.oop === snapshot.seats.oop &&
      old.seats.ip === snapshot.seats.ip
    ) {
      snapshot.overrides = old.overrides;
      if (old.source.kind === "imported") snapshot.source = old.source;
    }
    return { snapshot, baseline: snapshot, form: f };
  }
  const plan = generatePreset(f),
    base = plan.snapshot;
  let snapshot = base;
  if (keep && previous && hasOverrides(previous.snapshot)) {
    const old = previous.snapshot;
    if (
      old.table !== base.table ||
      old.seats.oop !== base.seats.oop ||
      old.seats.ip !== base.seats.ip
    )
      throw Error("range-preset-seat-change");
    for (const key of ["oop", "ip"] as const) {
      const weights = { ...snapshot[key] };
      for (const combo of old.overrides[key])
        weights[combo] = old[key][combo] ?? 0;
      snapshot = changeSeat(snapshot, key, weights, old.overrides[key]);
    }
    if (old.source.kind === "imported") {
      const origin = old.source.label.split(" · Unraked copy")[0];
      snapshot.source = {kind:"imported", label: (plan.costs ? origin+" · "+base.source.label:origin).slice(0,120).trim()};
    }
  }
  return { snapshot, baseline: base, plan, form: f };
}
export function importedStep(
  step: SceneStep,
  side: Side,
  weights: RangeSnapshot[Side],
  unit: "percent" | "fraction" | "workspace",
  operation: import("./range-notation.ts").RangeOperation="replace",
): SceneStep {
  // Replacing a whole seat also sets all omitted physical combos to zero.
  const snapshot = changeSeat(step.snapshot, side, weights, allCombos);
  const scale =
    unit === "percent" ? "0-100%" : unit === "fraction" ? "0-1" : "workspace";
  const operationLabel = side.toUpperCase() + " " + scale + (operation === "replace" ? "" : " · " + operation);
  const prior =
    snapshot.source.kind === "imported" || step.plan?.costs ? " · " + snapshot.source.label : "";
  return {
    ...step,
    snapshot: {
      ...snapshot,
      source: {
        kind: "imported",
        label: archiveEdit(snapshot.source.label, operationLabel)
          ?? ("Range Studio · " + operationLabel + prior).slice(0, 120).trim(),
      },
    },
  };
}

export function actionText({ seat, action, toCbb }: StudioAction) {
  const verb =
    action === "fold"
      ? tr("弃牌", "folds")
      : action === "check"
        ? tr("过牌", "checks")
        : action === "raise"
          ? tr("加到", "raises to")
          : tr("跟到", "calls to");
  return (
    seat +
    " " +
    verb +
    (action === "fold" || action === "check" ? "" : " " + toCbb / 100)
  );
}
export function sceneError(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  switch (msg) {
    case "range-generator-invalid":
      return tr("精调参数无效，请检查曲线与比例。", "Check tuning values and the custom curve.");
    case "range-generator-overrides":
      return tr("此节点有手牌激活或反击曲线。先保留原模式或明确重置后再精调。", "This node uses edited hand curves. Keep the current mode or explicitly reset those curves first.");
    case "range-workspace-modified":
      return tr("编辑文件中的范围、条件或历史不一致，请检查版本。原范围未更改。", "The range file has inconsistent weights, terms or history. Your ranges are unchanged.");
    case "range-cost-input":
      return tr("请检查前注与抽水。金额最多两位小数，抽水额、封顶和比例须大于零，比例不超过 100%。", "Check ante and rake. Use up to two decimals and a positive fee, cap or rate up to 100%.");
    case "range-cost-pot":
      return tr("抽水不能达到或超过底池。请调整费率、封顶或起收门槛。", "The fee would consume this pot. Change the rate, cap or threshold.");
    case "range-cost-consent":
      return tr("当前研究和练习只接收无抽水副本。可保留原条件导出编辑文件。", "Study and Practice accept unraked copies only. Export an editable file to keep all terms.");
    case "range-line-unsupported":
      return tr("当前来源没有可还原的双席加注线。可在场景中编辑完整历史和两席。", "No two-seat raise line can be restored. Edit both seats and the history in Scenes.");
    case "range-line-conflict":
      return tr("最终覆写与上游容量或锁定存在冲突。已保留双方范围，可在场景中继续编辑。", "Final overrides conflict with reach or locks. Both ranges remain editable in Scenes.");
    case "profile-front-capacity":
      return tr("固定前段、已锁定组合与总量冲突。请调整目标或取消固定。", "Fixed shares or locks conflict with the total. Adjust targets or release fixed shares.");
    case "range-lock-conflict":
      return tr("锁定手牌已占用所需组合。请调整联合目标或解除锁定。", "Locked hands conflict with these targets. Adjust or unlock in joint actions.");
    case "range-lock-invalid":
    case "range-lock-precision":
      return tr("锁定比例无效或小于可保存精度。", "Invalid lock or precision below storage limits.");
    case "range-lock-node":
    case "range-lock-parent":
      return tr("该组合未到达此决策。请检查上游范围或先解除锁定。", "No reach at this decision. Check the parent range or unlock the hand first.");
    case "range-lock-protected":
      return tr("会改动已锁定的行动比例，未应用。请先在联合编辑中解除对应锁定。", "Would change locked actions. Unlock those combos in joint actions first.");
    case "profile-target-capacity":
      return tr(
        "同一决策的跟注和加注合计不能超过上游的 100%。",
        "Call and raise cannot exceed 100% of the same parent range.",
      );
    case "range-model-capacity":
      return tr(
        "慢打保留后无法达到加注目标。降低加注或调低慢打下限。",
        "Reserved calls leave too little to raise. Reduce the raise target or floor.",
      );
    case "profile-target-invalid":
      return tr(
        "请填写 0–100 之间的百分比。",
        "Enter percentages between 0 and 100.",
      );
    case "range-preset-seat-change":
      return tr(
        "原手调属于其他位置。取消保留手调后再更新，仍可撤销。",
        "Overrides belong to other seats. Turn off Keep overrides and rebuild. Undo remains available.",
      );
    case "range-scenario-min-raise":
      return tr(
        "开池至少 2 bb。再加注须补足上次加注幅度，金额填加到的总数。",
        "Open to at least 2 bb. Use the total raise-to and at least the previous raise increment.",
      );
    case "range-model-context":
    case "range-scenario-amount":
    case "range-scenario-stack":
    case "range-scenario-pot":
      return tr(
        "请检查筹码和底池。金额须为正数，最高 10,000 bb。",
        "Check stack and pot. Use positive amounts up to 10,000 bb.",
      );
    case "range-scenario-all-in":
      return tr(
        "需要留下翻后筹码。请降低加注额，或把未走的再加注频率设为 0。",
        "Leave chips for postflop. Lower the price or set an unused raise frequency to 0.",
      );
    case "range-preset-empty":
      return tr(
        "选中路径有一席到达量为零，请调整目标。",
        "One seat never reaches this line. Adjust the targets.",
      );
    case "range-favorite-name":
      return tr("请输入 1–80 字的收藏名称。", "Enter a 1–80 character name.");
    case "range-favorite-modified":
    case "range-favorite-missing":
      return tr(
        "草稿和原快照不匹配。可打开当前研究，按自定义两席继续。",
        "The draft and snapshot differ. Open the study and use its current pair as a custom scene.",
      );
    case "range-snapshot-size":
      return tr(
        "快照过大，无法安全交接。",
        "This snapshot exceeds the transfer limit.",
      );
  }
  if (e instanceof SyntaxError || msg.startsWith("range-"))
    return tr(
      "快照格式、版本或行动历史无效。原范围未更改。",
      "Invalid snapshot, version or action history. Your ranges are unchanged.",
    );
  return setupDiagnostic(msg);
}
