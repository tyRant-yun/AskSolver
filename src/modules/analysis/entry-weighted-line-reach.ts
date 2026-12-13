import type { ActionLineReach } from "./action-line-reach";
import { comboHand } from "./workbench-data";

const physicalDeck = [..."23456789TJQKA"].flatMap(rank => [..."cdhs"].map(suit => rank + suit));
const physicalCards = new Set(physicalDeck);
const comboKey = (a:string,b:string) => a<b ? a+b : b+a;

type OwnReachRow = { combo: string; ownReachWeight: number };

/**
 * Average absolute own reach over every physically legal combo of the class,
 * not just the survived range. No opposing weights, chance rate, or renormalization.
 * Call only once a source has attested absolute entry weights.
 */
export function entryWeightedLineReach(
  rows: readonly OwnReachRow[],
  board: readonly string[],
): ActionLineReach | undefined {
  const blocked = new Set(board);
  if (blocked.size!==board.length || board.length<3 || board.length>5 ||
      board.some(card=>!physicalCards.has(card))) return;
  const byCombo=new Map<string,number>();
  for (const row of rows) {
    const [a,b] = [row.combo.slice(0,2),row.combo.slice(2)];
    if (!physicalCards.has(a)||!physicalCards.has(b)||a===b||blocked.has(a)||blocked.has(b)) return;
    const key=comboKey(a,b);
    if(byCombo.has(key)||!Number.isFinite(row.ownReachWeight)||row.ownReachWeight<0||row.ownReachWeight>1) return;
    byCombo.set(key,row.ownReachWeight);
  }
  const legal=physicalDeck.filter(card=>!blocked.has(card));
  const classes=new Map<string,{sum:number; count:number}>();
  for(let i=0;i<legal.length;i++)for(let j=i+1;j<legal.length;j++){
    const key=comboKey(legal[i],legal[j]);
    const hand=comboHand(key);
    let item=classes.get(hand);
    if(!item)classes.set(hand,item={sum:0,count:0});
    item.count++;
    item.sum+=byCombo.get(key)??0;
  }
  return Object.fromEntries([...classes].map(([hand,{sum,count}])=>[hand,sum/count]));
}

/** Undo the river worker's constant seat normalization, not the play on this line. */
export function restoreRiverEntryWeight(
  normalizedReach: number,
  entryMass: number | undefined,
): number | undefined {
  if (entryMass === undefined || !Number.isFinite(entryMass) || entryMass <= 0 ||
      !Number.isFinite(normalizedReach) || normalizedReach < 0) return;
  const weight = normalizedReach * entryMass;
  // Permit arithmetic roundoff only, not invalid archive/worker data.
  if (weight <= 1 + 1e-10) return Math.min(weight, 1);
}

export function formatEntryReach(value:number|null) {
  if(value===null||!Number.isFinite(value)) return "\u2014";
  const percent=value*100;
  if(percent>0&&percent<0.01-1e-12) return "<0.01%";
  return percent.toFixed(2).replace(/\.00$/,"")+"%";
}
