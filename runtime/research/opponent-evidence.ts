import type { ExperimentPlan } from "../../contracts/research-opponent.ts";
import { decisionBaseBb, opponentResult, type OpponentHeader, type OpponentReport } from "../../contracts/research-opponent-report.ts";
import { hash } from "../store.ts";
import { problem } from "./observe.ts";

function verify(valid: unknown): asserts valid {
  if (!valid) throw problem("WORKER_ERROR","偏差实验的来源、约束或回报无法复核，请保留原计划并重新预览");
}
const same = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number,b: number) => Math.abs(a-b) <= 1e-9;
const sum = (a: number[]) => a.reduce((x,y)=>x+y,0);
const dot = (a: number[],b: number[]) => sum(a.map((x,i)=>x*b[i]));
const mix = (p: number[], n: number, blocked = false) => p.length===n && near(sum(p),blocked?0:1);
const unique = (a: string[]) => new Set(a).size===a.length;
const blocked = (board: string[], combo: string) => board.includes(combo.slice(0,2)) || board.includes(combo.slice(2));
const plans = ["source","light","mean","robust"] as const;
type Series = OpponentReport["variants"];

function checkAudit(a: OpponentReport["source"],pot: number) {
  verify(near(a.evBb[0],-a.evBb[1]) && near(a.nashConvBb,sum(a.gainBb)) &&
    near(a.nashConvBb,2*a.halfNashConvBb) && near(a.halfNashConvPctPot,100*a.halfNashConvBb/pot) &&
    a.gainBb.every((g,s)=>g>=0 && near(a.brBb[s]-a.evBb[s],g)));
}

function checkRisk({risk:r,variants:v,source,actor}:OpponentReport) {
  const weights=v.map(x=>x.weight), total=sum(weights), src=source.evBb[1-actor];
  verify(r.weights.length===v.length && r.weights.every((w,i)=>near(w,weights[i]/total)) &&
    near(sum(r.weights),1) && r.payoffsBb.length===v.length);
  let mistake = -Infinity;
  for (const [i,line] of r.payoffsBb.entries()) {
    verify(line.length===v.length && near(line[i],v[i].heroEvBb));
    for (const [j,value] of line.entries()) {
      verify(value<=v[j].brValueBb+1e-9);
      mistake=Math.max(mistake,v[j].brValueBb-value);
    }
    verify(dot(line,r.weights)<=r.mean.meanBb+1e-9);
  }
  const c=r.certificate;
  verify(near(mistake,r.worstMistakeBb) && near(c.gapBb,c.upperBb-c.lowerBb) &&
    near(r.robust.worstGainBb,c.lowerBb) && near(r.source.anchorBb,src));
  for (const name of plans) {
    const item=r[name], ev=item.returnsBb;
    verify(ev.length===v.length && near(item.meanBb,dot(r.weights,ev)) &&
      near(item.worstBb,Math.min(...ev)) && item.meanBb<=r.mean.meanBb+1e-9 &&
      near(item.worstGainBb,Math.min(item.anchorBb-src,...v.map((x,i)=>ev[i]-x.frozenHeroEvBb))) &&
      near(item.maxRegretBb,Math.max(0,...v.map((x,i)=>x.brValueBb-ev[i]))) &&
      ev.every((x,i)=>x<=v[i].brValueBb+1e-9));
  }
  const light=(a:number,b:number)=>a+(b-a)*r.lightShare;
  verify(near(r.light.anchorBb,light(src,r.mean.anchorBb)) && v.every((x,i)=>
    near(r.source.returnsBb[i],x.frozenHeroEvBb) &&
    near(r.light.returnsBb[i],light(x.frozenHeroEvBb,r.mean.returnsBb[i]))));
}

function checkDecision(d:Series[number]["lock"],width?:number) {
  if (d.reach===0) return verify(d.frequencies===null);
  verify(d.frequencies && mix(d.frequencies,width??d.frequencies.length));
}

function checkHero(plan:ExperimentPlan, r:OpponentReport) {
  const {hero,variants}=r, n=variants.length, page=plan.rule.inspect;
  if (!hero) return verify(!r.observe);
  verify(hero.actor!==r.actor && same(hero.path,r.observe) && hero.offset===(page.heroOffset??0) &&
    hero.offset+hero.rows.length<=hero.total && hero.switchOffset===(page.switchOffset??0) &&
    hero.switchOffset+hero.switches.length<=hero.switchCount && hero.switchCount<=hero.total*(n-1) &&
    (!hero.intervalChanges || hero.intervalChanges.length===n-1 && sum(hero.intervalChanges)===hero.switchCount && hero.intervalChanges.every(x=>x<=hero.total)) &&
    unique(hero.rows.map(x=>x.combo)) && unique(hero.actions) &&
    hero.actions.length===hero.sizes.length && unique(hero.board) && hero.board.length===3+["flop","turn","river"].indexOf(hero.street));
  verify(near(hero.baseBb,decisionBaseBb(hero)) && hero.paidCbb[1-hero.actor]-hero.paidCbb[hero.actor]===hero.callCbb &&
    sum(hero.paidCbb)<hero.potCbb);
  const width=hero.actions.length;
  for (const row of hero.rows) {
    verify(blocked(hero.board,row.combo)===row.blocked && row.scenarios.length===n &&
      row.actionEvBb.length===n && row.reach.length===n);
    for (const key of plans) verify(mix(row[key],width,row.blocked));
    for (const [i,p] of row.scenarios.entries()) {
      const ev=row.actionEvBb[i];
      verify(mix(p,width,row.blocked) && (row.reach[i]>0 ? ev?.length===width && !row.blocked : ev===null));
    }
  }
  for (const [i,v] of variants.entries()) {
    const d=v.observe;
    verify(d);
    checkDecision(d,width);
    const mass=sum(hero.rows.map(x=>x.reach[i]));
    verify(mass<=d.reach+1e-9);
    if (hero.rows.length===hero.total) {
      verify(near(mass,d.reach));
      if (d.frequencies) verify(d.frequencies.every((p,k)=>
        near(p*mass,sum(hero.rows.map(x=>x.scenarios[i][k]*x.reach[i])))));
    }
  }
  for (const sw of hero.switches) {
    const next=variants.findIndex(x=>x.scale===sw.high);
    verify(next>0 && variants[next-1].scale===sw.low && sw.after!==sw.before && sw.before<width && sw.after<width);
    const row=hero.rows.find(x=>x.combo===sw.combo);
    if (row) {
      const pick=(p:number[])=>p.indexOf(Math.max(...p));
      verify(row.reach[next]>0 && row.reach[next-1]>0 &&
        pick(row.scenarios[next-1])===sw.before && pick(row.scenarios[next])===sw.after);
    }
  }
}

export function verifyOpponent(plan:ExperimentPlan, r:OpponentHeader, full?:OpponentReport) {
  const {model,observe,scenarios,inspect,policySha256,targetPctPot}=plan.rule;
  const {selection,inspection:detail,actor}=r;
  const inside=(path:ExperimentPlan["path"],board:string[])=>plan.root.every((x,i)=>path[i]===x) &&
    same(board,[...r.rootBoard,...path.slice(plan.root.length).filter(x=>typeof x==="string")]) && unique(board);
  verify(r.referenceStudyId===plan.studyId && r.referencePolicySha256===policySha256 && r.actor===model.seat &&
    same(r.referenceRoot,plan.root) && same(r.referencePath,plan.path) && same(r.observe,observe) &&
    r.mode===plan.mode && r.rounds===plan.rounds && r.cost.rounds===plan.rounds && r.targetPctPot===targetPctPot &&
    r.algorithm===(plan.mode==="response"?"exact-best-response/1":"alternating-linear-cfr-plus/1") &&
    selection.nodes<=r.cost.nodes && selection.scenarios.length===scenarios.length &&
    selection.siteOffset===(inspect.siteOffset??0) && selection.siteOffset+selection.sites.length<=selection.nodes &&
    model.rules.length===Object.keys(selection.coverage).length &&
    model.rules.every(x=>Object.hasOwn(selection.coverage,x.id)) &&
    unique(selection.sites.map(x=>JSON.stringify(x.path))));
  for (const s of selection.sites) verify(inside(s.path,s.board) && unique(s.actions) && s.sizes.length===s.actions.length);
  if (detail) {
    const n=detail.actions.length;
    verify(inside(detail.path,detail.board) && same(detail.path,plan.path) && unique(detail.actions) &&
      mix(detail.before,n) && mix(detail.after,n) && detail.sizes.length===n && detail.actionIndex<n &&
      detail.offset===inspect.offset && detail.rows.length+detail.offset<=detail.total &&
      unique(detail.rows.map(x=>x.combo)) && sum(detail.rows.map(x=>x.share))<=1+1e-9);
    const manual=model.overrides.find(x=>same(x.path,detail.path));
    if (manual) verify(same(detail.actions,manual.actions));
    for (const row of detail.rows) {
      verify(blocked(detail.board,row.combo)===row.blocked && mix(row.before,n,row.blocked) && mix(row.after,n,row.blocked) &&
        row.rules.every(id=>id==="manual" || Object.hasOwn(selection.coverage,id)));
      if (row.share>0) verify(!row.blocked && row.equity!==null && row.evBb!==null &&
        row.actionEvBb?.length===n && near(dot(row.actionEvBb,row.before),row.evBb) && row.roles.includes("all"));
      else verify(!row.locked && row.equity===null && row.evBb===null && !row.actionEvBb && !row.roles.length);
      const override=manual?.rows[row.combo];
      if (override) verify(row.locked && same(row.after,override));
    }
    if (detail.rows.length===detail.total) {
      verify(near(sum(detail.rows.map(x=>x.share)),1));
      for (const k of ["before","after"] as const)
        verify(detail[k].every((p,i)=>near(sum(detail.rows.map(x=>x.share*x[k][i])),p)));
    }
  } else verify(!model.rules.some(x=>same(x.path,plan.path)) && !model.overrides.some(x=>same(x.path,plan.path)));
  if (!full) return;
  const {variants,baseline,source,hero}=full, h=1-actor, pot=r.rootPotCbb/100;
  verify(variants.length===scenarios.length && (!hero||inside(hero.path,hero.board)));
  checkAudit(source,pot);
  function solution(restricted:typeof source,open:typeof source,rounds:number,met:boolean|null) {
    checkAudit(restricted,pot);
    checkAudit(open,pot);
    verify(rounds<=r.rounds && near(restricted.evBb[h],open.evBb[h]) && near(restricted.brBb[h],open.brBb[h]) &&
      open.gainBb[actor]>=restricted.gainBb[actor]-1e-9);
    if (r.mode==="response") verify(met===null && rounds===1 && near(restricted.nashConvBb,0));
    else verify(met===(restricted.halfNashConvPctPot<=targetPctPot) && (met||rounds===r.rounds));
  }
  solution(baseline,baseline.unrestricted,baseline.rounds,baseline.targetMet);
  if (plan.mode==="response") verify(near(baseline.evBb[h],source.brBb[h]));
  for (const [i,v] of variants.entries()) {
    verify(v.scale===scenarios[i].scale && v.weight===scenarios[i].weight &&
      near(v.deltaBb,v.heroEvBb-baseline.evBb[h]) && near(v.exploitBb,v.heroEvBb-v.frozenHeroEvBb) &&
      near(v.heroEvBb,v.unrestricted.evBb[h]) && near(v.brValueBb,v.unrestricted.brBb[h]) &&
      (!!v.observe===!!observe));
    checkDecision(v.lock,detail?.actions.length);
    solution(v.restricted,v.unrestricted,v.rounds,v.targetMet);
    if (r.mode==="response") verify(near(v.frozenHeroEvBb,v.fixedEvBb) && near(v.brValueBb,v.heroEvBb));
    if (v.scale===0 && !model.overrides.length) verify(v.policySha256===baseline.policySha256 && near(v.deltaBb,0));
  }
  checkHero(plan,full);
  checkRisk(full);
}

export function readOpponentReceipt(jobId:string,raw:unknown) {
  const result=opponentResult.parse(raw);
  const {evidenceSha256,...body}=result;
  verify(jobId===result.jobId && hash(body)===evidenceSha256);
  verifyOpponent(result.plan,result,result);
  return result;
}
