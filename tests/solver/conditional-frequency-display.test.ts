import {strict as assert} from "node:assert";
import {test} from "node:test";
import {projectConditionalFrequency,conditionalFrequencyLabel} from "../../src/modules/analysis/conditional-frequency-display";
import {comboStrategyEntries} from "../../src/modules/analysis/combo-strategy";
test("screenshot conditional folds below 0.1pp become visual near-zero; true zero and missing differ",()=>{
 for(const omitted of [0.00000003,0.00000088]){
   const raw=[1-omitted,omitted,0],copy=raw.slice();
   const d=projectConditionalFrequency(raw,3);
   assert(d.projected);assert.deepEqual(d.values,[1,0,0]);assert(d.muted.has(1));assert(!d.muted.has(2));
   assert.equal(conditionalFrequencyLabel(d,0),"100.0%");assert.equal(conditionalFrequencyLabel(d,1),"≈0%");assert.equal(conditionalFrequencyLabel(d,2),"0%");
   const shown=projectConditionalFrequency(raw,3,true);
   assert.deepEqual(shown.values,copy);assert.notEqual(conditionalFrequencyLabel(shown,1),"0%");
   assert.deepEqual(raw,copy);
 }
 assert.equal(conditionalFrequencyLabel(projectConditionalFrequency([1,null],2),1),"—");
});
test("hard budget applies to total discarded mass, not independent action thresholds or incomplete data",()=>{
 for(const raw of [[.9988,.0006,.0006],[.5,.0005],[.9995,null],[.9995,NaN],[.9995,-.0005],[.998, .001,.001]]){
  const d=projectConditionalFrequency(raw,raw.length);assert.equal(d.projected,false);assert.equal(d.values,raw);
 }
 const cap=[.999,.0005,.0005];assert(projectConditionalFrequency(cap,3).projected);
 assert.equal(projectConditionalFrequency([1,.00001],3).projected,false);
 const sparse=new Array(2);sparse[0]=1;assert.equal(projectConditionalFrequency(sparse,2).projected,false);
});
test("surviving balanced display labels sum 100%; card/list/matrix use same original complete simplex",()=>{
 const raw=[.3332,.3332,.3332,.0004],copy=raw.slice(),d=projectConditionalFrequency(raw,4);
 assert(d.projected);assert(Math.abs(d.values.reduce<number>((n,v)=>n+(v??0),0)-1)<1e-12);
 const labels=d.values.map((_,i)=>conditionalFrequencyLabel(d,i));
 assert.equal(labels[3],"≈0%");assert.equal(labels.slice(0,3).reduce((sum,l)=>sum+Math.round(Number.parseFloat(l)*10),0),1000);
 const row={allocation:raw,actionEvBb:[0,1,2,3]};
 const actions=["Check","Bet(50)","Bet(100)","Fold"];
 const entries=comboStrategyEntries(row,actions,undefined,"zh-CN",false);
 assert.equal(entries.length,3);assert(!entries.some(e=>e.action==="Fold"));
 assert(Math.abs(entries.reduce((sum,e)=>sum+e.frequency,0)-1)<1e-12);
 assert(comboStrategyEntries(row,actions,undefined,"en",true).some(e=>e.action==="Fold"&&e.frequency===.0004));
 assert.deepEqual(raw,copy);
});
