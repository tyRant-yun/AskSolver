import { getProductLocale } from "../../../i18n/product-locale";
import { studyTerm, studyText } from "../../../i18n/study-copy";
import { useMemo } from "react";
import { lockPlan, type LockPlan } from "../../../../contracts/research";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { Icon } from "../../../shared/ui";
import { actionLabel } from "../action-label";
import { frequency, lockAction } from "../archive-display";
import { resumeVisit } from "../archive-visit";
import { comboKey } from "../workbench-data";
import { selectedLockCombo } from "./lock-navigation";
import { size } from "../study-file-info";
import { HelpButton, LockField } from "./LockHelp";
import { lockRate, shiftedRate } from "./lock-rates";
import { tr } from "./paired-model";
import type { Preview } from "./research";

type Draft = {
  useDecoded: boolean;
  kind: LockPlan["rule"]["kind"];
  mode: LockPlan["mode"];
  depth: number;
  rounds: string;
  action: string;
  delta: string;
  temperature: string;
  manual: { combo: string; values: Record<string, string> }[];
};

function streetStart(path: LockPlan["path"]) {
  return path.reduce<number>((depth, step, i) => typeof step === "string" ? i + 1 : depth, 0);
}

export function position(view: ArchivedStudyView, depth: number) {
  const start = streetStart(view.study.path);
  if (depth === start) return start || view.study.scope === "complete-tree" ? studyText(({3:"flopRoot",4:"turnRoot",5:"riverRoot"} as const)[view.publicBoard.length as 3|4|5]) : studyText("archiveRoot");
  const step = view.steps[depth - 1];
  const index = view.study.path[depth - 1];
  const action = typeof index === "number" ? step?.decision?.actions[index] : undefined;
  const label = action ? actionLabel(action, step.decision, getProductLocale()) : step?.action;
  return studyText("afterStep") + (depth - start) + studyText("value2") + (step?.actor === 0 ? "OOP " : "IP ") + label;
}

export function initialDraft(view: ArchivedStudyView): Draft {
  const action = view.study.actions.includes("fold") ? "fold" : view.study.actions[0];
  const current = view.menu?.find(m => m.index === view.study.actions.indexOf(action))?.frequency;
  return {
    useDecoded: false,
    depth: streetStart(view.study.path), rounds: "100", kind: "aggregate", mode: "equilibrium",
    action, delta: current != null && current > .9 ? "-10" : "10", temperature: "0.05",
    manual: [{ combo: "", values: {} }],
  };
}

function makeRule(draft: Draft): LockPlan["rule"] {
  const { kind, action, delta, temperature } = draft;
  if (kind === "manual") {
    const rows: Record<string, Record<string, number>> = {};
    for (const entry of draft.manual) {
      const combo = entry.combo.trim();
      if (!/^(?:[2-9TJQKA][cdhs]){2}$/.test(combo)) throw Error(studyText("enterExactCombosInArchiveOrderEG"));
      if (rows[combo]) throw Error(studyText("combineDuplicateComboEntries"));
      const pairs = Object.entries(entry.values).filter(([, value]) => value !== "");
      if (!pairs.length) throw Error(studyText("eachComboNeedsAtLeastOneFixedAction"));
      rows[combo] = Object.fromEntries(pairs.map(([label, value]) => [label, Number(value) / 100]));
    }
    return { kind, rows };
  }
  if (delta === "") throw Error(studyText("enterAChangeInPercentagePoints"));
  const deltaPp = Number(delta);
  return kind === "ev"
    ? { kind, action, deltaPp, temperature: Number(temperature) }
    : { kind, action, deltaPp };
}

export function referenceIssue(view: ArchivedStudyView, useDecoded: boolean) {
  const reference = view.study.lockReference;
  if (!reference || reference.policy === "unsupported")
    return studyText("nodeLockIsUnavailableForThisArchiveEncoding");
  if (reference?.policy === "decoded" && !useDecoded)
    return studyText("confirmUseOfTheDecodedStrategyFirst");
  if (reference?.policy !== "decoded" && useDecoded)
    return studyText("thisArchiveDoesNotMatchTheDecodedReference");
  return "";
}

export function planFor(view: ArchivedStudyView, draft: Draft) {
  const issue = referenceIssue(view, draft.useDecoded);
  if (issue) throw Error(issue);
  const path = view.study.path;
  const plan = lockPlan.safeParse({
    ...(draft.useDecoded ? { referencePolicy: "decoded" } : {}),
    studyId: view.identity, path, root: path.slice(0, draft.depth),
    mode: draft.mode, rounds: draft.mode === "response" ? 1 : Number(draft.rounds),
    rule: makeRule(draft),
  });
  if (!plan.success) throw Error(studyText("checkRangesCombosAndIterationCount"));
  return plan.data;
}

export function lockContext(view: ArchivedStudyView) {
  return {
    actor: view.actor ?? null, potBb: view.potBb, investedBb: view.investedBb ?? [],
    raiseMenu: view.raiseMenu, bigBlind: 100,
  };
}

function ManualRows({ view, rows, change }: {
  view: ArchivedStudyView;
  rows: Draft["manual"];
  change: (rows: Draft["manual"]) => void;
}) {
  const live = useMemo(() => new Map(
    (view.player === view.actor ? view.rows ?? [] : [])
      .filter(row => row.compatibleMass > 0 && row.allocation)
      .map(row => [row.combo, row.allocation]),
  ), [view]);
  const options = useMemo(() => Array.from(live.keys(), combo => <option key={combo} value={combo} />), [live]);
  const source = resumeVisit(view.identity, view.path.join("."));
  const selected = selectedLockCombo(view, source);
  const included = selected && rows.some(row => comboKey(row.combo) === comboKey(selected));
  return <div className="rl-lock-manual">
    <p>{studyText("enterFixedFrequenciesUnspecifiedActionsShareTheRemainder")}<HelpButton topic="manual" /></p>
    <datalist id="rl-lock-combos">{options}</datalist>
    {rows.map(({ combo, values }, i) => {
      const update = (value: Draft["manual"][number]) => change(rows.map((r, j) => j === i ? value : r));
      const current = live.get(combo);
      return <div className="rl-lock-row" key={i}>
        <label>{studyText("combos2")}{i + 1}
          <input list="rl-lock-combos" value={combo} maxLength={4} autoComplete="off"
            placeholder="AcAd" onChange={e => update({ combo: e.target.value, values })} />
        </label>
        {view.study.actions.map((label, j) => <label key={label}>
          {lockAction(label, getProductLocale(), lockContext(view))} %
          <input type="number" min="0" max="100" step="any" placeholder={current ? studyText("original2") + lockRate(current[j]) : studyText("free")}
            value={values[label] ?? ""} onChange={e => update({ combo, values: { ...values, [label]: e.target.value } })} />
        </label>)}
        <button type="button" disabled={rows.length === 1} aria-label={studyText("removeCombo") + (i + 1)}
          onClick={() => change(rows.filter((_, j) => i !== j))}><Icon name="close" size={14} /></button>
      </div>;
    })}
    <button type="button" onClick={() => change([...rows, { combo: "", values: {} }])}>{studyText("addCombo")}</button>
    {selected && <button type="button" data-use-selected-combo disabled={!!included}
      onClick={() => {
        const empty = rows.findIndex(row => !row.combo && Object.values(row.values).every(v => !v));
        const next = { combo: selected, values: {} };
        change(empty < 0 ? [...rows, next] : rows.map((row, i) => i === empty ? next : row));
      }}>
      {included ? tr("已添加", "Added") : tr("加入所选组合", "Add selected combo")} {source?.combo}
    </button>}
    {included && selected !== source?.combo && <p>
      {tr("按原档顺序填写", "Archive order")} {selected} = {source?.combo}
    </p>}
  </div>;
}

const labels: Record<Draft["kind"], string> = { aggregate: "总频率", ev: "按 EV 分配", manual: "手工组合" };

export function LockEditor({ view, draft, change, preview, busy }: {
  view: ArchivedStudyView;
  draft: Draft;
  change: (patch: Partial<Draft>) => void;
  preview?: Preview;
  busy: boolean;
}) {
  const { actions, path, lockReference } = view.study;
  const start = streetStart(path);
  const index = actions.indexOf(draft.action);
  const reference = preview?.frequencies[index] ?? view.menu?.find(m => m.index === index)?.frequency;
  const estimate = shiftedRate(reference, draft.delta);
  const target = preview ? preview.target : estimate;
  const invalid = target != null && (target < 0 || target > 1);
  const points = Number(draft.delta);
  const precise = Number.isFinite(points) && points !== 0 &&
    (Number(points.toFixed(2)) !== points || lockRate(reference) === lockRate(target));
  const manual = draft.kind === "manual";
  const aggregate = draft.kind === "aggregate";
  return <div className="rl-lock-editor">
    {lockReference?.policy === "decoded" && <div className="rl-lock-reference">
      <div id="rl-lock-precision">
        <strong>{studyText("quantizedArchive")}</strong>{studyText("preQuantizationStrategyCannotBeRecoveredPreviewAnd")}</div>
      <label>
        <input type="checkbox" checked={draft.useDecoded} disabled={busy}
          aria-describedby="rl-lock-precision" onChange={e => change({ useDecoded: e.target.checked })} />{studyText("useDecodedArchiveStrategy")}</label>
    </div>}
    {lockReference?.policy === "unsupported" && <div className="rl-lock-reference" role="alert">
      {referenceIssue(view, false)}（{lockReference.encoding}）
    </div>}
    <fieldset disabled={busy || lockReference?.policy === "unsupported"}>
      <legend>{studyText("lockRules")}<HelpButton topic="rules" /></legend>
      <div className="rl-lock-tabs">
        {(["aggregate", "ev", "manual"] as const).map(kind =>
          <button type="button" key={kind} aria-pressed={draft.kind === kind}
            onClick={() => change({ kind, mode: kind === "aggregate" ? "equilibrium" : draft.mode })}>
            {studyTerm(labels[kind])}
          </button>)}
      </div>
      <div className="rl-lock-fields">
        <LockField title={studyText("observationRoot")} topic="root">
          <select value={draft.depth} onChange={e => change({ depth: Number(e.target.value) })}>
            {Array.from({ length: path.length - start + 1 }, (_, i) => start + i).map(depth =>
              <option key={depth} value={depth}>{position(view, depth)}{depth === path.length && studyText("lockedNode")}</option>)}
          </select>
        </LockField>
        <LockField title={studyText("solveMode")} topic="mode">
          <select value={draft.mode} onChange={e => change({ mode: e.target.value === "response" ? "response" : "equilibrium" })}>
            <option value="equilibrium">{studyText("constrainedEquilibrium")}</option>
            <option value="response" disabled={aggregate}>{studyText("fixedOpponentBestResponse")}</option>
          </select>
        </LockField>
        {!manual && <>
          <LockField title={studyText("targetAction")} topic="action">
            <select value={draft.action} onChange={e => change({ action: e.target.value })}>
              {actions.map(label => <option key={label} value={label}>{lockAction(label, getProductLocale(), lockContext(view))}</option>)}
            </select>
          </LockField>
          <LockField title={studyText("changePp")} topic="delta">
            <input type="number" min="-100" max="100" step="any" value={draft.delta} aria-invalid={invalid}
              onChange={e => change({ delta: e.target.value })} />
          </LockField>
        </>}
        <LockField title={studyText("iterations2")} topic="rounds">
          <input type="number" min="1" max="1000" step="1" disabled={draft.mode === "response"}
            value={draft.mode === "response" ? 1 : draft.rounds} onChange={e => change({ rounds: e.target.value })} />
        </LockField>
        {draft.kind === "ev" && <LockField title={studyText("temperaturePotMultiples")} topic="temperature">
          <input type="number" min="0" max="100" step="any" value={draft.temperature} aria-invalid={!(Number(draft.temperature) > 0 && Number(draft.temperature) <= 100)}
            onChange={e => change({ temperature: e.target.value })} />
        </LockField>}
      </div>
      {manual && <ManualRows view={view} rows={draft.manual} change={rows => change({ manual: rows })} />}
      <p>{aggregate
        ? studyText("aggregateFrequencyUsesTheReferenceArchiveSCompatible")
        : draft.mode === "response"
          ? studyText("fixTheLockedSeatSEntireStrategyAnd")
          : studyText("bothPlayersMayOptimizeRemainingFreeActionsUntil")}</p>
      {draft.kind === "ev" && <p>{studyText("lowerTemperaturesPrioritizeCombosWithSmallerEvLoss")}</p>}
    </fieldset>
    <aside aria-label={studyText("constraintPreview")}>
      <h3>{preview ? studyText("constraintPreview") : studyText("expectedEffect")}
        <HelpButton topic="preview" />
        {preview?.referencePolicy === "decoded" && <span className="rl-lock-precision">{studyText("decodedArchiveStrategy")}</span>}
      </h3>
      {!manual && <div className="rl-lock-pair">
        <div>{studyText("current2")} {lockAction(draft.action, getProductLocale(), lockContext(view))}<strong>{lockRate(reference, precise)}</strong></div>
        <Icon name="arrow" />
        <div>{studyText("targetFrequency")}<strong>{lockRate(target, precise)}</strong></div>
      </div>}
      {!manual && invalid && <p role="alert">{tr("请调整百分点，使目标落在 0% 到 100% 之间。", "Change the points so the target is between 0% and 100%.")}</p>}
      {manual && <p>{studyText("fixActionsForEachExplicitComboWithoutAn")}</p>}
      <dl>
        <dt>{studyText("reSolveScope")}</dt><dd>{draft.depth === path.length ? studyText("startsAtLockedNode") : studyText("includesUpstreamSteps") + (path.length - draft.depth) + studyText("steps")}</dd>
        <dt>{studyText("affectedCombos")}</dt><dd>{preview ? preview.affectedCombos : "—"}</dd>
        <dt>{studyText("shareOfJointWeight")}</dt><dd>{frequency(preview?.affectedMass)}</dd>
        <dt>{studyText("frozenAncestors")}</dt><dd>{preview ? preview.frozenAncestors.map(p => position(view, p.length)).join("、") || studyText("none") : "—"}</dd>
        <dt>{studyText("nodesInWindow")}</dt><dd>{preview?.cost.nodes.toLocaleString() ?? "—"}</dd>
        <dt>{studyText("comboPairWorkUnits")}</dt><dd>{preview?.cost.pairCells.toLocaleString() ?? "—"}</dd>
        <dt>{studyText("estimatedMemory")}</dt><dd>{preview ? size(preview.cost.estimatedBytes + (preview.cost.estimatedReaderBytes ?? 0)) : "—"}</dd>
      </dl>
      <p>{draft.depth === path.length
        ? studyText("onlyTheLockAndItsDescendantsAreRe")
        : studyText("rangesBeforeTheObservationRootAreUnchangedThe")}</p>
    </aside>
  </div>;
}
