import test from "node:test";
import assert from "node:assert/strict";
import { checkBuild, checkCandidate, checkMerged } from "../../scripts/product-delivery.mjs";
const [base,head,tree,uiTree,merge] = ["a","b","c","d","e"].map(x=>x.repeat(40));
const receipt={version:1,repo:"tyRant-yun/poker_coach",target:"main",pr:10,base,head,tree,
  scenarios:["Loaded real study, followed bet-call and saved the turn"]};
const pr={url:"https://github.com/tyRant-yun/poker_coach/pull/10",state:"OPEN",baseRefName:"main",headRefOid:head,
  mergeStateStatus:"CLEAN",statusCheckRollup:[{status:"COMPLETED",conclusion:"SUCCESS"}],reviewDecision:""};
test("build must be a clean browser build of the exact candidate",()=>{
  checkBuild({productCommit:head,uiTree,dirty:false},head,uiTree);
  assert.throws(()=>checkBuild({productCommit:base,uiTree,dirty:false},head,uiTree));
  assert.throws(()=>checkBuild({productCommit:head,uiTree,dirty:true},head,uiTree));
});
test("unmerged, stale, wrong repo and changed-candidate checks fail closed",()=>{
  checkCandidate(receipt,pr,base,tree);
  assert.throws(()=>checkCandidate(receipt,pr,merge,tree));
  assert.throws(()=>checkCandidate(receipt,{...pr,headRefOid:merge},base,tree));
  assert.throws(()=>checkCandidate(receipt,pr,base,merge));
  assert.throws(()=>checkCandidate(receipt,{...pr,url:"https://github.com/example/other/pull/10"},base,tree));
  assert.throws(()=>checkCandidate(receipt,{...pr,statusCheckRollup:[{status:"IN_PROGRESS"}]},base,tree));
  assert.throws(()=>checkCandidate(receipt,{...pr,reviewDecision:"REVIEW_REQUIRED"},base,tree));
});
test("only a verified merge with the exact accepted source tree is delivered",()=>{
  checkMerged(receipt,{state:"MERGED",mergeCommit:merge,main:merge,tree});
  assert.throws(()=>checkMerged(receipt,{state:"OPEN",mergeCommit:merge,main:merge,tree}));
  assert.throws(()=>checkMerged(receipt,{state:"MERGED",mergeCommit:merge,main:base,tree}));
  assert.throws(()=>checkMerged(receipt,{state:"MERGED",mergeCommit:merge,main:merge,tree:base}));
});
