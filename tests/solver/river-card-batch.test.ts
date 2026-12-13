import {test} from "node:test";
import assert from "node:assert/strict";
import {runRiverCardQueue,riverLeafKey,validateRiverLeaf} from "../../src/modules/analysis/river-card-batch";
import type {OfflineTurnView,OfflineRiverResult} from "../../contracts/solver/offline-turn-source";
const items=[{card:"Jd",index:2},{card:"Jh",index:3},{card:"Js",index:4},{card:"Kd",index:5}];
test("only one child runs at a time, and cached children never run again",async()=>{
 const a=new AbortController(), inOrder:string[]=[], result=new Map<string,string>();
 let busy=0;
 await runRiverCardQueue(items,a.signal,i=>i.card==="Jh",async i=>{
   assert.equal(++busy,1);inOrder.push(i.card);
   await Promise.resolve();busy--;
   if(i.card==="Js")throw Error("invalid result");
 },(i,state)=>result.set(i.card,state));
 assert.deepEqual(inOrder,["Jd","Js","Kd"]);
 assert.deepEqual([...result], [["Jd","ready"],["Jh","ready"],["Js","failed"],["Kd","ready"]]);
});
test("cancel never starts a later child and never loses a previously verified one",async()=>{
 const a=new AbortController(), inOrder:string[]=[], result=new Map<string,string>();
 await runRiverCardQueue(items,a.signal,i=>i.card==="Kd",async i=>{
   inOrder.push(i.card);a.abort();
 },(i,state)=>result.set(i.card,state));
 assert.deepEqual(inOrder,["Jd"]);
 assert.deepEqual([...result],[["Jd","cancelled"],["Jh","cancelled"],["Js","cancelled"],["Kd","ready"]]);
});
test("reject response from another board, path, or archive",()=>{
 const leaf={kind:"river",canResolveRiver:true,riverProtocol:"river-local-request/2",identity:"archive",
   publicBoard:["8h","7d","2c","Qh","Jh"],steps:[{action:"Deal",card:"Jh",sizeCbb:-1}]} as OfflineTurnView;
 const r={schema:"river-local-result/2",legacyCheckOnly:false,actionProfile:"fo10-dynamic-low-spr-v1",ready:true,
   backend:"cuda-cfr-plus",archiveManifestSha256:"archive",physicalBoardKey:"8h7d2cQhJh",
   riverFrameSha256:"a".repeat(64),path:[{action:"Deal",card:"Jh"}]} as OfflineRiverResult;
 assert.equal(validateRiverLeaf(leaf,r),r);
 assert.throws(()=>validateRiverLeaf(leaf,{...r,path:[{action:"Deal",card:"Js"}]}));
 assert.throws(()=>validateRiverLeaf(leaf,{...r,physicalBoardKey:"8h7d2cQhJs"}));
 assert.throws(()=>validateRiverLeaf(leaf,{...r,archiveManifestSha256:"other"}));
 assert.notEqual(riverLeafKey("x",[1,2],leaf.publicBoard),riverLeafKey("x",[1,3],leaf.publicBoard));
});
