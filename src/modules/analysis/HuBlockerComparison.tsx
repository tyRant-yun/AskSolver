import { formatStrategyProbability } from "./probability-display";
import { formatProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyText } from "../../i18n/study-copy";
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
const pct = (value: number) => formatProbability(value,{digits:1});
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

  if (!eligible.length) return <div className="hu-empty">{studyText("noReachableHandsForTheNonActingPlayer")}</div>;
  return <div className="hu-blocker">
    {result && focus ? <>
      <div className="hu-inspector-label"><b>{focus}{studyText("opponentActionChange")}</b>
        <small>{studyText("opponentStrategyHeldFixedRemovingIncompatibleCombosShare")}{pct(result.rawExcludedFraction)}{studyText("differencesInPercentagePoints")}</small>
      </div>
      <table aria-label={studyText("cardRemovalEffects")}>
        <thead><tr><th>{studyText("opponentAction")}</th><th>{studyText("baseline")}</th><th>{studyText("conditional")}</th><th>{studyText("difference")}</th></tr></thead>
        <tbody>{result.actions.map((v,i) => <tr key={actions[i]}><td>{actionLabel(actions[i],sizeContext, getProductLocale())}</td><td>{formatStrategyProbability(v.baseline,{digits:1})}</td><td>{formatStrategyProbability(v.conditioned,{digits:1})}</td><td>{points(v.delta)}{studyText("pp")}</td></tr>)}</tbody>
      </table>
    </> : <p>{studyText("insufficientOpponentStrategyOrCompatibleWeightToEvaluate")}</p>}
    {eligible.length === 1 ? <p>{studyText("onlyOneReachableHandForTheNonActing")}</p> : <>
      <div className="hu-inspector-label"><b>{studyText("compareHands")}{eligible.length}{studyText("reachableHands")}</b>
        <small>{paged && studyText("groupedByReachProbability") + (offset + 1) + "–" + Math.min(offset+batch,eligible.length) + "。"}{ranked.length}{studyText("comparableHandsSortedByLargestActionShiftSelect")}</small>
      </div>
      <div className="hu-blocker-list">
        {ranked.slice(0, expanded ? ranked.length : 6).map(r =>
          <button type="button" key={r.combo} aria-pressed={r.combo === focus} onClick={() => inspect(r.combo)}>
            <ComboCards combo={r.combo} />
            <span>{Math.abs(r.shift)<.0005 ? studyText("noMaterialChange") : actionLabel(actions[r.peak], sizeContext, getProductLocale())}</span><b>{points(r.shift)}{studyText("pp")}</b>
          </button>)}
      </div>
      <div className="hu-blocker-options">
        {ranked.length > 6 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? studyText("collapse") : studyText("expandGroup") + ranked.length + studyText("hands")}</button>}
        {paged && <><button disabled={!offset} onClick={() => {setPage(page-1);setExpanded(false)}}>{studyText("previousGroup")}</button><button disabled={offset + batch >= eligible.length} onClick={() => {setPage(page+1);setExpanded(false)}}>{studyText("nextGroup")}</button></>}
      </div>
    </>}
  </div>;
}