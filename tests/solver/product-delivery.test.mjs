import test from "node:test";
import assert from "node:assert/strict";
import { checkBuild, checkCandidate, checkMerged, docsOnly } from "../../scripts/product-delivery.mjs";
const [base,head,tree,uiTree,merge] = ["a","b","c","d","e"].map(x=>x.repeat(40));
const receipt={version:1,repo:"tyRant-yun/asksolver",target:"main",pr:10,base,head,tree,
  scenarios:["Loaded real study, followed bet-call and saved the turn"]};
const pr={url:"https://github.com/tyRant-yun/asksolver/pull/10",state:"OPEN",baseRefName:"main",headRefOid:head,
  mergeStateStatus:"CLEAN",statusCheckRollup:[{status:"COMPLETED",conclusion:"SUCCESS"}],reviewDecision:""};
test("build must be a clean browser build of the exact candidate",()=>{
  checkBuild({productCommit:head,uiTree,dirty:false},head,uiTree);
  assert.throws(()=>checkBuild({productCommit:base,uiTree,dirty:false},head,uiTree));
  assert.throws(()=>checkBuild({productCommit:head,uiTree,dirty:true},head,uiTree));
});
test("unmerged, stale, wrong repo and changed-candidate checks fail closed",()=>{
  checkCandidate(receipt,pr,base,tree,()=>["docs/example.md"]);
  assert.throws(()=>checkCandidate(receipt,pr,merge,tree));
  assert.throws(()=>checkCandidate(receipt,{...pr,headRefOid:merge},base,tree));
  assert.throws(()=>checkCandidate(receipt,pr,base,merge));
  assert.throws(()=>checkCandidate(receipt,{...pr,url:"https://github.com/example/other/pull/10"},base,tree));
  assert.throws(()=>checkCandidate(receipt,{...pr,statusCheckRollup:[{status:"IN_PROGRESS"}]},base,tree));
  assert.throws(()=>checkCandidate(receipt,{...pr,reviewDecision:"REVIEW_REQUIRED"},base,tree));
});
test("positive evidence is scoped to changed files and the actual candidate run/job",()=>{
  const name = "product-snapshot-and-delivery";
  const check = {__typename:"CheckRun",name,workflowName:"Product evidence",status:"COMPLETED",
    conclusion:"SUCCESS",detailsUrl:"https://github.com/tyRant-yun/AskSolver/actions/runs/501/job/601"};
  const run = {path:".github/workflows/product-evidence.yml",event:"pull_request",head_sha:head,
    run_attempt:2,status:"completed",conclusion:"success"};
  const job = {name,head_sha:head,run_id:501,run_attempt:2,status:"completed",conclusion:"success"};
  const reads = (r=run,j=job)=> path=>({"actions/runs/501":r,"actions/jobs/601":j})[path];
  const verify = (checks, read=reads(), files=["runtime/engines/adapter.ts"])=>
    checkCandidate(receipt,{...pr,statusCheckRollup:checks},base,tree,()=>files,read);
  verify([],()=>assert.fail("docs do not need a workflow run"),["README.md","AGENTS.md","docs/guide.md"]);
  verify([check]);
  const automatic = { ...receipt, version: 2, mode: "ci", scenarios: undefined };
  const ui = () => ["src/modules/analysis/StudyEditor.tsx"];
  const checked = { ...pr, statusCheckRollup: [check] };
  checkCandidate(automatic, checked, base, tree, ui, reads());
  assert.throws(() => checkCandidate(automatic, pr, base, tree, ui), /Missing or ambiguous/);
  assert.throws(() => checkCandidate({ ...automatic, route: "/play" }, checked, base, tree, ui), /receipt/);
  assert.throws(() => checkCandidate({ ...automatic, fieldEvidencePath: "missing.json" }, checked, base, tree, ui, reads()), /ENOENT/);
  assert.equal(docsOnly([".github/pull_request_template.md"]), true);
  assert.equal(docsOnly([]),false);
  for (const files of [["docs/guide.md","runtime/solver.ts"], ["docs/prototypes/app.js"], ["unknown-input"]])
    assert.throws(()=>verify([],reads(),files), /Missing or ambiguous/);
  for (const fields of [{name:"unrelated"}, {conclusion:"SKIPPED"}, {detailsUrl:"https://github.com/other/repo/actions/runs/501/job/601"}])
    assert.throws(()=>verify([{...check,...fields}]), /Missing or ambiguous/);
  for (const fields of [{head_sha:base}, {path:".github/workflows/unrelated.yml"}, {event:"push"}])
    assert.throws(()=>verify([check],reads({...run,...fields})), /canonical workflow/);
  for (const fields of [{run_attempt:1}, {name:"unrelated"}, {conclusion:"skipped"}])
    assert.throws(()=>verify([check],reads(run,{...job,...fields})), /canonical workflow/);
});
test("only a verified merge with the exact accepted source tree is delivered",()=>{
  checkMerged(receipt,{state:"MERGED",mergeCommit:merge,main:merge,tree});
  assert.throws(()=>checkMerged(receipt,{state:"OPEN",mergeCommit:merge,main:merge,tree}));
  assert.throws(()=>checkMerged(receipt,{state:"MERGED",mergeCommit:merge,main:base,tree}));
  assert.throws(()=>checkMerged(receipt,{state:"MERGED",mergeCommit:merge,main:merge,tree:base}));
});
