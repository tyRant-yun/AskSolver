import test from "node:test";
import assert from "node:assert/strict";
import { allCombos,handClasses,type RangeWeights } from "../../src/modules/study/domain.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import { blankStudio, parseStudio, readStudioFile } from "../../src/modules/analysis/studio-session.ts";
import { profileAllocation, commitReactionSplit, continuingRange, profileExample } from "../../src/modules/analysis/range-studio-profile.ts";
import { studioModelContext, profilePreferenceKey, profilePreferences, updateProfilePreferences, allocateStudioReaction } from "../../src/modules/analysis/studio-profile-settings.ts";
import { capacity } from "../../src/modules/analysis/studio-line.ts";
const context={sizes:{stack:"100",open:"2.5",three:"10",four:"24"},slot:"call" as const,pair:["BTN","BB"] as ["BTN","BB"]};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const avg=(w:RangeWeights,h:string)=>handClasses.find(x=>x.label===h)!.combos.reduce((a,c)=>a+(w[c]??0),0)/handClasses.find(x=>x.label===h)!.combos.length/10000;
test("scenario-bound controls survive export/import, isolate action/shape and do not silently apply at a new depth",()=>{
 const data=blankStudio(context.pair),a=updateProfilePreferences(undefined,context,"linear",{overrides:{JJ:{onset:2,width:5}}});
 const b=updateProfilePreferences(a,context,"reaction:polar",{reactionOverrides:{AA:{score:7,width:1}},premiumSlowplay:23,individualSlowplay:{KK:38}});
 const restored=parseStudio(JSON.stringify({...data,sizes:context.sizes,profiles:b}));
 assert.deepEqual(profilePreferences(restored.profiles,context,"linear"),{overrides:{JJ:{onset:2,width:5}}});
 assert.deepEqual(profilePreferences(restored.profiles,{...context,slot:"three"},"reaction:polar"),{reactionOverrides:{AA:{score:7,width:1}},premiumSlowplay:23,individualSlowplay:{KK:38}});
 assert.deepEqual(profilePreferences(restored.profiles,{...context,sizes:{...context.sizes,stack:"80"}},"reaction:polar"),{});
 assert.deepEqual(profilePreferences(restored.profiles,context,"reaction:linear"),{});
 assert.deepEqual(readStudioFile(JSON.stringify({format:"riverline-6max-line/1",data:restored}))[0].profiles,b);
 assert.throws(()=>parseStudio(JSON.stringify({...data,profiles:{"bad":{individualSlowplay:{AA:-1}}}})));
 assert.throws(()=>profilePreferenceKey({...context,sizes:{...context.sizes,three:"3"}},"reaction:polar"));
 assert.throws(()=>studioModelContext({...context,sizes:{...context.sizes,stack:""}},false));
 assert.equal(profilePreferenceKey(context,"reaction:polar"),profilePreferenceKey({...context,slot:"three"},"reaction:polar"));
});
test("production split on exact generated continuing range preserves per-combo mass and atomic downstream legality",()=>{
 const r=profileExample(context.pair,context.sizes),full=capacity(r,"call",true);
 const src=profileAllocation({shape:"linear",context,capacity:full,parentMass:1326,basis:"deck",percent:48}).weights;
 for(const pct of [0,.01,1,11,12,20,50,75]){
 const split=allocateStudioReaction({source:src,context,shape:"polar",basis:"source",percent:pct,premiumSlowplayPct:20,individualSlowplay:{AA:30}});
 close(split.raiseMass,weightedCombos(src)*pct/100);close(split.callMass+split.raiseMass,split.sourceMass);
 for(const c of allCombos){close((split.call[c]??0)+(split.raise[c]??0),src[c]??0);}
 for(const c of handClasses.find(x=>x.label==="AA")!.combos)assert((split.call[c]??0)>=(src[c]??0)*.3-1e-8);
 const next=commitReactionSplit(r,"call",split,true);
 const union=continuingRange(next,"call")!;
 for(const c of allCombos)close(union[c]??0,src[c]??0);
 assert.deepEqual(next.open,r.open);
 }
 const baseline=allocateStudioReaction({source:src,context,shape:"polar",basis:"deck",percent:20,premiumSlowplayPct:15});
 assert(avg(baseline.call,"JJ")>avg(baseline.call,"AA"));
 assert(avg(baseline.call,"TT")>avg(baseline.call,"QQ"));
 assert(avg(baseline.call,"KJs")>avg(baseline.call,"AKs"));
 const changed=allocateStudioReaction({source:src,context,shape:"polar",basis:"deck",percent:20,premiumSlowplayPct:15,reactionOverrides:{JJ:{score:-12,width:.8}}});
 assert(avg(changed.call,"JJ")>avg(baseline.call,"JJ"));
 assert.throws(()=>allocateStudioReaction({source:src,context,shape:"polar",basis:"source",percent:100,premiumSlowplayPct:20}),/capacity/);
});
