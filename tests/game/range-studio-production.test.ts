import test from "node:test";
import assert from "node:assert/strict";
import { allCombos,handClasses,type RangeWeights } from "../../src/modules/study/domain.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import { blankStudio, parseStudio, readStudioFile } from "../../src/modules/analysis/studio-session.ts";
import { automaticDecision, profileAllocation, commitReactionSplit, continuingRange, profileExample } from "../../src/modules/analysis/range-studio-profile.ts";
import { studioModelContext, profilePreferenceKey, profilePreferences, updateProfilePreferences, allocateStudioReaction } from "../../src/modules/analysis/studio-profile-settings.ts";
import { capacity } from "../../src/modules/analysis/studio-line.ts";
const context={sizes:{stack:"100",open:"2.5",three:"10",four:"24"},slot:"call" as const,pair:["BTN","BB"] as ["BTN","BB"]};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const avg=(w:RangeWeights,h:string)=>handClasses.find(x=>x.label===h)!.combos.reduce((a,c)=>a+(w[c]??0),0)/handClasses.find(x=>x.label===h)!.combos.length/10000;
import { profileAllocation as frontAllocation, condensedFront } from "../../src/modules/analysis/range-studio-profile.ts";
import { automaticSchema } from "../../src/modules/analysis/studio-profile-settings.ts";

test("condensed coverage grows through non-premiums and preserves the chosen front on linked raises", () => {
  const parent = capacity(blankStudio(context.pair).ranges, "call", true);
  const raise = {shape:"polar",basis:"deck",percent:10} as const;
  const front = ["AA","KK","QQ","AKs","AKo"];
  for (const frontPct of [0,5,23]) for (const percent of [12,34,60,80]) {
    const call = {shape:"condensed",basis:"deck",percent,frontPct} as const;
    const direct = frontAllocation({...call,capacity:parent,parentMass:1326,context});
    const linked = automaticDecision(parent,context,{call,raise});
    for (const h of front) {
      close(avg(direct.weights,h), frontPct / 100);
      close(avg(linked.call,h), frontPct / 100);
    }
    close(direct.achieved,13.26*percent);
    close(linked.callMass,13.26*percent);
    close(linked.raiseMass,132.6);
    for (const [c,w] of Object.entries(parent))
      assert.ok((linked.call[c]??0)+(linked.raise[c]??0)<=w+1e-8);
    assert.equal(automaticSchema.parse({call:{scenario:"test",call,raise}}).call?.call?.frontPct,frontPct);
  }
  assert.throws(()=>frontAllocation({shape:"condensed",basis:"deck",percent:100,frontPct:0,capacity:parent,parentMass:1326,context}), /front-capacity/);
  assert.equal(condensedFront({shape:"condensed"},context),5);
  assert.equal(condensedFront({shape:"condensed"},{...context,slot:"defend"}),12);
  assert.equal(condensedFront({shape:"condensed"},{...context,slot:"last"}),18);
  assert.equal(condensedFront({shape:"condensed",continuing:true},context),undefined);
});

test("joint targets preserve physical reach, mixes, pure actions and infeasible boundaries", () => {
  const parent = capacity(blankStudio(context.pair).ranges, "call", true);
  const call = { shape: "condensed", basis: "deck", percent: 34 } as const;
  const raise = { shape: "polar", basis: "deck", percent: 9.6 } as const;
  const mixed = automaticDecision(parent, context, { call, raise });
  close(weightedCombos(mixed.call), 450.84);
  close(weightedCombos(mixed.raise), 127.296);
  for (const h of ["AA", "AKs", "KQs", "A5s"]) {
    assert(avg(mixed.call, h) > 0 && avg(mixed.raise, h) > 0);
    close(avg(mixed.call, h) + avg(mixed.raise, h), 1);
  }
  const linear = automaticDecision(parent, context, { call, raise: { ...raise, shape: "linear" } });
  assert(avg(mixed.raise, "A5s") > avg(linear.raise, "A5s"));
  const flat = automaticDecision(parent, context, { call, raise: { ...raise, percent: 0 } });
  const attack = automaticDecision(parent, context, { call: { ...call, percent: 0 }, raise });
  close(avg(flat.call, "AA"), 1);
  close(avg(attack.raise, "AA"), 1);
  assert.throws(() => automaticDecision(parent, context, { call, raise: { ...raise, percent: 67 } }), /capacity/);

  // Unequal suit reach and absent combinations remain intact even at the exact boundary.
  const partial = { AsAh: 3712.5, AdAc: 6250, KsKh: 10000 };
  const both = {
    call: { ...call, basis: "parent", percent: 60 },
    raise: { ...raise, basis: "parent", percent: 40 },
  } as const;
  const split = automaticDecision(partial, { ...context, slot: "defend" }, both);
  close(weightedCombos(split.raise), weightedCombos(partial) * .4);
  close(split.raise.AsAh / 3712.5, split.raise.AdAc / 6250);
  for (const c of allCombos)
    close((split.call[c] ?? 0) + (split.raise[c] ?? 0), (partial as RangeWeights)[c] ?? 0);
  assert.throws(() => automaticDecision(partial, context, both, { premiumSlowplay: 100 }), /capacity/);
});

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
