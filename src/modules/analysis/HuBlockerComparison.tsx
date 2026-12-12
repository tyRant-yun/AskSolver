import { useMemo, useState } from "react";
import { ComboCards } from "../../shared/ui";
import { actionLabel, type ActionSizeContext } from "./action-label";
import { actorBlockerEffect, comboCards } from "./hu-action-facets";
import type { RangeDistributionRow } from "./range-distribution";
import { comboKey } from "./workbench-data";
import "./hu-blocker.css";

type Props = {
  hands: readonly RangeDistributionRow[];
  opponents: readonly RangeDistributionRow[];
  hero: string;
  board: readonly string[];
  actions: readonly string[];
  sizeContext?: ActionSizeContext;
  inspect: (combo: string) => void;
};
const pct = (value: number) => (value * 100).toFixed(1) + "%";
const points = (v: number) => Math.abs(v) < .0005 ? "0.0" : (v > 0 ? "+" : "") + (100 * v).toFixed(1);

export function HuBlockerComparison({hands, opponents, hero, board, actions, sizeContext, inspect}: Props) {
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const eligible = useMemo(() => {
    const seen = new Set<string>();
    return hands.filter(row => {
      const cards = comboCards(row.combo);
      if (!cards || cards.some(c => board.includes(c)) || !(Number.isFinite(row.conditionalProbability) && (row.conditionalProbability ?? 0) > 0)) return false;
      const key = comboKey(row.combo);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a,b) => b.conditionalProbability! - a.conditionalProbability!);
  }, [hands, board]);

  // Bound the cross-product for wide ranges. Ranking is local to the reported batch.
  const batch = Math.max(16, Math.min(96, Math.floor(32000 / Math.max(1, opponents.length))));
  const offset = page * batch < eligible.length ? page * batch : 0;
  const ranked = useMemo(() => eligible.slice(offset, offset + batch).flatMap(row => {
    const effect = actorBlockerEffect(opponents, row.combo, board, actions.length);
    if (!effect) return [];
    const peak = effect.actions.reduce((best, v, i) => Math.abs(v.delta) > Math.abs(effect.actions[best].delta) ? i : best, 0);
    return [{combo:row.combo, effect, peak, shift:effect.actions[peak].delta}];
  }).sort((a,b) => Math.abs(b.shift) - Math.abs(a.shift)), [eligible, offset, batch, opponents, board, actions.length]);
  const current = eligible.find(h => comboKey(h.combo) === comboKey(hero));
  const focus = current?.combo ?? ranked[0]?.combo;
  const result = ranked.find(r => r.combo === focus)?.effect ?? (focus && actorBlockerEffect(opponents, focus, board, actions.length));
  const paged = eligible.length > batch;

  if (!eligible.length) return <div className="hu-empty">此节点没有可达的非行动方手牌。</div>;
  return <div className="hu-blocker">
    {result && focus ? <>
      <div className="hu-inspector-label"><b>{focus} · 对手行动变化</b>
        <small>固定对手策略，排除冲突组合（占对手到达权重 {pct(result.rawExcludedFraction)}）。差值单位为百分点。</small>
      </div>
      <table aria-label="真实阻挡效应">
        <thead><tr><th>对手行动</th><th>基线</th><th>条件后</th><th>差值</th></tr></thead>
        <tbody>{result.actions.map((v,i) => <tr key={actions[i]}><td>{actionLabel(actions[i],sizeContext)}</td><td>{pct(v.baseline)}</td><td>{pct(v.conditioned)}</td><td>{points(v.delta)} 点</td></tr>)}</tbody>
      </table>
    </> : <p>对手策略或兼容权重不足，不能计算此手的变化。</p>}
    {eligible.length === 1 ? <p>此节点只有一手可达的非行动方手牌。</p> : <>
      <div className="hu-inspector-label"><b>手牌对照 · {eligible.length} 手可达</b>
        <small>{paged && "按到达概率分组，本组 " + (offset + 1) + "–" + Math.min(offset+batch,eligible.length) + "。"}{ranked.length} 手可比较，按单项最大变化幅度排序。点选查看上方明细。</small>
      </div>
      <div className="hu-blocker-list">
        {ranked.slice(0, expanded ? ranked.length : 6).map(r =>
          <button type="button" key={r.combo} aria-pressed={r.combo === focus} onClick={() => inspect(r.combo)}>
            <ComboCards combo={r.combo} />
            <span>{Math.abs(r.shift)<.0005 ? "无明显变化" : actionLabel(actions[r.peak], sizeContext)}</span><b>{points(r.shift)} 点</b>
          </button>)}
      </div>
      <div className="hu-blocker-options">
        {ranked.length > 6 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "收起" : "展开本组 " + ranked.length + " 手"}</button>}
        {paged && <><button disabled={!offset} onClick={() => {setPage(page-1);setExpanded(false)}}>上一组</button><button disabled={offset + batch >= eligible.length} onClick={() => {setPage(page+1);setExpanded(false)}}>下一组</button></>}
      </div>
    </>}
  </div>;
}