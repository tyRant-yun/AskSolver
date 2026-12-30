import { z } from "zod";
import { type askAgent } from "../../contracts/research-agent.ts";
import { cardFacts } from "../../contracts/research-card-facts.ts";
import { ledgerFacts } from "../../contracts/research-ledger.ts";
import { researchFocus, type ResearchFocus } from "../../contracts/research.ts";
import { studyNode, studyRange } from "../../contracts/solver/offline-study.ts";
import { comboHand, comboKey } from "../../src/modules/analysis/workbench-data.ts";
import { specifiedTarget } from "./action-coach-coverage.ts";
import { type ValuePolicy } from "./coach-value-policy.ts";
import { evidenceIdentity, sameImmutable } from "./turn-recovery.ts";

type Question = z.infer<typeof askAgent>;
type Dict = Record<string, unknown>;
const obj = (x: unknown): Dict =>
  x && typeof x === "object" && !Array.isArray(x) ? x as Dict : {};
const equal = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
const pct = (n: number) => Number((100 * n).toPrecision(10));
const seat = (s: number) => s === 0 ? "OOP" : "IP";
const classRow = studyRange.shape.classes.valueType;
const comboRow = studyRange.shape.rows.element;

// This is a display projection. Full identities, traces and numeric rows stay
// on the host. Never reconstruct a menu from the board or a pot from a bet.
export function position(
  data: unknown,
  rules: ValuePolicy,
  expected?: ResearchFocus,
) {
  const r = obj(data), source = obj(r.node ?? data), facts = obj(r.facts);
  const id = evidenceIdentity(data);
  const n = studyNode.safeParse(source).data;
  const focus = researchFocus.safeParse(r.focus).data;
  if (!id || !n || source.studyId !== id.studyId || n.gameId !== id.gameId ||
      source.contextId !== id.contextId || n.kind !== id.kind || n.actor !== id.actor ||
      !equal(n.board,id.board) || !equal(n.path,id.path) || !equal(n.actions,id.actions) ||
      (expected && !equal(researchFocus.parse(expected),focus)) ||
      (focus && (focus.studyId !== id.studyId || focus.seat !== id.seat || !equal(focus.path,id.path))) ||
      (r.seat !== undefined && r.seat !== id.seat)) return;
  const ledger = ledgerFacts.safeParse(source.ledgerFacts).data;
  const verifiedLedger = ledger?.status === "verified" && ledger.actor === n.actor &&
    ledger.potBb === n.potBb && ledger.actions.length === n.actions.length &&
    ledger.actions.every((a,i) => a.action === n.actions[i] && a.index === i) ? ledger : undefined;
  const actions = n.actions.map((action, i): {
    action: string; allIn?: true; potPct?: number | null; basis?: "current-pot" | "pot-after-call";
  } => {
    const a = verifiedLedger?.actions[i];
    const bet = action.startsWith("bet-to:");
    if (!bet && !action.startsWith("raise-to:")) return { action };
    const basis = bet ? "current-pot" : "pot-after-call";
    const remaining = verifiedLedger?.remainingStacksBb?.[id.seat];
    const allIn = a?.allIn === true && n.actor === id.seat && a.addedBb != null && remaining != null &&
      Math.abs(a.addedBb - remaining) < 1e-8;
    return { action, ...(allIn ? {allIn:true as const} : {}),
      potPct: a?.relativePotBasis === basis && a.relativePotFraction !== null
      ? pct(a.relativePotFraction) : null, basis };
  });
  function vector(v: number[] | null | undefined) {
    return n && n.absoluteReach > 0 && v?.length && v.length === actions.length &&
      Math.abs(v.reduce((x,y) => x+y,0)-1) <= 0.0001 ? v.map(pct) : null;
  }
  const row = comboRow.safeParse(facts.combo ?? data).data;
  if (focus?.combo && (!row || comboKey(row.combo) !== comboKey(focus.combo))) return;
  const cards = cardFacts.safeParse(facts.cardFacts ?? r.cardFacts).data;
  const category = row && cards && cards.combo === row.combo && equal(cards.board,n.board)
    ? cards.classification : undefined;
  const playable = row && !row.blocked && row.jointMass > 0 && n.absoluteReach > 0;
  const acting = n.actor === id.seat;
  const values = playable && ["archived-ready","fixed-policy-ready"].includes(id.valueAvailability);
  const combo = row && {
    cards: row.combo,
    status: row.blocked ? "blocked" : !playable ? "zero-reach" : !acting ? "not-actor" : "available",
    made: category?.made, draws: category?.draws,
    strategyPct: playable && acting ? vector(row.strategy) : null,
    ...(rules.ev.show && rules.ev.access !== "none" ? {
      evBb: values ? row.ev : null,
      actionEvBb: values && acting && row.actionEv?.length === actions.length ? row.actionEv : null,
    } : {}),
    ...(rules.eq.show && rules.eq.access !== "none"
      ? { eqPct: values && row.eq !== null ? pct(row.eq) : null } : {}),
  };
  const className = focus?.hand ?? obj(r.handCardFacts).hand;
  const hand = typeof className === "string"
    ? classRow.safeParse(facts.hand ?? obj(r.classes)[className]).data : undefined;
  const assessment = obj(source.assessment);
  const quality = source.harnessSourceQuality === "not-evaluated" ? "not-evaluated" :
    assessment.audited === true && assessment.scoreSource !== "training" && typeof assessment.targetMet === "boolean"
      ? assessment.targetMet ? "met" : "unmet" : "unknown";
  const view = {
    path:id.path, board:id.board, line:facts.line ?? r.confirmedLine,
    panel:focus?.panel, seat:id.seat, actor:n.actor, kind:n.kind,
    potBb:n.potBb, callBb:verifiedLedger?.callCostBb ?? null,
    actions, actorRangePct:vector(n.frequencies), combo,
    hand:typeof className === "string" ? {
      name:className,
      nodeSharePct:hand?.share != null ? pct(hand.share) : null,
      strategyPct:hand && acting && hand.jointMass > 0 ? vector(hand.frequencies) : null,
    } : undefined,
    quality, values:id.valueAvailability, absoluteReach:n.absoluteReach,
  };
  // Local scheduling hint only. The reader must confirm a concrete share
  // against the entire compatible range before it is ever shown.
  const total=facts.observedRangeMass;
  const shareHint = playable && row && typeof total==="number" && Number.isFinite(total) &&
    total>=row.jointMass && facts.selectedShare===row.jointMass/total ? row.jointMass/total :
    playable && row && hand && hand.jointMass>0 && hand.share!=null &&
    hand.combos.some(x=>comboKey(x)===comboKey(row.combo))
    ? hand.share*row.jointMass/hand.jointMass : undefined;
  return { id, view, focus, ...(shareHint!=null?{shareHint}:{}),
    ...(playable && acting && r.selectedValuesDisplayed===true ? {selectedValuesDisplayed:true as const} : {}) };
}

export type Position = NonNullable<ReturnType<typeof position>>;

export function localRead(q:Question, current:Position) {
  const { id, focus, view } = current;
  if (!focus || id.actor !== id.seat || view.absoluteReach <= 0 ||
      (view.combo && view.combo.status !== "available") ||
      /不(?:必|用|要|许|需)|禁止|只读|仅凭|只根据|之前|上次|换到|另外|别的|另一|假设|求解|锁定|预检|do not|don't|without|only|previous|earlier|instead|another|solve|lock|preview/iu.test(q.question))
    return;
  const target = specifiedTarget(q);
  const at = {studyId:id.studyId,path:id.path,seat:id.seat};
  if (target?.kind === "combo" &&
      (!focus.combo || comboKey(target.combo) !== comboKey(focus.combo))) {
    return {name:"combo.inspect" as const,input:{...at, combo:target.combo}};
  }
  const hand = target?.kind === "hand" ? target.hand :
    focus.combo ? comboHand(focus.combo) : focus.hand;
  return {name:"range.report" as const,input:{...at,...(hand ? {hand} : {})}};
}

// Match the authenticated menu even when a read was made for the other seat.
// A separate revision, action order, physical line or game is never rebased.
export function samePosition(a:Position,b:Position) {
  return sameImmutable({...a.id,seat:b.id.seat},b.id) && a.view.potBb === b.view.potBb &&
    a.view.absoluteReach === b.view.absoluteReach && equal(a.view.actorRangePct,b.view.actorRangePct);
}

export function rangeDetail(data: unknown, p: Position) {
  const report = studyRange.pick({classes:true,jointMass:true}).safeParse(data).data;
  if (!report) return;
  const live = Object.entries(report.classes).filter(([,v])=>v.jointMass>0)
    .sort((a,b)=>b[1].jointMass-a[1].jointMass);
  return {
    seat:p.id.seat, hand:p.view.hand, positiveClasses:live.length,
    topByJointMass:live.slice(0,4).map(([name,x])=>({
      name, nodeSharePct:x.share === null ? null : pct(x.share),
    })),
    complete:live.length<=4,
  };
}

// Old prose and client-supplied receipts cannot grant access. Keep enough
// context to ask about a move without treating past numbers as live facts.
export function previousPosition(q: Question) {
  const previous = q.history.at(-1);
  if (!previous) return;
  const parsed = (pattern:RegExp) => {
    const match = pattern.exec(previous.context);
    if (match) try { return JSON.parse(match[1]); } catch { /* truncated */ }
  };
  function place(value:unknown) {
    const old = researchFocus.safeParse(value).data;
    if (!old) return;
    const {studyId, ...at} = old;
    if (studyId !== q.focus?.studyId) return {otherStudy:true};
    return {...at, sameSelection:equal(old,q.focus)};
  }
  const picked = z.object({
    seat:z.union([z.literal(0),z.literal(1)]),combo:comboRow.shape.combo.optional(),
    board:studyNode.shape.board.optional(),
  }).safeParse(parsed(/^明确选牌 (.+)$/m)).data;
  return {
    userQuestion: previous.question.slice(0,400),
    picked,
    asked:place(parsed(/^提问时 (.+)$/m)),
    ended:place(parsed(/^(?:最后定位|结束位置) (.+)$/m)),
    verifiedThisTurn:false,
  };
}

// All figures here come from the same live menu. Distinguish a raise as
// the increment over calling divided by the pot *after* calling.
export function strategyText(p:Position, en:boolean) {
  const { combo, actorRangePct, actions, actor, board, hand } = p.view;
  if (actor == null || !actorRangePct || !actions.length || actions.length > 16) return;
  const rows = actions.map((a,i)=>{
    const [verb,to] = a.action.split("-to:");
    const label = en ? verb : ({check:"过牌",bet:"下注",raise:"加注",call:"跟注",fold:"弃牌"} as Record<string,string>)[verb];
    const cost = to ? (en?" to ":"到 ")+Number(to)/100+" bb" : "";
    const ofPot = a.potPct == null ? "" : " ("+a.potPct+"% "+
      (a.basis==="current-pot" ? en?"pot":"底池" : en?"of pot after call, above call":"跟注后底池，超出跟注部分")+")";
    return label+cost+ofPot+" · "+(combo?.strategyPct ? combo.cards+" "+combo.strategyPct[i]+"% · " : "")+
      (hand?.strategyPct ? hand.name+" "+hand.strategyPct[i]+"% · " : "")+
      (en?"Range ":"全范围 ")+actorRangePct[i]+"%";
  });
  const missing = [
    combo?.evBb === null ? "EV" : null,combo?.eqPct === null ? "EQ" : null,
  ].filter(Boolean).join(" / ");
  return [
    (en?"At question time · ":"提问时 · ")+seat(actor)+" · "+board.join(" "),
    ...rows,
    ...(combo && combo.status!=="available" ? [combo.cards+" · "+(en?"No verified acting strategy":"无可核实的行动策略")] : []),
    ...(missing ? [missing+(en?" unverified":" 未核实")] : []),
  ].join("\n");
}
