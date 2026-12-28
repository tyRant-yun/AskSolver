import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const source=resolve("site/samples");const indexBuffer=await readFile(resolve(source,"index.json"));
Object.assign(globalThis,{__SAMPLE_INDEX_SHA__:createHash("sha256").update(indexBuffer).digest("hex"),document:{baseURI:"https://fixed-sample.test/"}});
globalThis.fetch=async(input)=>{
 const u=new URL(String(input));
 assert.equal(u.origin,"https://fixed-sample.test");
 assert.match(u.pathname,/^\/samples\/[a-z0-9-]+\.json$/);
 return new Response(await readFile(resolve(source,u.pathname.split("/").at(-1)!)));
};
const {readIndex,readNode,rowsFor,actionsFor,sizeContext,availableKey,hasChild}=await import("./adapter.ts");
const meta=await readIndex();let nodes=0, decisions=0, chance=0, lockNodes=0, playable=0, missing=0, compared=0;
for(const id of ["bb77","river-lock"] as const) for(const [key,{path}] of Object.entries(meta.cases[id].paths)){
 const n=await readNode(meta,id,path);nodes++; assert.equal(availableKey(meta,id,path),key);
 if(n.kind==="chance"){chance++;continue}
 decisions++;sizeContext(n);assert.equal(actionsFor(n).length,n.actions.length);for(const i of n.actions.keys())hasChild(meta,id,path,i)?playable++:missing++;
 for(const locked of n.locked?[false,true]:[false]){
  if(locked)lockNodes++;
  for(const seat of [0,1] as const){
   const selected=rowsFor(n,locked,seat);const state=locked?n.locked!:n.original;
   const positive=selected.filter(r=>(r.conditionalProbability??0)>0);
   assert.ok(positive.length>0);
   const mass=positive.reduce((a,r)=>a+r.conditionalProbability!,0);assert.ok(Math.abs(mass-1)<1e-10);
   const mean=(name:"equity"|"evBb")=>positive.reduce((a,r)=>a+(r[name]??0)*r.conditionalProbability!,0);
   if(state.eq[seat]!==null&&positive.every(r=>r.equity!==null))assert.ok(Math.abs(mean("equity")-state.eq[seat]!)<2e-5,"equity source discrepancy");
   if(state.ev[seat]!==null&&positive.every(r=>r.evBb!==null))assert.ok(Math.abs(mean("evBb")-state.ev[seat]!)<2e-5,"ev source discrepancy");
   if(n.actor===seat&&state.frequencies)for(const i of n.actions.keys()){
     const observed=positive.reduce((a,r)=>a+(r.allocation?.[i]??0)*r.conditionalProbability!,0);
     assert.ok(Math.abs(observed-state.frequencies[i])<2e-5,"frequency source discrepancy");compared++;
   }
  }
 }
}
assert.equal(nodes,81); assert.equal(lockNodes,6);
console.log({nodes,decisions,chance,lockNodes,playable,missing,compared});
