import { useState } from "react";
import type { PairedNode, PairedResult } from "../../../../contracts/research-paired-report";
import { Board } from "../../../shared/ui";
import { archiveNumber, frequency } from "../archive-display";
import { size } from "../study-file-info";
import { label } from "./PairedPicker";
import { HelpButton } from "./LockHelp";
import { lockRate } from "./lock-rates";
import { pathLabel, seatLabel, tr } from "./paired-model";

const columns = ["source", "fixed", "baseline", "locked"] as const;
const bb = (x: number | null | undefined) => archiveNumber(x, " bb", 5);
const signed = (x: number) => (x > 0 ? "+" : "") + bb(x);
const pct = (x: number) => archiveNumber(x, "%", 6);
const ms = (x: number) => archiveNumber(x, " ms", 1);
const bound = (r: PairedResult) => r.deltaBoundsBb?.map(bb).join(" … ");
const uncertain = (r: PairedResult) => r.deltaBoundsBb && r.deltaBoundsBb[0] <= 0 && r.deltaBoundsBb[1] >= 0;
function names(response: boolean) {
  return [tr("原档", "Source"), tr("仅改锁行", "Edits only"),
    response ? tr("锁前回应", "Before BR") : tr("无锁重求", "Open solve"),
    response ? tr("锁后回应", "After BR") : tr("受限重求", "Locked solve")];
}
const status = (r: PairedResult) => r.mode === "response"
  ? tr("固定对手 · 精确最佳回应", "Frozen opponent · exact best response")
  : r.bothMet ? tr("双方重求 · 两侧达标", "Paired solve · both targets met")
    : tr("双方重求 · 未全部达标", "Paired solve · target missed");

function Overview({ r }: { r: PairedResult }) {
  const hero = r.responder;
  const response = r.mode === "response";
  const fixedGain = r.fixed.evBb[hero] - r.source.evBb[hero];
  return <>
    <div className="pl-line"><h3>{seatLabel(hero)} · {status(r)}<HelpButton topic="pairedResult" /></h3><span>{pathLabel(r.referenceRoot)} · {r.rootPotCbb} cbb</span></div>
    <div className="pl-cards">
      <div>{response ? tr("同席最佳回应差", "Same-seat BR change") : tr("策略收益差", "Profile change")}
        <strong>{signed(r.deltaBb)}</strong>{bb(r.baseline.evBb[hero])} → {bb(r.locked.evBb[hero])}</div>
      <div>{tr("应对方不调整时", "Without adaptation")}<strong>{signed(fixedGain)}</strong>
        {bb(r.source.evBb[hero])} → {bb(r.fixed.evBb[hero])}</div>
      {r.responseComparison ? <div>{tr("锁后改用最佳回应", "Adapting after lock")}
        <strong>{signed(r.responseComparison.adaptationBb)}</strong>{tr("相对仅改锁行", "Relative to edits only")}</div> :
        <div>{tr("价值差界", "Value change bounds")}<b>{bound(r)}</b>
          {uncertain(r) && <span>{tr("含零，差异未确定", "Includes zero. Direction uncertain.")}</span>}</div>}
    </div>
    {r.bothMet === false && <p role="alert">{tr("轮数上限内未全部达到目标，请按差界解读。", "Round limit reached. Interpret the bounds.")}</p>}
    <p>{tr("收益以已匹配池平分为零点。锁前后比较同一席，局部收益不能沿路径相加。",
      "Net EV is relative to half the matched pot. Compare the same seat. Do not sum local changes.")}</p>
    <div className="rl-lock-table"><table aria-label={tr("均衡与约束诊断", "Equilibrium diagnostics")}>
      <thead><tr><th>{tr("口径", "Profile")}</th><th>{tr("轮数", "Rounds")}</th>
        <th>{tr("允许动作半 NashConv", "Legal half NashConv")}</th>
        <th>{tr("解除锁定后", "Unlocked")}</th><th>{tr("训练 / 复核", "Train / check")}</th></tr></thead>
      <tbody>
        <tr><th>{tr("原档", "Source")}</th><td>{r.sourceRounds ?? "—"}</td>
          <td>{pct(r.source.halfNashConvPctPot)}</td><td>{pct(r.source.halfNashConvPctPot)}</td><td>—</td></tr>
        {([r.baseline, r.locked]).map((s, i) => <tr key={i}><th>{names(response)[i + 2]}</th>
          <td>{s.rounds}{s.targetMet === false ? tr(" · 到限", " · cap") : ""}</td>
          <td>{pct(s.restricted.halfNashConvPctPot)}</td><td>{pct(s.unlocked.halfNashConvPctPot)}</td>
          <td>{ms(s.trainingMs)} / {ms(s.convergenceMs)}</td></tr>)}
      </tbody></table></div>
    <p>{response ? tr("冻结席无法偏离，受限值接近零只说明应对已最优。", "The frozen seat cannot deviate. A small legal gap certifies only the response.")
      : tr("目标为允许动作下的半 NashConv 占根池 ", "Legal half NashConv target as a share of the root pot ") + pct(r.targetPctPot) + tr("。", ".")}
      {tr("解除锁定列评价同一策略在双方自由行动时的偏离空间。", " Unlocked tests these same profiles with both seats free.")}
      {r.qualityBasis === "gpu-checkpoint-not-evaluated" && tr(" 原 GPU 检查点没有全局评估。", " No global evaluation of the GPU checkpoint.")}</p>
  </>;
}

type Column = (typeof columns)[number];
function Metric({ name, value }: { name: string; value: (k: Column) => string }) {
  return <tr><th scope="row">{name}</th>{columns.map(k => <td key={k}>{value(k)}</td>)}</tr>;
}
function TableHeader({ response }: { response: boolean }) {
  return <thead><tr><th>{tr("指标", "Measure")}</th>{names(response).map(x => <th key={x}>{x}</th>)}</tr></thead>;
}

function HandDetail({ node, response }: { node: PairedNode; response: boolean }) {
  const [seat, choose] = useState<0 | 1>(node.actor ?? 0);
  const [index, pick] = useState(0);
  const rows = node.source.rows[seat];
  const hand = (k: Column) => node[k].rows[seat][index];
  const states = {
    live: tr("有到达", "Reached"), "board-blocked": tr("公牌阻断", "Blocked"),
    "zero-reach": tr("自身零到达", "Zero reach"), "no-opponent": tr("无相容对手", "No opponent"),
  };
  return <div className="pl-section">
    <div className="pl-line">
      <h3>{tr("条件范围", "Conditional range")}</h3>
      {([0, 1] as const).map(s => <button type="button" key={s} aria-pressed={seat === s}
        onClick={() => { choose(s); pick(0); }}>{seatLabel(s)}</button>)}
      <select aria-label={tr("实体手牌", "Individual hand")} value={index} onChange={e => pick(Number(e.target.value))}>
        {rows.map((h, i) => <option key={h.combo} value={i}>{h.combo} · {frequency(h.share)}</option>)}
      </select>
    </div>
    <div className="rl-lock-table"><table>
      <TableHeader response={response} />
      <tbody>
        <Metric name={rows[index].combo} value={k => states[hand(k).status]} />
        <Metric name={tr("自身到达权重", "Own reach weight")} value={k => archiveNumber(hand(k).reach, "", 6)} />
        <Metric name={tr("相容联合权重", "Joint mass")} value={k => archiveNumber(hand(k).jointMass, "", 6)} />
        <Metric name={tr("条件范围占比", "Range share")} value={k => frequency(hand(k).share)} />
        <Metric name={tr("手牌 EV", "Hand EV")} value={k => bb(hand(k).evBb)} />
        {seat === node.actor && node.actions.map((a, i) => <Metric key={a} name={label(a)} value={k =>
          lockRate(hand(k).strategy?.[i]) + " · " + bb(hand(k).actionEvBb?.[i])} />)}
      </tbody>
    </table></div>
    <p>{tr("占比按双方相容到达归一。动作列为该手策略与动作 EV。零到达时策略可存在，条件 EV 未定义。",
      "Shares normalize joint reach after card removal. Actions show strategy and action EV. An unreached hand may have a policy but no conditional EV.")}</p>
  </div>;
}

function NodeDetail({ node: n, r }: { node: PairedNode; r: PairedResult }) {
  const response = r.mode === "response";
  return <>
    <div className="pl-spot">
      <Board cards={n.board} small />
      <strong>{n.actor == null ? (n.kind === "chance" ? tr("发牌", "Deal") : tr("终局", "Terminal")) : seatLabel(n.actor)}</strong>
      <span>{tr("底池 ", "Pot ")}{n.potCbb} cbb · {tr("待跟 ", "Call ")}{n.callCbb} cbb</span>
      <span>{tr("已付 ", "Paid ")}{n.paidCbb.join(" / ")} cbb</span>
    </div>
    <div className="rl-lock-table"><table aria-label={tr("策略与到达", "Strategy and reach")}>
      <TableHeader response={response} />
      <tbody>
        <Metric name={tr("从观察根到达", "Reach from root")} value={k => frequency(n[k].reach)} />
        <Metric name={seatLabel(r.responder) + " EV"} value={k => bb(n[k].evBb[r.responder])} />
        {n.actions.map((a, i) => <Metric key={a} name={label(a)} value={k => lockRate(n[k].frequencies?.[i])} />)}
        {n.actions.map((a, i) => <Metric key={a} name={tr("原权重 · ", "Source mix · ") + label(a)}
          value={k => lockRate((k === "source" ? n.source.frequencies : n[k].onReference)?.[i])} />)}
      </tbody>
    </table></div>
    {n.actor != null && <p>{tr("动作频率按各策略下实际到达加权。原权重行固定原档双方范围，显示纯策略变化。阻断或上游调整可能令两者不同。",
      "Action rates use each actual reach. Source mix holds both original ranges constant. Card removal and upstream play can change the weights.")}</p>}
    {n.kind === "chance" && <details><summary>{tr("各张后续牌条件概率", "Conditional card probabilities")}</summary>
      <div className="rl-lock-table"><table><TableHeader response={response} /><tbody>
        {Object.keys(n.source.deals ?? {}).map(card =>
          <Metric key={card} name={card} value={k => frequency(n[k].deals?.[card])} />)}
      </tbody></table></div></details>}
    <HandDetail node={n} response={response} />
  </>;
}

export function PairedComparison({ result: r }: { result: PairedResult }) {
  const [index, setIndex] = useState(0);
  return <div className="pl-comparison">
    <Overview r={r} />
    <section className="pl-section">
      <div className="pl-line">
        <h3>{tr("节点对照", "Compare nodes")}</h3>
        <select aria-label={tr("对比节点", "Comparison node")} value={index} onChange={e => setIndex(Number(e.target.value))}>
          {r.nodes.map((n, i) => <option key={i} value={i}>
            {i === 0 ? tr("观察根", "Root") + " · " : ""}{pathLabel(n.path)} · {n.board.join(" ")}
          </option>)}
        </select>
      </div>
      <NodeDetail key={index} node={r.nodes[index]} r={r} />
    </section>
    <details className="pl-section"><summary>{tr("耗时与证据身份", "Performance and provenance")}</summary>
      <p>{r.cost.nodes.toLocaleString()} {tr("节点", "nodes")} · CPU FP64 · {tr("预估 ", "Estimate ")}
        {size(r.cost.estimatedBytes + r.cost.estimatedReaderBytes)} · VRAM 0</p>
      <p>{tr("读档 ", "Open ")}{ms(r.openMs)} · {tr("建窗 ", "Build ")}{ms(r.buildMs)} ·
        {tr(" 报告 ", " Report ")}{ms(r.reportMs)} · {tr(" 进程内 ", " Worker ")}{ms(r.workerMs)}</p>
      <p>{tr("作业 ", "Job ")}{r.jobId}<br />Core {r.engineCommit}<br />
        {tr("原档 ", "Source ")}{r.referenceStudyId}<br />SHA-256 {r.evidenceSha256}</p>
    </details>
  </div>;
}

// Match the native host's existing Markdown export contract. Preserve all
// decimals and evidence, including a missed target and unreachable outcomes.
export function pairedMarkdown(r: PairedResult) {
  const s = r.responder;
  const response = r.mode === "response";
  return [
    "# AskSolver · " + tr("节点锁定配对实验", "Paired Node Lock"),
    "", status(r) + " · " + seatLabel(s) + " · " + r.rootBoard.join(" ") + " · " + r.rootPotCbb + " cbb",
    "", tr("观察根 ", "Root ") + pathLabel(r.referenceRoot) + " · " + r.cost.nodes + tr(" 节点", " nodes") + " · CPU FP64",
    "", tr("净收益以已匹配池平分为零点，100 cbb = 1 bb。空值表示不适用或无条件到达。",
      "Net EV is relative to half the matched pot. 100 cbb = 1 bb. Null means inapplicable or unreached."),
    "", "| " + tr("指标", "Metric") + " | " + names(response).join(" | ") + " |",
    "|---|---:|---:|---:|---:|", "| " + seatLabel(s) + " EV | " + columns.map(k => bb(r[k].evBb[s])).join(" | ") + " |",
    "", (response ? tr("同席最佳回应差 ", "Same-seat BR change ") : tr("双侧重求差 ", "Paired change ")) + signed(r.deltaBb),
    r.responseComparison ? tr("干预后调整增益 ", "Adaptation gain ") + signed(r.responseComparison.adaptationBb) :
      tr("价值差界 ", "Bounds ") + bound(r) + (uncertain(r) ? tr(" · 差异未确定", " · Uncertain direction") : ""),
    "", tr("原档、锁后受限、解除约束半 NashConv 占根池 ", "Half NashConv of root pot, source / restricted / unlocked ") +
      [r.source, r.locked.restricted, r.locked.unlocked].map(a => pct(a.halfNashConvPctPot)).join(" / "),
    "", tr("锁后受限诊断只适用于允许动作。归档策略、发牌与逐组合到达见下方证据。",
      "The restricted gap applies only to legal deviations. Policies, deals and per-hand reach follow."),
    "", "## " + tr("完整作业回执", "Complete receipt"), "", "SHA-256 " + r.evidenceSha256, "",
    "```json", JSON.stringify(r), "```", "",
  ].join("\n");
}
