import { useMemo } from "react";
import { lockPlan, type LockPlan } from "../../../../contracts/research";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { Icon } from "../../../shared/ui";
import { actionLabel } from "../action-label";
import { frequency, lockAction } from "../archive-display";
import { size } from "../study-file-info";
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

function riverStart(path: LockPlan["path"]) {
  return path.reduce<number>((depth, step, i) => typeof step === "string" ? i + 1 : depth, 0);
}

export function position(view: ArchivedStudyView, depth: number) {
  const start = riverStart(view.study.path);
  if (depth === start) return start || view.study.scope === "complete-tree" ? "河牌起点" : "档案起点";
  const step = view.steps[depth - 1];
  const index = view.study.path[depth - 1];
  const action = typeof index === "number" ? step?.decision?.actions[index] : undefined;
  const label = action ? actionLabel(action, step.decision) : step?.action;
  return "第 " + (depth - start) + " 步后 · " + (step?.actor === 0 ? "OOP " : "IP ") + label;
}

export function initialDraft(view: ArchivedStudyView): Draft {
  const action = view.study.actions.includes("fold") ? "fold" : view.study.actions[0];
  const current = view.menu?.find(m => m.index === view.study.actions.indexOf(action))?.frequency;
  return {
    useDecoded: false,
    depth: riverStart(view.study.path), rounds: "100", kind: "aggregate", mode: "equilibrium",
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
      if (!/^(?:[2-9TJQKA][cdhs]){2}$/.test(combo)) throw Error("请按档案顺序填写实体组合，例如 AcAd。");
      if (rows[combo]) throw Error("请合并重复组合的设置。");
      const pairs = Object.entries(entry.values).filter(([, value]) => value !== "");
      if (!pairs.length) throw Error("每个组合至少要填写一个动作的固定频率。");
      rows[combo] = Object.fromEntries(pairs.map(([label, value]) => [label, Number(value) / 100]));
    }
    return { kind, rows };
  }
  if (delta === "") throw Error("请填写调整百分点。");
  const deltaPp = Number(delta);
  return kind === "ev"
    ? { kind, action, deltaPp, temperature: Number(temperature) }
    : { kind, action, deltaPp };
}

export function referenceIssue(view: ArchivedStudyView, useDecoded: boolean) {
  const reference = view.study.lockReference;
  if (reference?.policy === "unsupported")
    return "此档的策略编码暂不支持节点锁定，请选择支持的研究档。";
  if (reference?.policy === "decoded" && !useDecoded)
    return "请先确认使用存档解码策略。";
  if (reference?.policy !== "decoded" && useDecoded)
    return "当前档案与选定的解码参考不匹配。";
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
  if (!plan.success) throw Error("请检查数值范围、组合和轮数。");
  return plan.data;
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
  return <div className="rl-lock-manual">
    <p>填写固定频率（%）。空白动作分配剩余概率，全部填写时合计须为 100%。</p>
    <datalist id="rl-lock-combos">{options}</datalist>
    {rows.map(({ combo, values }, i) => {
      const update = (value: Draft["manual"][number]) => change(rows.map((r, j) => j === i ? value : r));
      const current = live.get(combo);
      return <div className="rl-lock-row" key={i}>
        <label>组合 {i + 1}
          <input list="rl-lock-combos" value={combo} maxLength={4} autoComplete="off"
            placeholder="AcAd" onChange={e => update({ combo: e.target.value, values })} />
        </label>
        {view.study.actions.map((label, j) => <label key={label}>
          {lockAction(label)}
          <input type="number" min="0" max="100" step="any" placeholder={current ? "原 " + frequency(current[j]) : "自由"}
            value={values[label] ?? ""} onChange={e => update({ combo, values: { ...values, [label]: e.target.value } })} />
        </label>)}
        <button type="button" disabled={rows.length === 1} aria-label={"删除组合 " + (i + 1)}
          onClick={() => change(rows.filter((_, j) => i !== j))}><Icon name="close" size={14} /></button>
      </div>;
    })}
    <button type="button" onClick={() => change([...rows, { combo: "", values: {} }])}>＋ 添加组合</button>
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
  const start = riverStart(path);
  const index = actions.indexOf(draft.action);
  const reference = preview?.frequencies[index] ?? view.menu?.find(m => m.index === index)?.frequency;
  const estimate = reference != null && draft.delta !== "" ? reference + Number(draft.delta) / 100 : null;
  const target = preview ? preview.target : estimate;
  const manual = draft.kind === "manual";
  const aggregate = draft.kind === "aggregate";
  return <div className="rl-lock-editor">
    {lockReference?.policy === "decoded" && <div className="rl-lock-reference">
      <div id="rl-lock-precision">
        <strong>量化存档</strong> · 无法还原量化前的原始策略。预览和求解均以存档解码策略为准。
      </div>
      <label>
        <input type="checkbox" checked={draft.useDecoded} disabled={busy}
          aria-describedby="rl-lock-precision" onChange={e => change({ useDecoded: e.target.checked })} />
        使用存档解码策略
      </label>
    </div>}
    {lockReference?.policy === "unsupported" && <div className="rl-lock-reference" role="alert">
      {referenceIssue(view, false)}（{lockReference.encoding}）
    </div>}
    <fieldset disabled={busy || lockReference?.policy === "unsupported"}>
      <legend>锁定规则</legend>
      <div className="rl-lock-tabs">
        {(["aggregate", "ev", "manual"] as const).map(kind =>
          <button type="button" key={kind} aria-pressed={draft.kind === kind}
            onClick={() => change({ kind, mode: kind === "aggregate" ? "equilibrium" : draft.mode })}>
            {labels[kind]}
          </button>)}
      </div>
      <div className="rl-lock-fields">
        <label>观察根
          <select value={draft.depth} onChange={e => change({ depth: Number(e.target.value) })}>
            {Array.from({ length: path.length - start + 1 }, (_, i) => start + i).map(depth =>
              <option key={depth} value={depth}>{position(view, depth)}{depth === path.length && "（锁点）"}</option>)}
          </select>
        </label>
        <label>求解方式
          <select value={draft.mode} onChange={e => change({ mode: e.target.value === "response" ? "response" : "equilibrium" })}>
            <option value="equilibrium">受限均衡</option>
            <option value="response" disabled={aggregate}>固定对手 · 最佳回应</option>
          </select>
        </label>
        {!manual && <>
          <label>目标动作
            <select value={draft.action} onChange={e => change({ action: e.target.value })}>
              {actions.map(label => <option key={label} value={label}>{lockAction(label)}</option>)}
            </select>
          </label>
          <label>调整（百分点）
            <input type="number" min="-100" max="100" step="any" value={draft.delta}
              onChange={e => change({ delta: e.target.value })} />
          </label>
        </>}
        <label>轮数
          <input type="number" min="1" max="1000" step="1" disabled={draft.mode === "response"}
            value={draft.mode === "response" ? 1 : draft.rounds} onChange={e => change({ rounds: e.target.value })} />
        </label>
        {draft.kind === "ev" && <label>温度（底池倍数）
          <input type="number" min="0" max="100" step="any" value={draft.temperature}
            onChange={e => change({ temperature: e.target.value })} />
        </label>}
      </div>
      {manual && <ManualRows view={view} rows={draft.manual} change={rows => change({ manual: rows })} />}
      <p>{aggregate
        ? "总频率按原档双方相容到达加权，冻结锁定席位的上游策略。对手改变打法后，实际频率可能偏离目标。"
        : draft.mode === "response"
          ? "固定锁定席位的整套策略，另一方计算一次最佳回应。"
          : "其余可用动作由双方继续优化，达到轮数后停止。"}</p>
      {draft.kind === "ev" && <p>温度越低，越优先调整 EV 损失小的组合。调整后整行策略固定。</p>}
    </fieldset>
    <aside aria-label="约束预览">
      <h3>{preview ? "约束预览" : "预期影响"}
        {preview?.referencePolicy === "decoded" && <span className="rl-lock-precision"> · 存档解码策略</span>}
      </h3>
      {!manual && <div className="rl-lock-pair">
        <div>当前{lockAction(draft.action)}<strong>{frequency(reference)}</strong></div>
        <Icon name="arrow" />
        <div>目标频率<strong>{frequency(target)}</strong></div>
      </div>}
      {manual && <p>按实体组合分别固定动作，不设总频率目标。</p>}
      <dl>
        <dt>重算范围</dt><dd>{draft.depth === path.length ? "从锁点开始" : "含上游 " + (path.length - draft.depth) + " 步"}</dd>
        <dt>涉及组合</dt><dd>{preview ? preview.affectedCombos : "—"}</dd>
        <dt>联合权重占比</dt><dd>{frequency(preview?.affectedMass)}</dd>
        <dt>冻结祖先</dt><dd>{preview ? preview.frozenAncestors.map(p => position(view, p.length)).join("、") || "无" : "—"}</dd>
        <dt>窗口节点</dt><dd>{preview?.cost.nodes.toLocaleString() ?? "—"}</dd>
        <dt>组合对计算单元</dt><dd>{preview?.cost.pairCells.toLocaleString() ?? "—"}</dd>
        <dt>预计内存</dt><dd>{preview ? size(preview.cost.estimatedBytes) : "—"}</dd>
      </dl>
      <p>{draft.depth === path.length
        ? "仅重算锁点及后续。若要观察之前的下注变化，请选更早的观察根。"
        : "观察根之前的范围保持原样。新解只覆盖所选窗口。"}</p>
    </aside>
  </div>;
}
