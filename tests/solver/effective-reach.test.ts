import assert from "node:assert/strict";
import test from "node:test";
import { classifyEffectiveReach, localStrategyResidual, formatJointShare, formatAbsoluteJointReach, strategyReachEmphasis, strategyShareEmphasis, strategyReachPaint } from "../../src/modules/analysis/effective-reach.ts";
import type { ResultRow } from "../../src/modules/analysis/ResultViews.tsx";
const row=(combo:string,p:number|null,extra:Partial<ResultRow>={}):ResultRow=>({combo,hand:"54s",conditionalProbability:p,compatibleMass:p===null?undefined:p*10,ownReachWeight:p??undefined,allocation:[.5,.5],actionEvBb:[0,-60],evBb:-30,equity:0,availability:"available",...extra});
const id=(c:string)=>c.slice(0,2)<c.slice(2)?c:c.slice(2)+c.slice(0,2);
test("strict positive threshold, physical availability and node warning are separate",()=>{
 const tiny=row("4c5c",1e-8),boundary=row("4d5d",1e-5),low=row("4h5h",1e-4),full=row("4s5s",1-1e-8-1e-5-1e-4);
 const zero=row("2c3c",0,{availability:"unreachable"}),blocked=row("Ah2s",null,{availability:"dead"});
 const rows=[tiny,boundary,low,full,zero,blocked];const raw=JSON.stringify(rows);const result=classifyEffectiveReach(rows,3e-7);
 assert.equal(result.verified,true);assert.equal(result.rareNode,true);
 assert.equal(result.rows.get(id(tiny.combo))?.status,"effective-zero");assert.equal(result.rows.get(id(boundary.combo))?.status,"low-reach");
 assert.equal(result.rows.get(id(low.combo))?.status,"low-reach");assert.equal(result.rows.get(id(full.combo))?.status,"normal");
 assert.equal(result.rows.get(id(zero.combo))?.status,"zero");assert.equal(result.rows.get(id(blocked.combo))?.status,"blocked");
 assert.equal(result.hiddenMass,1e-8);assert.equal(result.rows.get(id(tiny.combo))?.residualBb,30);assert.equal(JSON.stringify(rows),raw);
 assert.equal(classifyEffectiveReach(rows,1e-6).rareNode,false);
});
test("effective zero consumes a deterministic cap across the full node, never one hand group",()=>{
 const deck='23456789TJQKA'.split('').flatMap(r=>'cdhs'.split('').map(s=>r+s));
 const combos=deck.flatMap((c,i)=>deck.slice(i+1).map(d=>c+d));const tiny=combos.slice(0,150).map(c=>row(c,9e-7));const full=row(combos[150],1-tiny.length*9e-7);
 const rows=[...tiny,full],a=classifyEffectiveReach(rows),b=classifyEffectiveReach([...rows].reverse());
 assert(a.hiddenMass<=1e-4);assert(a.hiddenMass>0.000099);assert.equal(a.hiddenCount,111);assert.equal(b.hiddenCount,a.hiddenCount);
 assert.deepEqual([...a.rows].filter(([,v])=>v.status==="effective-zero").map(([k])=>k).sort(),[...b.rows].filter(([,v])=>v.status==="effective-zero").map(([k])=>k).sort());
 assert.equal([...a.rows.values()].filter(v=>v.status==="low-reach").length,39);
});
test("missing, partial or inconsistent joint proof fails conservatively without hiding raw strategies",()=>{
 const tiny=row("4c5c",1e-8);const full=row("4s5s",1-1e-8);const cases=[[tiny],[tiny,row("4s5s",null)],[tiny,{...full,compatibleMass:undefined}],[tiny,{...full,compatibleMass:0}],[tiny,full,{...tiny,combo:"5c4c"}]];
 for(const rows of cases){const r=classifyEffectiveReach(rows);assert.equal(r.verified,false);assert.equal(r.hiddenCount,0);assert.equal(r.rows.get(id(tiny.combo))?.status,"unknown");}
 const unavailable=classifyEffectiveReach([row("4c5c",null,{availability:"unknown"})]);assert.equal(unavailable.rows.get(id("4c5c"))?.status,"unknown");
});
test("local residual uses original values, not rounded or normalized strategy; unavailable is null",()=>{
 assert.equal(localStrategyResidual(row("4c5c",1e-8)),30);
 assert(Math.abs(localStrategyResidual(row("4c5c",1e-8,{allocation:[.9,.1],actionEvBb:[0,-.1]}))!-.01)<1e-12);
 for(const extra of [{actionEvBb:null},{allocation:null},{allocation:[.5,.4]},{actionEvBb:[0,NaN]},{allocation:[-.5,1.5]},{actionEvBb:[0]},{availability:"not-actor"}] as Partial<ResultRow>[]){assert.equal(localStrategyResidual(row("4c5c",1e-8,extra)),null);}
});
test("precise joint share display uses permille, absolute node reach shares the permille unit but has a distinct denominator, positive is never rendered as zero",()=>{
 for(const locale of ["zh-CN","en"] as const){assert.equal(formatJointShare(.0155545673035,locale,"‰"),"15.55‰");assert.equal(formatJointShare(2.05696819355e-6,locale,"‰"),"0.00206‰");assert.equal(formatJointShare(1.901976e-8,locale,"‰"),"0.000019‰");assert.equal(formatJointShare(0,locale,"‰"),"0‰");assert.equal(formatJointShare(null,locale,"‰"),"—");assert.equal(formatJointShare(-1,locale,"‰"),"—");assert.match(formatJointShare(1e-300,locale,"‰"),/E-297‰$/);assert.equal(formatAbsoluteJointReach(3.040909775e-7,locale,"‰"),"0.000304‰");assert.equal(formatAbsoluteJointReach(0,locale,"‰"),"0‰");assert.notEqual(formatJointShare(0.000999999,locale,"‰"),"0‰");assert.equal(formatJointShare(.0155545673,locale,"%"),"1.555%");assert.equal(formatAbsoluteJointReach(3.040909775e-7,locale,"%"),"0.0000304%");}
});

test("screenshot AKs shares classify with relaxed hard threshold and cumulative cap; low reach remains separate",()=>{
 const values=[.00000289,.00000321,.00000298,.01346,.00005];
 const cards=["AsKs","AhKh","AcKc","AdKd","JsTs"];
 const rows=cards.map((c,i)=>row(c,values[i]));rows.push(row("QhQs",1-values.reduce((a,b)=>a+b,0)));
 const raw=JSON.stringify(rows),r=classifyEffectiveReach(rows);
 assert(r.verified);assert.equal(r.hiddenCount,3);assert(Math.abs(r.hiddenMass-0.00000908)<1e-12);
 for(const c of cards.slice(0,3))assert.equal(strategyReachEmphasis(r.rows.get(id(c))?.status),"muted");
 assert.equal(strategyReachEmphasis(r.rows.get(id(cards[3]))?.status),"normal");
 assert.equal(strategyReachEmphasis(r.rows.get(id(cards[4]))?.status),"low");
 assert.equal(strategyReachEmphasis(r.rows.get(id(cards[4]))?.status,true),"normal");
 assert.equal(strategyShareEmphasis(.00005,false),"normal");
 assert.match(strategyReachPaint("#62d396","low"),/color-mix/);
 assert.equal(strategyReachPaint("#62d396","normal"),"#62d396");
 assert.equal(JSON.stringify(rows),raw);
});


test("hard threshold headroom exhausted: exact screenshot suits stay low and inspectable; meaningful class member remains normal",()=>{
 const ids=["AsKs","AhKh","AcKc","AdKd"],values=[.00000289,.00000321,.00000298,.01346];
 const deck='23456789TJQ'.split('').flatMap(r=>'cdhs'.split('').map(s=>r+s));
 const filler=deck.flatMap((c,i)=>deck.slice(i+1).map(d=>c+d)).slice(0,40).map(c=>row(c,.0000028));
 const rows=[...filler,...ids.map((c,i)=>row(c,values[i]))];
 rows.push(row("AhAd",1-rows.reduce((sum,r)=>sum+r.conditionalProbability!,0)));
 const raw=JSON.stringify(rows);const r=classifyEffectiveReach(rows);
 assert(r.verified);assert.equal(r.hiddenCount,35);assert(Math.abs(r.hiddenMass-.000098)<1e-12);
 for(const c of ids.slice(0,3)){
  const status=r.rows.get(id(c))?.status;assert.equal(status,"low-reach");
  assert.equal(strategyReachEmphasis(status),"low");assert.equal(strategyReachEmphasis(status,true),"normal");
 }
 assert.equal(r.rows.get(id(ids[3]))?.status,"normal");
 assert.equal(strategyShareEmphasis(values.reduce((a,b)=>a+b,0),true),"normal");
 assert.equal(strategyShareEmphasis(values[0]+values[1],true),"low");
 assert.equal(classifyEffectiveReach(rows.slice(0,-1)).verified,false);
 assert.equal(JSON.stringify(rows),raw);
});
