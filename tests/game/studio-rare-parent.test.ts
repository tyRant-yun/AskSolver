import assert from "node:assert/strict";
import test from "node:test";
import {
  automaticDecision, commitReactionSplit, emptyLine, profileAllocation, reactionAllocation,
  type ProfileContext
} from "../../src/modules/analysis/range-studio-profile.ts";
import { splitScoredMass, heuristicCurves, replayExactReaction } from "../../src/modules/analysis/range-studio-calibration.ts";
import { studioModelContext } from "../../src/modules/analysis/studio-profile-settings.ts";

const context:ProfileContext={pair:["BTN","BB"],slot:"call",sizes:{stack:"100",open:"2.5",three:"10",four:"24"}};
const curves=heuristicCurves(studioModelContext(context,true),"polar","reaction");
const near=(x:number,y:number)=>assert.ok(Math.abs(x-y) <= Math.abs(y)*1e-11,`${x} vs ${y}`);
const source={AsAh:1e-8}; // one trillionth of a physical combo
test("tiny nonzero parents preserve conditional targets and obey slowplay ceilings",()=>{
  const x=profileAllocation({shape:"linear",context,capacity:source,parentMass:1e-12,basis:"parent",percent:25});
  near(x.weights.AsAh,2.5e-9);
  const shared={source,percent:30,basis:"source" as const};
  const byRate = reactionAllocation({...shared,shape:"linear",context,premiumSlowplayPct:20});
  const byScore = splitScoredMass({...shared,curves,slowplayPct:20});
  for (const s of [byRate,byScore]){
    near(s.raise.AsAh,3e-9);
    near(s.call.AsAh,7e-9);
    assert.ok(s.call.AsAh+s.raise.AsAh<=source.AsAh);
  }
  assert.throws(()=>splitScoredMass({...shared,curves,slowplayPct:75}),/capacity/);
  assert.throws(()=>reactionAllocation({...shared,shape:"linear",context,premiumSlowplayPct:75}),/capacity/);
});
test("positive reach cannot vanish through exact replay or a hand-edited split",()=>{
  const small={AsAh:1e-14};
  assert.throws(()=>replayExactReaction({source:small,call:{},raise:{}}));
  assert.throws(()=>commitReactionSplit(emptyLine(),"call",{
    source:small,call:{},raise:{},sourceMass:1e-18,callMass:0,raiseMass:0,maximumRaise:0,target:0
  },false));
});
test("joint low-frequency decisions respect both targets, pure branches and actual parent capacity",()=>{
  const joint=(call:number,raise:number)=>automaticDecision(source,context,{
    call:{shape:"condensed",basis:"parent",percent:call},
    raise:{shape:"polar",basis:"parent",percent:raise}
  },{premiumSlowplay:20});
  const s=joint(40,30);
  near(s.call.AsAh,4e-9);
  near(s.raise.AsAh,3e-9);
  assert.throws(()=>joint(60,60),/capacity/);
  assert.deepEqual(joint(0,100).call,{});
  assert.deepEqual(joint(100,0).raise,{});
});
