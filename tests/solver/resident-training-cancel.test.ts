import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { desktopComputeJobs } from "../../runtime/desktop-compute-jobs.ts";
import { setTimeout as delay } from "node:timers/promises";
import { freezeResidentFlop, residentApi } from "../../runtime/engines/resident-flop.ts";
import { mainlineModules, mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";

const MiB=1024**2, hash=(s:string|Buffer)=>createHash("sha256").update(s).digest("hex");
const menu={bet:"33%",raise:"@1:60%"};
const request={profile:"resident-flop-cfr-plus/1",minBetCbb:100,vramCapBytes:1024*MiB,
  input:{caseId:"cancel-fixture",schemaVersion:8,pot:2000,stack:9000,board:["8h","7d","2c"],
  ranges:[{KdAc:1},{"3d4d":1}],streetMenus:{flop:[menu,menu],turn:[menu,menu],river:[menu,menu]},
  locks:[],limits:{maxMemoryBytes:2048*MiB,maxSeconds:65,maxIterations:4,targetExploitability:0}}};
const pythonWorker=`
import json, time, sys, hashlib
from pathlib import Path
from types import SimpleNamespace
base=Path(__file__).parent
def run_checkpoints(solver,schedule,target):
    if (base/"mode").read_text()=="cancel":
        until=time.monotonic()+3
        while time.monotonic()<until:
            if marker.exists(): raise InterruptedError()
            time.sleep(.01)
        raise RuntimeError("no marker")
    return ([{"rounds":4}],"iteration-limit")
def execute(args,cleanup):
    global marker
    marker=args.cancel
    try:
        run_checkpoints(SimpleNamespace(rounds=1),None,None)
    except InterruptedError:
        return {"ok":False,"code":"cancelled","phase":"training"}
    out=Path(sys.argv[3])
    out.write_bytes(b"fixture candidate")
    until=time.monotonic()+3
    while not (base/"release-save").exists() and time.monotonic()<until: time.sleep(.01)
    if marker.exists():
        out.unlink()
        return {"ok":False,"code":"cancelled","phase":"save"}
    return {"ok":False,"code":"rejected","phase":"save"} # injected IO/receipt error, not a false user cancellation
def main():
    cmd=sys.argv[1]
    timeout=sys.argv[sys.argv.index("--timeout")+1]
    (base/(cmd+"-timeout")).write_text(timeout)
    if cmd=="preflight":
        raw=Path(sys.argv[2]).read_bytes()
        reply=dict(ok=True,admission="estimated",availableBytes=1024**3, limitBytes=1024**3,
           estimatedGpuBufferBytes=32,runtimeMarginBytes=384*1024**2,reserveBytes=512*1024**2, publicNodes=17,fp32TableBytes=32,
           device=dict(uuid="fixture",cudaFreeBytes=2*1024**3,nvmlFreeBytes=2*1024**3),inputSha256=hashlib.sha256(raw).hexdigest())
    else:
        reply=execute(SimpleNamespace(cmd=cmd,cancel=Path(sys.argv[sys.argv.index("--cancel")+1])),None)
    reply["protocol"]="riverline-cuda-worker/1"
    print(json.dumps(reply),flush=True)
    return 0 if reply["ok"] else 1
`;

test("real worker launcher + resident API: scoped marker/receipts, protected publication and replay deadlines",{
  skip:process.platform!=="win32",timeout:25000
}, async t=>{
  const root=mkdtempSync(join(tmpdir(),"asks-gpu-stop-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,"cuda","worker"), dll=join(root,"target","resident","resident.dll");
  mkdirSync(join(dir,"kernels"),{recursive:true}); mkdirSync(join(root,"target","resident"),{recursive:true});
  writeFileSync(dll,"fixture");
  const files=mainlineModules.map(name=>join(dir,name+".py"));
  for(const file of files)writeFileSync(file,basename(file)==="worker.py"?pythonWorker:"");
  const build=createHash("sha256");
  for(const f of [...files,dll].sort())build.update(basename(f)+"\0").update(Buffer.from(hash(readFileSync(f)),"hex"));
  const python=execFileSync("python",["-c","import sys; print(sys.executable)"],{encoding:"utf8"}).trim();
  const buildSha256=build.digest("hex");
  const jobs=desktopComputeJobs(root);
  const api=residentApi({worker:join(dir,"worker.py"),python,buildSha256,sourceCommit:mainlineWorkerSource},root,undefined,undefined,jobs);
  t.after(()=>api.close());
  const original=randomUUID(), sourceDir=join(root,"resident-flop-v1",original), canonical=freezeResidentFlop(request).wire;
  const wire=JSON.stringify(JSON.parse(canonical),null,2);
  mkdirSync(sourceDir,{recursive:true});
  const summary={buildSha256,inputSha256:hash(wire),limitBytes:1024*MiB,
      estimatedGpuBufferBytes:32,runtimeMarginBytes:384*MiB,reserveBytes:512*MiB,publicNodes:17,fp32TableBytes:32,
      device:{uuid:"fixture",cudaFreeBytes:2*1024**3,nvmlFreeBytes:2*1024**3},algorithm:"alternating-cfr-plus-linear-f32/1",
      contextVerified:true,quality:"not-evaluated",stopReason:"iteration-limit",policyValidated:true,archiveVerified:false,
      gpu:{nodes:17,rounds:4,owned:32,state_bytes:32,bb_ev:0,sb_ev:0,half_pct:1},
      memory:{resident_samples:3,local_peak:32,local_floor:32,nonlocal_peak:0,nonlocal_base:0}};
  const data=Buffer.from(JSON.stringify({format:"riverline-resident-policy/1",outcome:"complete",input:wire,banks:[],summary}));
  const manifest=hash(data), length=Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(data.length));
  const policy=Buffer.concat([Buffer.from("fixture"),data,Buffer.from(manifest,"hex"),length,Buffer.from("RLFP32V1")]);
  const sourceFiles:Record<string,Buffer>={"frozen.json":Buffer.from(wire),"policy.rlp":policy,
    "receipt.json":Buffer.from(JSON.stringify({...summary,manifestSha256:manifest}))};
  for(const [name,data] of Object.entries(sourceFiles))writeFileSync(join(sourceDir,name),data);
  const stop=(jobId:string)=>api({op:"cancel-training",jobId});
  const replay={id:original,manifest,vramCapBytes:request.vramCapBytes,rounds:4,profile:request.profile,preflightSeconds:37};
  const changed=JSON.stringify({...JSON.parse(wire),pot:3000});
  writeFileSync(join(sourceDir,"frozen.json"),changed);
  await assert.rejects(api({op:"plan",request:replay}),/CUDA_REOPEN_FAILED/);
  writeFileSync(join(sourceDir,"receipt.json"),JSON.stringify({...summary,inputSha256:hash(changed),manifestSha256:manifest}));
  await assert.rejects(api({op:"plan",request:replay}),/CUDA_REOPEN_FAILED/);
  writeFileSync(join(sourceDir,"frozen.json"),sourceFiles["frozen.json"]);
  writeFileSync(join(sourceDir,"receipt.json"),sourceFiles["receipt.json"]);
  await assert.rejects(api({op:"plan",request:{...replay,manifest:"c".repeat(64)}}),/CUDA_REOPEN_FAILED/);
  const corrupt=Buffer.from(policy); corrupt[corrupt.length-49]^=1;
  writeFileSync(join(sourceDir,"policy.rlp"),corrupt);
  await assert.rejects(api({op:"plan",request:replay}),/CUDA_REOPEN_FAILED/);
  writeFileSync(join(sourceDir,"policy.rlp"),policy);
  assert.notEqual(hash(wire),hash(canonical));
  for(const mode of ["cancel","late"]){
    writeFileSync(join(dir,"mode"),mode);
    let id="",operations:Promise<unknown>[]=[];
    let seen=false;
    const observed:unknown[]=[];
    await assert.rejects(api({op:"solve",request:{...replay,...(mode==="cancel"?{maxSeconds:59}:{})}},p=>{
      if(!p.jobId)return;
      id=p.jobId;
      if(mode==="cancel" && p.stage==="prepare" && !seen) {
        seen=true;
        operations=[stop(original),stop(id),stop(id)].map(x=>x.then(y=>observed.push(y)));
      }
      if(mode==="late" && p.stage==="save" && !seen){
        seen=true;
        operations=[stop(id).then(y=>observed.push(y))];
        // Simulate a previous accepted request delivered just after the final
        // checkpoint (stderr/UI has not necessarily observed the new phase).
        writeFileSync(join(root,"resident-flop-v1",id,"cancel"),"");
        writeFileSync(join(dir,"release-save"),"");
      }
    }),new RegExp(mode==="cancel"?"CUDA_CANCELLED":"CUDA_WORKER_FAILED"));
    await Promise.all(operations);
    assert(seen);
    assert.notEqual(id,original);
    assert.deepEqual(observed,mode==="cancel"?[{status:"inactive"},{status:"requested"},{status:"requested"}]:[{status:"protected"}]);
    assert.deepEqual(await stop(id),{status:"inactive"});
    assert.equal(jobs.get(id)?.status,mode==="cancel"?"cancelled":"failed");
    assert.equal(jobs.get(id)?.cancelRequested,mode==="cancel");
    assert.equal(existsSync(join(root,"resident-flop-v1",id,"policy.rlp")), mode==="late");
    assert.equal(existsSync(join(root,"resident-flop-v1",id,"receipt.json")), false);
    assert.equal(readFileSync(join(dir,"preflight-timeout"),"utf8"),"37");
    assert.equal(readFileSync(join(dir,"solve-timeout"),"utf8"), mode==="cancel"?"59":"180");
    for(const [name,data] of Object.entries(sourceFiles))assert.deepEqual(readFileSync(join(sourceDir,name)),data);
  }
  // No caller progress consumer remains. The local job ledger still observes
  // the real child launcher, and exact-ID cancellation is still routed.
  writeFileSync(join(dir,"mode"),"cancel");
  const detached=api({op:"solve",request:{...replay,maxSeconds:59}});
  const completion=assert.rejects(detached,/CUDA_CANCELLED/);
  let pending=jobs.list().find(j=>j.status==="running");
  for(let i=0;i<120&&(!pending||pending.phase!=="train"||!pending.canCancel);i++){
    await delay(10);pending=jobs.list().find(j=>j.status==="running");
  }
  assert(pending?.canCancel);
  assert.equal(pending.phase,"train");
  assert.equal(pending.source?.id,original);
  assert.deepEqual(await stop(pending.id),{status:"requested"});
  await completion;
  assert.equal(jobs.get(pending.id)?.status,"cancelled");
  assert.equal(jobs.get(pending.id)?.cancelRequested,true);

});
