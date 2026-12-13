import assert from "node:assert/strict";
import { test } from "node:test";
import { entryWeightedLineReach,formatEntryReach,restoreRiverEntryWeight } from "../../src/modules/analysis/entry-weighted-line-reach";

test("river restores original seat mass and uses all legal five-card-board combos",()=>{
  const board=["8h","7d","2c","Qh","Jh"];
  const ownReachWeight=restoreRiverEntryWeight(0.025,10)!;
  assert.equal(ownReachWeight,0.25);
  const data=entryWeightedLineReach([{combo:"AhJs",ownReachWeight}],board)!;
  // Four aces by three live jacks, minus the three suited positions.
  assert.equal(data.AJo,0.25/9);
  assert.equal(data.AJs,0);
  assert.equal(entryWeightedLineReach([{combo:"AhJh",ownReachWeight}],board),undefined);
  assert.equal(restoreRiverEntryWeight(0.001,undefined),undefined);
  assert.equal(restoreRiverEntryWeight(0.1,20),undefined);
  assert.equal(restoreRiverEntryWeight(0,20),0);
  assert.equal(restoreRiverEntryWeight(0.05,20+1e-12),1);
});

test("missing legal combos remain zeros in the denominator",()=>{
  const data=entryWeightedLineReach([
    {combo:"Ah3s",ownReachWeight:0.0012},
    {combo:"AdAc",ownReachWeight:1},
  ],["8h","7d","2c"])!;
  assert(Math.abs(data.A3o!-0.0001)<1e-15);
  assert.equal(data.AA,1/6);
  assert.equal(data.KQo,0);
  assert.equal(formatEntryReach(data.A3o!),"0.01%");
  assert.equal(formatEntryReach(data.KQo!),"0%");
  assert.equal(formatEntryReach(0.000005),"<0.01%");
  assert.equal(formatEntryReach(1),"100%");
});

test("blocked combos are excluded, not treated as zeros",()=>{
  const data=entryWeightedLineReach([{combo:"Ad3h",ownReachWeight:0.9}],["Ah","7d","2c","3s"])!;
  // Three remaining aces x three remaining threes, with two matching suits.
  assert.equal(data.A3o,0.9/7);
  assert.equal(data.A3s,0);
  assert.equal(entryWeightedLineReach([{combo:"Ah3c",ownReachWeight:1}],["Ah","7d","2c"]),undefined);
  assert.equal(entryWeightedLineReach([{combo:"Ac3h",ownReachWeight:Number.NaN}],["8h","7d","2c"]),undefined);
  assert.equal(entryWeightedLineReach([{combo:"Ac3h",ownReachWeight:1},{combo:"3hAc",ownReachWeight:1}],["8h","7d","2c"]),undefined);
});