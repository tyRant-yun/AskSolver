import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startRuntime } from "../runtime/server.ts";
import { bindParallelCpu } from "../runtime/engines/native-distribution.ts";

const [installRoot, workspaceOut] = process.argv.slice(2).map(resolveArgument);
function resolveArgument(p) { return resolve(p); }
assert.ok(installRoot && workspaceOut && !existsSync(workspaceOut));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const parallel = existsSync(join(installRoot, "solver-manifest.json"));
const distribution = readFileSync(join(installRoot, parallel ? "solver-manifest.json" : "independent-solver-manifest.json"));
const pin = { sourceCommit: JSON.parse(distribution)[parallel ? "solverCommit" : "sourceCommit"], manifestSha256: sha(distribution) };
if (parallel) bindParallelCpu(installRoot, pin);
const work = mkdtempSync(join(tmpdir(), "riverline-synthetic-starter-"));
try {
const workspaceId = "independent-original-hu-cpu-desktop";
const rawWorkspace = join(work,"raw");
const options = {port:0, workspaceId, directory:rawWorkspace, ...(parallel ? {parallelProduct:true} : {independentProduct:{installRoot,pin}})};
const server = startRuntime(options);
let evidence;
try {
  await once(server.server,"listening");
  const base = "http://127.0.0.1:"+server.server.address().port;
  async function call(tool,input={}) {
    const session=await (await fetch(base+"/api/analysis/session")).json();
    const reply=await fetch(base+"/api/analysis/call",{method:"POST",
      headers:{"content-type":"application/json","x-riverline-session":session.token},
      body:JSON.stringify({tool,input:{workspaceId,requestId:randomUUID(),expectedRevision:session.revision,...input}})});
    const r=await reply.json();
    assert.equal(r.ok,true,JSON.stringify(r));
    return r.data;
  }
  const seat=(bet="",raise="")=>({bet,raise});
  const streetMenus={flop:[seat("50%"),seat("",parallel?"50%":"@1:50%")],turn:[seat("25%"),seat()],river:[seat("25%"),seat()]};
  const board=["2c","3d","7h"];
  const name="入门解库 · 翻牌到河牌";
  const c=await call("real_case_create",{name,board,pot:200,stack:300,betPercent:"50",
    turn:{kind:"hu-general-postflop/8",streetMenus},ranges:[{AcAd:10000,QcQd:5000,"9c9d":4000,"8h8s":9000},{KcKd:10000,AcKs:2500,JcJd:5000,"6h6s":6000}]});
  const spec=await call("real_spec_create",{caseId:c.ref.id,targetNashConvPotFraction:0.002,maxSeconds:90});
  const job=await call("real_analysis_start",{specId:spec.ref.id});
  let done;
  for(let j=0;j<900;j++){
    done=await call("real_analysis_get",{jobId:job.ref.id});
    if(["completed","failed","cancelled","interrupted"].includes(done.status))break;
    await new Promise(r=>setTimeout(r,80));
  }
  assert.equal(done?.status,"completed",done?.error);
  const view={solution:done.result,path:[],turnPath:[],labels:[],player:0,hand:"AA",hero:"AdAc",metric:"strategy",showAll:false,offset:0};
  const study=await call("real_study_save",{name,input:{caseRef:c.ref,jobId:done.ref.id,view,draft:{
    name,board:board.join(" "),pot:"2",stack:"3",model:"general",streetMenus:JSON.stringify(streetMenus),
    oop:"AcAd:100,QcQd:50,9c9d:40,8h8s:90",ip:"KcKd:100,AcKs:25,JcJd:50,6h6s:60",
  }}});
  const river=await call("real_turn_solution_query",{solutionId:done.result.id,player:0,
    path:[{kind:"action",index:0},{kind:"action",index:0},{kind:"deal",card:"4s"},{kind:"action",index:0},{kind:"action",index:0},{kind:"deal",card:"5s"}]});
  assert.deepEqual(river.node.board,["2c","3d","7h","4s","5s"]);
  evidence={schema:"riverline-local-hu-reference-v1",studyId:study.id,jobId:done.ref.id,solution:done.result};
  console.log(JSON.stringify({kind:"original synthetic practice fixture",rounds:done.iterations,halfNashConvBb:done.exploitabilityBb,study:study.id}));
} finally { await server.close(); }
mkdirSync(join(workspaceOut,"blobs"),{recursive:true});
writeFileSync(join(workspaceOut,"reference-hu-v1.json"),JSON.stringify(evidence),{flag:"wx"});
copyFileSync(join(rawWorkspace,"journal.jsonl"),join(workspaceOut,"journal.jsonl"));
for(const name of readdirSync(join(rawWorkspace,"blobs"))) {
  assert.match(name,/^[a-f0-9]{64}$/);
  copyFileSync(join(rawWorkspace,"blobs",name),join(workspaceOut,"blobs",name));
}
const paths=["journal.jsonl","reference-hu-v1.json",...readdirSync(join(workspaceOut,"blobs")).map(name=>"blobs/"+name)];
const files=paths.map(path=>{
  const data=readFileSync(join(workspaceOut,path));
  return {path,bytes:data.length,sha256:sha(data)};
});
assert.ok(files.reduce((a,b)=>a+b.bytes,0)<64*1024*1024);
writeFileSync(join(workspaceOut,"starter-files.json"),JSON.stringify({schema:"riverline-starter-reference/1",files}),{flag:"wx"});
console.log("Generated "+files.length+" reviewed files");
} finally {
  rmSync(work,{recursive:true,force:true,maxRetries:3});
}
