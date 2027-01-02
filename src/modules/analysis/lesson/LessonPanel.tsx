import {PayoffGrid} from "./PayoffGrid.tsx";
import {payoffGroups} from "./payoffs.ts";
import {decimal,readingCombo} from "../../../../contracts/research-lesson.ts";
import { useState } from "react";
import {
  cardLabels,
  openingLabels,
  type LessonRow,
  type LessonCard,
  type LessonSnapshot,
  type Opening,
} from "./model.ts";
import "./lesson.css";

function CardName({ code }: { code: string }) {
  const suits: Record<string, string> = { h: "♥", c: "♣", d: "♦", s: "♠" };
  return (
    <span className={"rl-lesson-card rl-lesson-" + code[1]} aria-label={code}>
      {code[0]}
      {suits[code[1]]}
    </span>
  );
}

function title(card:LessonCard,guided:boolean) {
  if(!guided)return cardLabels[card.kind];
  if(card.kind==="equity")return card.rows.some(r=>r.percentile!=null)?"权益曲线":"权益";
  if(card.kind==="frequency")return "行动频率";
  if(card.kind==="chance")return "发牌对照";
  return cardLabels[card.kind];
}

function readingName(value:string){
  const short=value
    .replace(/(?:[2-9TJQKA][cdhs]){2}/g, readingCombo)
    .replace("当前范围","全范围")
    .replace(/^((?:[2-9TJQKA][cdhs]){2}|全范围) 的 EV$/u,"$1 策略 EV")
    .replace(/ 走(下注|加注|跟注|过牌|弃牌)/gu," $1")
    .replace(/下注 ([\d.]+) bb（底池的 ([\d.]+)%）/gu,"下注 $2% 底池")
    .replace(/ 在此节点的权重占比/gu," · 范围占比")
    .replace(/分支中/gu," · ")
    .replace(/的 EV 贡献$/u,"");
  return short.split(/([2-9TJQKA][chds])/g).map((piece,i)=>i%2
    ?<CardName key={i} code={piece}/>:piece);
}

// Chart dimensions and scales are derived only from the authenticated
// numeric rows. Text is a label, never a data source or a command.
function GuidedReadings({rows}:{rows:readonly LessonRow[]}){
  const [point,setPoint]=useState<number>();
  const selected=rows.find(r=>r.reference===point);
  const money=rows.filter(r=>r.unit==="bb");
  const pos=Math.max(0,...money.map(r=>r.value));
  const neg=Math.max(0,...money.map(r=>-r.value));
  const span=(pos+neg)||1;
  const fractions=rows.filter(r=>r.unit!=="bb");
  const abbreviated=fractions.length>0 && fractions.every(r=>r.value<.12) && fractions.some(r=>r.value>0);
  const cap=abbreviated?Math.max(...fractions.map(r=>r.value)):1;
  const series=[...new Set(rows.map(r=>r.unit==="bb"?"bb":"%"))];
  return <div className="rl-guided-readings">
    {series.map(unit=><div key={unit} role="group" aria-label={unit==="bb"?"以大盲为单位":"百分比"}>
      {unit==="%" && abbreviated&&<small>条长按本组最大值缩放</small>}
      {rows.filter(r=>unit==="bb"?r.unit==="bb":r.unit!=="bb").map(r=>{
        const zero=unit==="bb"?neg/span:0;
        const delta=r.value/(unit==="bb"?span:cap);
        return <button key={r.reference} type="button" className="rl-guided-point"
          title={r.label+" · "+r.display} aria-expanded={selected===r}
          onClick={()=>setPoint(selected===r?undefined:r.reference)}>
          <span className="rl-guided-name">{readingName(r.label)}</span>
          <b data-negative={r.value<0||undefined}>{r.display}</b>
          <span className="rl-guided-track" aria-hidden>
            <i style={{left:Math.max(0,zero+Math.min(0,delta))*100+"%",width:Math.min(1,Math.abs(delta))*100+"%"}}
              data-negative={delta<0||undefined}/>
            {zero>0 && <em style={{left:zero*100+"%"}}/>}
          </span>
          {selected!==r && r.detail?.kind==="response" && r.detail.showMade && r.detail.made &&
            <span className="rl-response-preview">
              <span>其中对手当前</span>
              <span>领先 {decimal(r.detail.made.better)}%</span>
              <span>打平 {decimal(r.detail.made.tie)}%</span>
              <span>落后 {decimal(r.detail.made.worse)}%</span>
            </span>}
          {selected===r && <span className="rl-guided-origin">
            <span>{readingName(r.label)}</span>
            {r.detail?.kind==="response" && <span>{r.detail.subject==="range"?"该回应权重 ÷ 下注后的联合权重":"该回应权重 ÷ 相容对手总权重"}<br/>{decimal(r.value*r.detail.mass,6)} ÷ {decimal(r.detail.mass,6)} ≈ {r.display}</span>}
            {r.detail?.kind==="response" && r.detail.compatible && <span>相容且有正权重的对手组合 · {r.detail.compatible} 个</span>}
            {r.detail?.kind==="response" && r.detail.made && <span className="rl-response-made">
              <span>这项回应中的对手成牌 · 按当前牌面比较</span>
              <span>落后 {decimal(r.detail.made.worse)}%　打平 {decimal(r.detail.made.tie)}%　领先 {decimal(r.detail.made.better)}%</span>
            </span>}
            <code>[{r.reference}] {r.raw}{r.unit==="pct"?"%":r.unit==="bb"?" bb":"（比例）"} · {r.operation}</code>
          </span>}
        </button>;
      })}
    </div>)}
  </div>;
}

function EquityPoints({ rows }: { rows: readonly LessonRow[] }) {
  const points = rows.filter((r) => r.percentile != null)
    .sort((a, b) => a.percentile! - b.percentile!);
  const [selected, select] = useState<number>();
  if (points.length < 2) return null;
  const active = points.find(pt => pt.reference === selected)
    ?? points.find(pt => pt.percentile === 50) ?? points[0];
  const x = 39 + active.percentile! * 2.74;
  const y = 108 - active.value * 94;
  return (
    <figure>
      <div className="rl-equity-focus" aria-live="polite" aria-atomic="true">
        <span>{active.label} <small>[{active.reference}]</small></span>
        <strong>{active.display}</strong>
      </div>
      <svg
        viewBox="0 0 334 134"
        role="img"
        aria-label="当前范围的权益分位点，横轴为累计权重，纵轴为权益"
      >
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line
              x1="39"
              x2="313"
              y1={108 - v * 0.94}
              y2={108 - v * 0.94}
              stroke="currentColor"
              opacity=".15"
            />
            <text x="33" y={112 - v * 0.94} textAnchor="end">
              {v}%
            </text>
            <text x={39 + v * 2.74} y="126" textAnchor="middle">
              {v}%
            </text>
          </g>
        ))}
        <g stroke="var(--rl-lesson-accent)" strokeDasharray="3 3" opacity=".6">
          <line x1={x} x2={x} y1={y} y2="108" />
          <line x1="39" x2={x} y1={y} y2={y} />
        </g>
        {points.map((pt) => (
          <circle
            key={pt.reference}
            cx={39 + pt.percentile! * 2.74}
            cy={108 - pt.value * 94}
            r={pt === active ? 6 : 4}
            onClick={() => select(pt.reference)}
            style={{ cursor: "pointer" }}
            fill="var(--rl-lesson-accent)"
          >
            <title>{pt.label + " · " + pt.display}</title>
          </circle>
        ))}
      </svg>
      <div className="rl-equity-points" role="group" aria-label="查看权益分位点">
        {points.map(pt => (
          <button type="button" key={pt.reference}
            aria-label={pt.label + " " + pt.display}
            aria-pressed={pt === active} onClick={() => select(pt.reference)}>
            P{pt.percentile}
            <b>{pt.display}</b>
          </button>
        ))}
      </div>
      <figcaption>
        横轴为范围累计权重，纵轴为权益。点选查看已核验的分位点。
      </figcaption>
    </figure>
  );
}

function ReadingBars({ rows }: { rows: readonly LessonRow[] }) {
  const limit = Math.max(...rows.map((r) => Math.abs(r.value))) || 1;
  const negative = rows.some((r) => r.value < 0);
  const unitSet = new Set(rows.map((r) => (r.unit === "bb" ? "bb" : "%")));
  return (
    <ol className="rl-lesson-readings">
      {rows.map((r) => {
        const width =
          (Math.abs(r.value) / (r.unit === "bb" ? limit : 1)) *
          (negative ? 50 : 100);
        return (
          <li key={r.reference}>
            <span>
              <small>[{r.reference}]</small> {r.label}
            </span>
            <strong>{r.display}</strong>
            {unitSet.size === 1 && (
              <span
                className="rl-lesson-bar"
                data-zero={negative || undefined}
                aria-hidden
              >
                <i
                  style={{
                    width: width + "%",
                    left:
                      (negative ? (r.value < 0 ? 50 - width : 50) : 0) + "%",
                  }}
                  data-loss={r.value < 0 || undefined}
                />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// One instance per saved turn. The parent owns the actual display lifecycle.
// The sole effectful output is an index into this turn's frozen allowlist.
export function LessonPanel({
  snapshot,
  states,
  onOpen,
  stale = false,
}: {
  snapshot: LessonSnapshot;
  states?: Readonly<Partial<Record<number, Opening>>>;
  onOpen?: (index: number) => void;
  stale?: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const { cards, board, combo, seat, references } = snapshot;
  const guided=snapshot.layout==="guided";
  const holding=guided&&combo?readingCombo(combo):combo;
  const index = cards[selected] ? selected : 0;
  const card = cards[index];
  if (!card) return null;
  const plotted = card.kind === "equity" &&
    card.rows.filter(r => r.percentile != null).length >= 2;
  const other = plotted ? card.rows.filter(r => r.percentile == null) : card.rows;
  const payoffs=guided && card.kind==="contributions" ? payoffGroups(card.rows):undefined;
  const explanation=guided && ({
    "action-ev":"策略 EV 按频率加权。行动 EV 固定第一步，再沿用后续策略。",
    contributions:payoffs?"单位为 bb。每类结果发生时的平均净收益乘以发生率，得到这类结果对策略 EV 的贡献。":"每一项已经按发生概率加权，相加就是策略 EV。",
    response:"整体回应按下注范围统计，单手回应排除与手牌冲突的组合。",
    line:"绝对到达率计入发牌。行动线到达率固定已知公共牌。",
    chance:"在当前行动线下，按双方相容手牌的权重计算。",
    range:"范围占比表示组合在本方范围中的权重。",
    equity:plotted?"横轴为累计权重，纵轴为权益。点选分位查看对应读数。":null,
    frequency:null,
  })[card.kind];
  const state = stale ? "stale" : (states?.[index] ?? "inline");
  const disabled =
    stale ||
    Object.values(states ?? {}).includes("pending") ||
    state === "denied" ||
    state === "rendered" ||
    state === "stale";
  return (
    <section className="rl-lesson" data-guided={guided||undefined} aria-label="回答时的证据">
      <header>
        <strong>{guided?"解库读数":"回答快照"}</strong>
        <span>{seat === 0 ? "OOP" : "IP"}</span>
        {holding && guided && <small className="rl-guide-anchor">选中</small>}
        {holding && <span className="rl-lesson-board" aria-label={combo}>
          <CardName code={holding.slice(0, 2)} />
          <CardName code={holding.slice(2)} />
        </span>}
        <span className="rl-lesson-board">
          {board.map((c) => (
            <CardName key={c} code={c} />
          ))}
        </span>
        <small title={snapshot.path.length ? "路径 " + snapshot.path.join(" → ") : "根节点"}>
          {board.length === 3 ? "翻牌" : board.length === 4 ? "转牌" : board.length === 5 ? "河牌" : "复盘"}
          {snapshot.path.length === 0 && " · 根节点"}
        </small>
      </header>
      {cards.length > 1 ? (
        <div className="rl-lesson-tabs" role="group" aria-label="选择证据图卡">
          {cards.map((c, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={index === i}
              onClick={() => setSelected(i)}
            >
              {title(c,guided)}
            </button>
          ))}
        </div>
      ) : (
        <strong>{title(card,guided)}</strong>
      )}
      {plotted && <EquityPoints key={index} rows={card.rows} />}
      {payoffs && <div className="rl-guided-name">{payoffs.subject==="range"?"全范围":readingName(payoffs.subject)} · 从本方看</div>}
      {payoffs ? <PayoffGrid key={index} data={payoffs}/> : other.length > 0 && (guided?<GuidedReadings key={index} rows={other}/>:<ReadingBars rows={other} />)}
      {explanation && <div className="rl-guided-explain">{explanation}</div>}
      <footer>
        <span role="status" data-status={state}>
          {guided && state==="inline"?"点选读数核对来源":openingLabels[state]}
        </span>
        {card.canOpen && onOpen && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onOpen(index)}
          >
            在工作台查看来源
          </button>
        )}
      </footer>
      <details>
        <summary>核对原始读数与来源（{references.length}）</summary>
        {snapshot.path.length > 0 && <p>节点路径 {snapshot.path.join(" → ")}</p>}
        <ol className="rl-lesson-refs">
          {references.map((r) => (
            <li key={r.reference}>
              <span>
                [{r.reference}] {r.label}
              </span>
              <code>
                {r.raw} {r.unit}
                {r.detail?.kind==="payoff" && <> · 概率 {r.detail.percent}%</>}
                {r.detail?.kind==="response" && <> · 分母 {r.detail.mass}</>}
              </code>
              <small>{r.operation}</small>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
