import { useState } from "react";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import type { PairedPreview } from "../../../../contracts/research-paired-report";
import { archiveNumber, frequency } from "../archive-display";
import { size } from "../study-file-info";
import { PairedPicker, label } from "./PairedPicker";
import { HelpButton, LockField } from "./LockHelp";
import { lockRate } from "./lock-rates";
import { at, bookmark, pathLabel, rootChoices, seatLabel, spotName, tr, under, type Settings, type Sheet } from "./paired-model";

type Props = {
  anchor: ArchivedStudyView;
  sheet: Sheet;
  change: (next: Sheet) => void;
  undo: () => void;
  canUndo: boolean;
  settings: Settings;
  setup: (patch: Partial<Settings>) => void;
  dirty: boolean;
  mark: (pending: boolean) => void;
};

export function PairedEditor({ anchor, sheet, change, undo, canUndo, settings, setup, dirty, mark }: Props) {
  const [cursor, navigate] = useState(() => bookmark(anchor));
  const { root, mode } = settings;
  const choices = rootChoices(anchor.study.path);
  const start = bookmark(anchor);
  const covered = [...sheet.points, ...sheet.observe].every(p => under(root, p.path));
  return <div className="pl-editor">
    <PairedPicker key={JSON.stringify(cursor.path)} anchor={anchor} cursor={cursor} sheet={sheet}
      update={change} navigate={navigate} dirty={dirty} mark={mark} />
    <aside>
      <div className="pl-line">
        <h3>{tr("实验设置", "Experiment")}<HelpButton topic="cost" /></h3>
        <button type="button" disabled={!canUndo || dirty} onClick={undo}>{tr("撤销上次修改", "Undo last edit")}</button>
      </div>
      <LockField title={tr("观察根 · 之前的策略固定", "Root · earlier play stays fixed")} topic="pairedRoot">
        <select value={root.length} onChange={e => setup({ root: anchor.study.path.slice(0, Number(e.target.value)) })}>
          {choices.map(path => <option key={path.length} value={path.length}>
            {spotName(start, path.length)}{path.length === anchor.study.path.length ? tr(" · 入口", " · Entry") : ""}
          </option>)}
        </select>
      </LockField>
      {!covered && <p role="alert">{tr("所选节点超出范围，请选择更早的根。", "Select an earlier root to cover all nodes.")}</p>}
      <div className="rl-lock-caption">{tr("求解方式", "Method")}<HelpButton topic="pairedMode" /></div>
      <div className="rl-lock-tabs" role="group" aria-label={tr("求解方式", "Method")}>
        <button type="button" aria-pressed={mode === "response"} onClick={() => setup({ mode: "response" })}>
          {tr("固定对手", "Freeze opponent")}</button>
        <button type="button" aria-pressed={mode === "equilibrium"} onClick={() => setup({ mode: "equilibrium" })}>
          {tr("双方重求", "Re-solve both")}</button>
      </div>
      {mode === "response" ? <p>{tr("未指定频率按原策略比例补齐。对手其余行为固定，比较同一席锁前后的最佳回应。",
        "Complete residual frequencies in proportion to the original strategy. Compare best responses against both frozen opponents.")}</p> : <>
        <div className="pl-inputs">
          <LockField title={tr("每侧轮数上限", "Rounds per run")} topic="pairedRounds">
            <input type="number" min="1" max="4096" value={settings.rounds}
              onChange={e => setup({ rounds: e.target.value })} />
          </LockField>
          <LockField title={tr("目标占根池 %", "Target % of pot")} topic="target">
            <input type="number" min="0" max="100" step="any" value={settings.target}
              aria-invalid={!(Number(settings.target) > 0 && Number(settings.target) <= 100)}
              onChange={e => setup({ target: e.target.value })} />
          </LockField>
        </div>
        <p>{tr("分别从头求无锁与受限策略。自由频率由求解决定，目标按各自允许动作的半 NashConv 检查。",
          "Fresh open and constrained solves optimize free actions. Check half NashConv on each legal action set.")}</p>
      </>}
      <div className="pl-section">
        <h3>{tr("锁定点", "Locks")} · {sheet.points.length}/8<HelpButton topic="points" /></h3>
        {!sheet.points.length && <p>{tr("选择要锁定的组合，输入百分比后应用。可以沿行动线继续添加同席锁点。",
          "Choose hands, enter percentages and apply. Follow the line to add more locks on the same seat.")}</p>}
        {sheet.points.map((p, i) => <div className="pl-entry" key={JSON.stringify(p.path)}>
          <div className="pl-line">
            <button type="button" aria-pressed={at(p.path, cursor.path)} disabled={dirty} onClick={() => navigate(p)}>
              {seatLabel(p.actor)} · {spotName(p)} · {Object.keys(p.rows).length}{tr(" 手", " hands")}
            </button>
            <button type="button" disabled={dirty} onClick={() => change({ ...sheet, points: sheet.points.filter(x => x !== p) })}
              aria-label={tr("移除锁定点 ", "Remove lock ") + (i + 1)}>{tr("移除", "Remove")}</button>
          </div>
          <details><summary>{tr("逐手频率", "Per-hand frequencies")}</summary>
            {Object.entries(p.rows).map(([combo, row]) => <div key={combo} className="pl-row">
              <b>{combo}</b><span>{Object.entries(row).map(([k, prob]) => label(k) + " " + lockRate(prob, true)).join(" · ")}</span>
              <button type="button" aria-label={tr("移除 ", "Remove ") + combo} disabled={dirty} onClick={() => {
                const rows = { ...p.rows };
                delete rows[combo];
                change({ ...sheet, points: sheet.points.map(x => x === p ? { ...p, rows } : x).filter(x => Object.keys(x.rows).length) });
              }}>×</button>
            </div>)}
          </details>
        </div>)}
      </div>
      <div className="pl-section">
        <h3>{tr("附加观察", "Observations")} · {sheet.observe.length}/8<HelpButton topic="observe" /></h3>
        {!sheet.observe.length && <p>{tr("根和锁点自动对比。可加入发牌点及后续节点。", "Root and locks are included. Add deals and downstream nodes.")}</p>}
        {sheet.observe.map(p => <div className="pl-line" key={JSON.stringify(p.path)}>
          <button type="button" disabled={dirty} onClick={() => navigate(p)}>{spotName(p)}</button>
          <button type="button" disabled={dirty} onClick={() => change({ ...sheet, observe: sheet.observe.filter(x => x !== p) })}>
            {tr("移除", "Remove")}</button>
        </div>)}
      </div>
    </aside>
  </div>;
}

export function Preflight({ review: r }: { review: PairedPreview }) {
  const { cost: c } = r;
  return <div className="pl-check">
    <div className="pl-line">
      <h3>{tr("确认配对实验", "Review experiment")} · {r.mode === "response" ? tr("固定对手", "Frozen opponent") : tr("双方重求", "Paired solve")}
        <HelpButton topic="cost" /></h3>
      <span>{tr("应对方 ", "Responder ")}{r.actor ? "OOP" : "IP"} · CPU FP64</span>
    </div>
    <div className="pl-cards">
      <div>{tr("完整物理节点", "Physical nodes")}<strong>{c.nodes.toLocaleString()}</strong>{c.pairCells.toLocaleString()} {tr("节点私牌对", "node pairs")}</div>
      <div>{tr("预估总内存", "Estimated memory")}<strong>{size(c.estimatedBytes + c.estimatedReaderBytes)}</strong>
        {tr("含读器 ", "Reader ")}{size(c.estimatedReaderBytes)} · VRAM 0</div>
      <div>{tr("每侧轮数上限", "Rounds per run")}<strong>{c.rounds}</strong>
        {r.mode === "response" ? tr("精确最佳回应", "Exact best response") : tr("目标 ", "Target ") + r.targetPctPot + "%"}</div>
    </div>
    {c.traversal && <p>{tr("物理组合宽度 ", "Range widths ")}{c.traversal.widths.join(" × ")} ·
      {tr(" 总工作量 ", " Total work ")}{c.work.toLocaleString()} ·
      {tr(" 其中展开 ", " Including traversal ")}{c.traversal.work.toLocaleString()}</p>}
    <p>{tr("根", "Root")} {pathLabel(r.referenceRoot)} · {r.rootBoard.join(" ")} · {r.rootPotCbb} cbb ·
      {tr(" 有效后手 ", " Effective stack ")}{r.effectiveStackCbb} cbb · {tr("预计报告 ", "Estimated report ")}{size(c.estimatedArchiveBytes)}</p>
    <p>{tr("原档只读。此作业保留对比和证据，不覆盖原策略。零到达位置不显示条件收益。100 cbb = 1 bb。",
      "The source stays read-only. This job saves comparisons and evidence. No conditional value at zero reach. 100 cbb = 1 bb.")}</p>
    {r.constraints.map((point, i) => <section className="pl-section" key={i}>
      <h3>{seatLabel(point.actor)} · {pathLabel(point.path)} · {point.board.join(" ")}</h3>
      <p>{tr("底池 ", "Pot ")}{point.potCbb} cbb · {tr("待跟 ", "Call ")}{point.callCbb} cbb ·
        {tr(" 原档到达 ", " Source reach ")}{frequency(point.referenceReach)} ·
        {tr(" 选中权重 ", " Affected mass ")}{frequency(point.affectedMass)}</p>
      <div className="rl-lock-table"><table><thead><tr><th>{tr("组合", "Hand")}</th>
        {point.actions.map(a => <th key={a}>{label(a)}</th>)}</tr></thead>
        <tbody>{point.rows.map(row => {
          const rule = i ? r.plan.paired?.extra[i - 1].rows : r.plan.rule.kind === "manual" ? r.plan.rule.rows : undefined;
          return <tr key={row.combo}><th>{row.combo}{row.uniformRemainder && " *"}</th>
            {point.actions.map((a, index) => <td key={a}>
              {lockRate(row.reference[index])} → {rule && a in rule[row.combo] ? <b>{lockRate(row.fixed[index], true)}</b> :
                r.mode === "response" ? lockRate(row.fixed[index]) : tr("自由", "Free")}
            </td>)}
          </tr>;
        })}</tbody></table></div>
      {point.rows.some(row => row.uniformRemainder) && <p>{tr("* 原档可分配动作均为零，固定对照均分余量。", "* No original free mass. The frozen control shares the remainder equally.")}</p>}
    </section>)}
    <p>{tr("策略 ", "Policy ")}{r.referencePolicySha256.slice(0, 12)} · Core {r.engineCommit.slice(0, 10)} ·
      {tr(" 预检 ", " Preflight ")}{archiveNumber(r.workerMs, " ms", 1)} · {tr("15 分钟内有效", "Valid for 15 minutes")}</p>
  </div>;
}
