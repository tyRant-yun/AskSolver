import {strict as assert} from "node:assert";
import {test} from "node:test";
import {probabilityHeatMax,probabilityHeatIntensity,reachBandIndex} from "../../src/modules/analysis/reach-palette";
test("local probability color uses valid visible max without modifying actual values",()=>{
  const values=[0.01964,0.001,1e-10,0,null,undefined,-1,NaN,2];
  const max=probabilityHeatMax(values,"local");
  assert.equal(max,0.01964);
  assert.equal(probabilityHeatIntensity(values[0],max),1);
  assert(reachBandIndex(probabilityHeatIntensity(values[1],max))>reachBandIndex(probabilityHeatIntensity(values[2],max)));
  assert.equal(probabilityHeatIntensity(0,max),0);
  for(const x of values.slice(4))assert.equal(probabilityHeatIntensity(x,max),null);
  assert.equal(values[0],0.01964);
});
test("absolute color is comparable across nodes and no-positive/unknown stay distinct",()=>{
  assert.equal(probabilityHeatMax([0,null],"local"),0);
  assert.equal(probabilityHeatIntensity(0,0),0);
  assert.equal(probabilityHeatIntensity(null,0),null);
  const domain=probabilityHeatMax([.01964],"absolute");
  assert.equal(domain,1);
  assert.equal(probabilityHeatIntensity(.01964,domain),Math.sqrt(.01964));
});


import {formatProbability,formatStrategyProbability,setProbabilityUnit} from "../../src/modules/analysis/probability-display";
import {resultFrequency,resultEv} from "../../src/modules/analysis/result-display";
test("strategy and EQ always percent; reach/share selector never changes them",()=>{
  for(const locale of ["zh-CN","en"] as const){
    setProbabilityUnit("‰");
    assert.equal(formatProbability(.01964,{locale}),"19.64‰");
    assert.equal(formatStrategyProbability(.6516,{locale,digits:2}),"65.16%");
    assert.equal(formatStrategyProbability(1,{locale}),"100%");
    assert.equal(formatStrategyProbability(0,{locale}),"0%");
    assert.match(formatStrategyProbability(1e-7,{locale}),/%$/);
    assert.equal(formatStrategyProbability(null,{locale}),"—");
    assert.equal(resultFrequency(1),"100%");
    assert.equal(resultEv(1.25,2," bb"),"1.25 bb");
    setProbabilityUnit("%");
    assert.equal(formatProbability(.01964,{locale}),"1.964%");
    assert.equal(formatStrategyProbability(.6516,{locale,digits:2}),"65.16%");
  }
});
