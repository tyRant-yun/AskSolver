import { DialogPage } from "../../shared/DialogPage";
import { SelectionToggle, SelectionFilter } from "./RangeSelectionTools";
import {
  displayMass,
  percentageFromMass,
  decimalValue,
  selectionKeys,
  type RangeSelection,
} from "./range-selection";
import { useMemo, useState } from "react";
import { handClasses, type RangeWeights } from "../study/domain";
import { amount } from "./RangeBuilderControls";
import matrix from "./RangeInput.module.css";
import { GeneratorChoice, GeneratorControls } from "./RangeGenerator";
import { RangeBuilderMatrix } from "./RangeBuilderMatrix";
import { sameMass, weightedCombos } from "./range-builder-model";
import { backFromTotal, condensedBudget, targetCombos } from "./studio-condensed";
import {
  automaticDecision,
  basisMass,
  slowplayFor,
  type AutomaticTarget,
  type ReactionSplit,
} from "./range-studio-profile";
import {
  lockBudget,
  lockLimits,
  type DecisionLocks,
} from "./studio-decision-locks";
import type { DecisionRequest, JointPlan } from "./studio-decision-plan";
import { readPercent } from "./studio-presets";
import { sceneError, tr } from "./studio-scene";
import shell from "./RangeStudio.module.css";
import s from "./RangeDecisionEditor.module.css";

const none = new Set<string>();
const percent = (raw: number) => amount(raw, 3) + "%";
const total = (w: RangeWeights, keys: readonly string[]) =>
  keys.reduce((sum, c) => sum + (w[c] ?? 0), 0);
function mixFields(
  parent: RangeWeights,
  split: Pick<ReactionSplit, "call" | "raise">,
  keys: readonly string[],
  locks: DecisionLocks,
) {
  // Re-selecting an exact lock must not reconstruct its target from rounded
  // weights. This also works for a class locked together at partial reach.
  const saved = locks[keys[0]];
  if (
    saved &&
    keys.every((c) => locks[c]?.[0] === saved[0] && locks[c]?.[1] === saved[1])
  )
    return {
      call: displayMass(saved[0], true),
      raise: displayMass(saved[1], true),
    };
  const p = total(parent, keys);
  const call = p ? (100 * total(split.call, keys)) / p : 0;
  const raise = p ? (100 * total(split.raise, keys)) / p : 0;
  const fields = { call: displayMass(call), raise: displayMass(raise) };
  // Independent display rounding of an aggregate can turn a fully allocated
  // hand into a spurious conflict. Never change user-entered proportions.
  if (Number(fields.call) + Number(fields.raise) > 100) {
    if (call < raise)
      fields.raise = displayMass(100 - Number(fields.call), true);
    else fields.call = displayMass(100 - Number(fields.raise), true);
  }
  return fields;
}
function bounds(plan: JointPlan, request: DecisionRequest) {
  const budget = lockBudget(plan.parent, request.locks);
  const denominator = (t: AutomaticTarget) =>
    basisMass(t.basis, budget.parentMass);
  const wanted = (t: AutomaticTarget) => (t.percent * denominator(t)) / 100;
  const limits = lockLimits(budget, {
    call: wanted(request.call),
    raise: wanted(request.raise),
  });
  const text = (key: "call" | "raise") =>
    limits[key]
      .map((v) => amount((100 * v) / denominator(request[key]), 5))
      .join("–") + "%";
  return (
    tr(
      "锁定比例与目标冲突。保留另一目标时，可跟注 ",
      "Targets conflict with locks. Holding the other target fixed, call ",
    ) +
    text("call") +
    tr("，可加注 ", " or raise ") +
    text("raise") +
    "。"
  );
}
function preview(
  plan: JointPlan,
  request: DecisionRequest,
  call: string,
  raise: string,
  slowplay: string,
) {
  try {
    if (!weightedCombos(plan.parent)) throw Error("range-lock-parent");
    const next: DecisionRequest = {
      ...request,
      call: { ...request.call, percent: readPercent(call) },
      raise: { ...request.raise, percent: readPercent(raise) },
      preferences: {
        ...request.preferences,
        premiumSlowplay: readPercent(slowplay),
      },
    };
    try {
      let remaining = 0;
      if (next.call.backCombos !== undefined && next.call.frontPct !== undefined) {
        const budget = condensedBudget({
          parent:plan.parent, capacity:plan.parent, locks:next.locks, linkedRaise:next.raise,
        },{frontPct:next.call.frontPct,frontByHand:next.call.frontByHand});
        const total = targetCombos(next.call,budget.budget.parentMass);
        if (!sameMass(total,budget.minimum+next.call.backCombos))
          next.call.backCombos = backFromTotal(total,budget);
        remaining = budget.unassigned;
      }
      const split = automaticDecision(
        plan.parent,
        plan.priceForRaise?.(next.raise.percent) ?? plan.context,
        next,
        next.preferences,
        next.locks,
      );
      return { split, next, remaining, problem: "" };
    } catch (e) {
      if (e instanceof Error && e.message === "range-lock-conflict")
        return { problem: bounds(plan, next) };
      throw e;
    }
  } catch (e) {
    return { problem: sceneError(e) };
  }
}
type Props = {
  actor: string;
  plan: JointPlan;
  close: () => void;
  apply: (request: DecisionRequest, split: ReactionSplit) => void;
};

export function RangeDecisionEditor({ actor, plan, apply, close }: Props) {
  const [request, setRequest] = useState(plan.request);
  const parent = weightedCombos(plan.parent);
  const [call, setCall] = useState(displayMass(request.call.percent, true));
  const [raise, setRaise] = useState(displayMass(request.raise.percent, true));
  const [callCombos, setCallCombos] = useState<string>();
  const [raiseCombos, setRaiseCombos] = useState<string>();
  const callBasis = basisMass(request.call.basis, parent);
  const raiseBasis = basisMass(request.raise.basis, parent);
  const asMass = (pct: string, basis: number) => {
    const p = decimalValue(pct);
    return p === undefined || p > 100 ? "" : displayMass((p * basis) / 100);
  };
  const [slowplay, setSlowplay] = useState(
    displayMass(
      request.preferences.premiumSlowplay ?? slowplayFor(plan.context),
      true,
    ),
  );
  const [selected, select] = useState(0);
  const [selection, setSelection] = useState<RangeSelection>();
  const selectionControl = {
    value: selection,
    update: (v?: RangeSelection) => {
      setSelection(v);
      edit(undefined);
      choose("");
      report("");
    },
  };
  const [combo, choose] = useState("");
  const [draft, edit] = useState<{ call: string; raise: string }>();
  const [problem, report] = useState("");
  const [past, save] = useState<DecisionLocks[]>([]),
    [future, queue] = useState<DecisionLocks[]>([]);
  const { locks } = request;
  const count = Object.keys(locks).length;
  const result = useMemo(
    () => preview(plan, request, call, raise, slowplay),
    [plan, request, call, raise, slowplay],
  );
  const split = result.split ?? plan.current;
  const hand = handClasses[selected];
  const live = hand.combos.filter((c) => plan.parent[c] > 0);
  const filtered = selection ? selectionKeys(selection, none) : undefined;
  const keys = filtered
    ? filtered.filter((c) => plan.parent[c] > 0)
    : combo
      ? [combo]
      : live;
  const input = draft ?? mixFields(plan.parent, split, keys, locks);
  let flat = 0,
    aggressive = 0,
    invalid = false;
  try {
    flat = readPercent(input.call);
    aggressive = readPercent(input.raise);
    invalid = flat + aggressive > 100;
  } catch {
    invalid = true;
  }
  const lockCount = keys.filter((c) => !!locks[c]).length;
  const editProblem = invalid
    ? tr(
        "跟注与加注的合计须在 0–100% 内。",
        "Call and raise must total between 0 and 100%.",
      )
    : "";
  const invalidMass =
    (callCombos !== undefined && !call) ||
    (raiseCombos !== undefined && !raise);
  const warning =
    problem ||
    editProblem ||
    (invalidMass
      ? tr(
          "请输入不超过分母的非负组合数。",
          "Enter a nonnegative combo count within the basis.",
        )
      : result.problem);
  function pick(index: number, value = "") {
    edit(undefined);
    report("");
    select(index);
    choose(value);
  }
  function replace(next: DecisionLocks) {
    setRequest({ ...request, locks: next });
    report("");
    edit(undefined);
  }
  function commit(next: DecisionLocks) {
    save([...past.slice(-49), locks]);
    queue([]);
    replace(next);
  }
  function travel(redo: boolean) {
    const next = (redo ? future : past).at(-1);
    if (!next) return;
    save(redo ? [...past, locks] : past.slice(0, -1));
    queue(redo ? future.slice(0, -1) : [...future, locks]);
    replace(next);
  }
  function update(lock: boolean) {
    const next = { ...locks };
    for (const c of keys) {
      if (lock) next[c] = [flat, aggressive];
      else delete next[c];
    }
    commit(next);
  }
  function adjust(next: DecisionRequest) {
    report("");
    setRequest(next);
  }
  function submit() {
    if (!result.next || !result.split || draft) return;
    try {
      apply(result.next, result.split);
      close();
    } catch (e) {
      report(sceneError(e));
    }
  }
  function entry(name: string, text: string, change: (v: string) => void) {
    return (
      <label>
        {name}
        <input
          inputMode="decimal"
          maxLength={32}
          aria-label={name}
          value={text}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            report("");
            change(e.target.value);
          }}
        />
      </label>
    );
  }
  const summary = (key: "call" | "raise") => {
    const before = weightedCombos(plan.current[key]),
      after = weightedCombos(split[key]),
      delta = after - before;
    return (
      <span>
        <i data-action={key} />
        {key === "call" ? tr("跟注", "Call") : tr("加注", "Raise")}{" "}
        <strong>{amount(after, 3)}</strong>{" "}
        <small>
          {delta > 0 ? "+" : ""}
          {amount(delta, 3)}
        </small>
      </span>
    );
  };
  const launch = tr("联合行动", "Joint actions");
  return (
    <DialogPage
      className={shell.root + " " + s.dialog}
      title={launch}
      onBack={close}
      onKeyDown={(e) => {
        if (e.key === "Escape" && selection) {
          e.preventDefault();
          selectionControl.update(undefined);
          return;
        }
        if (
          (e.ctrlKey || e.metaKey) &&
          !(e.target instanceof HTMLInputElement) &&
          ["z", "y"].includes(e.key.toLowerCase())
        ) {
          e.preventDefault();
          travel(e.key.toLowerCase() === "y" || e.shiftKey);
        }
      }}
    >
      <header>
        <div>
          <h2>
            {actor} · {launch}
          </h2>
          <small>
            {tr("上游", "Parent")} {amount(parent, 5)} {tr("组", "combos")} ·{" "}
            {tr("按未发公牌前计算", "Before board removal")}
          </small>
        </div>
        <button onClick={close}>{tr("取消", "Cancel")}</button>
      </header>
      <div className={s.body}>
        <section className={s.main}>
          <div className={s.summary}>
            <SelectionToggle selection={selectionControl} index={selected} />
            {summary("raise")}
            {summary("call")}
            <span>
              <i data-action="fold" />
              {tr("弃牌", "Fold")}{" "}
              <strong>
                {amount(
                  Math.max(
                    0,
                    parent -
                      weightedCombos(split.call) -
                      weightedCombos(split.raise),
                  ),
                  3,
                )}
              </strong>
            </span>
          </div>
          <div
            className={matrix.editor + " " + s.matrix}
            aria-label={tr("联合分配预览", "Joint allocation preview")}
          >
            <div
              className={matrix.dialog}
              aria-label={tr("可选牌类", "Select hand")}
            >
              <RangeBuilderMatrix
                label={launch}
                weights={split.raise}
                mix={{
                  call: split.call,
                  raise: split.raise,
                  base: plan.parent,
                }}
                blocked={none}
                selection={selectionControl}
                selected={selected}
                onSelect={(i) => pick(i)}
                onPreview={() => {}}
                onCommit={() => {}}
              />
            </div>
          </div>
          <small>
            {result.split
              ? tr(
                  "预览与当前分支的组合数变化 · 空白为未到达。",
                  "Combo changes vs. current branches. Blank cells have no reach.",
                )
              : tr("当前显示已应用的范围。", "Showing applied ranges.")}
          </small>
        </section>
        <aside className={s.controls}>
          <section>
            <h3>{tr("分配目标", "Allocation targets")}</h3>
            <div className={s.fields}>
              {entry(tr("联合跟注目标 %", "Call target %"), call, (v) => {
                setCallCombos(undefined);
                setCall(v);
              })}
              {entry(tr("联合加注目标 %", "Raise target %"), raise, (v) => {
                setRaiseCombos(undefined);
                setRaise(v);
              })}
              {entry(
                tr("跟注组合数", "Call combos"),
                callCombos ?? asMass(call, callBasis),
                (v) => {
                  setCallCombos(v);
                  setCall(percentageFromMass(v, callBasis));
                },
              )}
              {entry(
                tr("加注组合数", "Raise combos"),
                raiseCombos ?? asMass(raise, raiseBasis),
                (v) => {
                  setRaiseCombos(v);
                  setRaise(percentageFromMass(v, raiseBasis));
                },
              )}
              <GeneratorChoice request={request} change={adjust} />
              {request.call.frontPct !== undefined && <div>
                {tr("凝聚防守固定前段", "Fixed premium calls")} {request.call.frontPct}%
                {Object.entries(request.call.frontByHand ?? {}).map(([h,p])=><span key={h}> · {h} {p}%</span>)}
                {result.remaining ? <small>{tr("前段未分配，含未建模动作 ","Unassigned premium incl. unmodelled actions ")}{amount(result.remaining,4)}</small> : null}
                <button type="button" onClick={()=>adjust({...request,call:{...request.call,frontPct:undefined,frontByHand:undefined,backCombos:undefined}})}>
                  {tr("取消固定，按慢打下限分配", "Release and use slowplay floor")}
                </button>
              </div>}
              {request.call.frontPct === undefined && entry(
                tr("强牌慢打下限 %", "Premium slowplay %"),
                slowplay,
                setSlowplay,
              )}
            </div>
            <small>
              {tr("分母", "Basis")} ·{" "}
              {(["call", "raise"] as const)
                .map((k) =>
                  request[k].basis === "deck"
                    ? tr("全牌", "deck")
                    : tr("上游", "parent"),
                )
                .join(" / ")}{" "}
              ·{" "}
              {request.call.frontPct !== undefined ? tr("前段固定比例优先于慢打下限。锁定组合优先。","Fixed shares take priority over floors. Locks take precedence.") : tr(
                "慢打只约束未锁定的混合分配。",
                "Slowplay applies to unlocked mixed allocations.",
              )}
            </small>
          </section>
          <GeneratorControls
            request={request}
            change={adjust}
            split={result.split}
          />
          <section>
            <h3>
              {selection
                ? selection.cells.size + tr(" 类", " classes")
                : hand.label}{" "}
              · {tr("锁定行动比例", "Lock action mix")}{" "}
              <small>
                {filtered ? keys.length : live.length}/
                {filtered?.length ?? hand.combos.length} {tr("到达", "live")}
              </small>
            </h3>
            {selection ? (
              <SelectionFilter
                selection={{ ...selectionControl, value: selection }}
                blocked={none}
              />
            ) : (
              <div className={s.suits}>
                <button aria-pressed={!combo} onClick={() => pick(selected)}>
                  {tr("整类", "Class")}
                </button>
                {hand.combos.map((c) => (
                  <button
                    key={c}
                    aria-pressed={combo === c}
                    aria-label={c}
                    disabled={!live.includes(c)}
                    data-locked={!!locks[c] || undefined}
                    onClick={() => pick(selected, c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
            <div className={s.fields}>
              {entry(tr("所选跟注 %", "Selected call %"), input.call, (v) =>
                edit({ ...input, call: v }),
              )}
              {entry(tr("所选加注 %", "Selected raise %"), input.raise, (v) =>
                edit({ ...input, raise: v }),
              )}
            </div>
            <div className={s.pills}>
              <span>
                {tr("弃牌", "Fold")}{" "}
                <b>
                  {invalid || !keys.length
                    ? "—"
                    : percent(100 - (flat + aggressive))}
                </b>
              </span>
              {draft && (
                <button onClick={() => edit(undefined)}>
                  {tr("还原", "Revert")}
                </button>
              )}
              <button disabled={!lockCount} onClick={() => update(false)}>
                {tr("解除所选", "Unlock")}
              </button>
              <button
                className={s.pin}
                disabled={!keys.length || invalid}
                onClick={() => update(true)}
              >
                {tr("锁定比例", "Lock mix")}
              </button>
            </div>
            <small>
              {!keys.length
                ? tr(
                    "未到达。先修改上游范围。",
                    "Not reached. Edit the parent range first.",
                  )
                : tr("选中", "Selected") +
                  " " +
                  (selection
                    ? keys.length + tr(" 组", " combos")
                    : combo || hand.label) +
                  " · " +
                  tr("到达", "Reach") +
                  " " +
                  percent(total(plan.parent, keys) / (100 * keys.length)) +
                  " · " +
                  tr("已锁", "Locked") +
                  " " +
                  lockCount +
                  "/" +
                  keys.length}
            </small>
          </section>
          <section>
            <div className={s.pills}>
              <strong>
                {tr("已锁定", "Locked")} {count}
              </strong>
              <button disabled={!past.length} onClick={() => travel(false)}>
                {tr("撤销", "Undo")}
              </button>
              <button disabled={!future.length} onClick={() => travel(true)}>
                {tr("重做", "Redo")}
              </button>
              <button disabled={!count} onClick={() => commit({})}>
                {tr("全部解除", "Unlock all")}
              </button>
            </div>
            {count > 0 && (
              <div className={s.list}>
                {handClasses
                  .filter((h) => h.combos.some((c) => locks[c]))
                  .map((h) => (
                    <button
                      key={h.label}
                      onClick={() => {
                        setSelection(undefined);
                        pick(handClasses.indexOf(h));
                      }}
                    >
                      {h.label} · {h.combos.filter((c) => locks[c]).length}
                    </button>
                  ))}
              </div>
            )}
          </section>
        </aside>
      </div>
      <footer>
        {warning ? (
          <p role="alert">{warning}</p>
        ) : (
          <p role="status">
            {draft
              ? tr(
                  "锁定或还原所选比例后再应用。",
                  "Lock or revert the selected mix to apply.",
                )
              : plan.fromManual
                ? tr(
                    "将重新分配两支未锁定的手调权重。可撤销。",
                    "Reallocates unlocked manual weights on both branches. Undo is available.",
                  )
                : plan.overrides
                  ? tr(
                      "最终覆写优先，仍保留 ",
                      "Final reach overrides retained · ",
                    ) +
                    plan.overrides +
                    tr(" 项。", " combos.")
                  : tr(
                      "启发式分配 · 未锁定组合会按目标重排。",
                      "Heuristic allocation · unlocked combos adjust to meet targets.",
                    )}
          </p>
        )}
        <button
          className={s.apply}
          disabled={!result.split || !!draft || !!warning}
          onClick={submit}
        >
          {tr("应用联合行动", "Apply joint actions")}
        </button>
      </footer>
    </DialogPage>
  );
}
