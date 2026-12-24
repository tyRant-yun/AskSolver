import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PreflightTrace, preflightReply, remainingPreflightSeconds } from "../../runtime/engines/resident-preflight-diagnostics.ts";

const launch=promisify(execFile);
const worker="riverline-cuda-worker/1";
test("actual child probe boundary: success, OOM, rejection, malformed, exit, watchdog; bounded safe diagnostics",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"solver-preflight-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const context={operation:"estimate" as const, inputSha256:"a".repeat(64),buildSha256:"b".repeat(64),
    sourceCommit:"c".repeat(40), full:true,timeoutSeconds:30,capBytes:6000*2**20,rounds:64};
  const log=()=>JSON.parse(readFileSync(join(dir,"last-gpu-preflight.json"),"utf8"));
  async function probe(script:string, outcome:string, success:boolean, timeout=2000) {
    const trace=new PreflightTrace(dir,context);trace.begin("preflight",true);
    const child=launch(process.execPath,["-e",script],{encoding:"utf8",timeout,maxBuffer:512*1024});
    if(success) {await preflightReply(child,trace);trace.finish(outcome==="CUDA_PREFLIGHT_OK");}
    else {await assert.rejects(async()=>{try{await preflightReply(child,trace);}catch(e){trace.fail(e);throw e;}},new Error(outcome));}
    const x=log();assert.equal(x.probes.at(-1).classification,outcome);
    assert.equal(x.probes.length,1);assert.equal(x.capBytes,6000*2**20);
    assert.deepEqual(readdirSync(dir),["last-gpu-preflight.json"]);
    return x;
  }
  const output=(fields:object)=>"console.log("+JSON.stringify(JSON.stringify({protocol:worker,...fields}))+");";
  let x=await probe(output({ok:true,publicNodes:123,estimatedGpuBufferBytes:2,device:{cudaFreeBytes:11,uuid:"private"}}),
    "CUDA_PREFLIGHT_OK",true);
  assert.equal(x.probes[0].measured.publicNodes,123);assert.equal(x.probes[0].device.cudaFreeBytes,11);
  x=await probe(output({ok:false,code:"gpu-out-of-memory",publicNodes:42,availableBytes:10})+"process.exitCode=1;","CUDA_OVER_BUDGET",true);
  assert.equal(x.state,"resource-rejected");
  await probe(output({ok:false,code:"timeout",message:"preflight deadline exceeded"})+"process.exitCode=1;","CUDA_PREFLIGHT_TIMEOUT",false);
  await probe(output({ok:false,code:"rejected",message:"insufficient host commit for direct Full"})+"process.exitCode=1;","CUDA_FULL_MEMORY",false);
  x=await probe(output({ok:false,code:"rejected",message:"private /user/token ABC range AA:99"})+
    "console.error('File \"/a/private/worker.py\", line 38');console.error('RuntimeError: private-secret');process.exitCode=1;",
    "CUDA_PREFLIGHT_WORKER_REJECTED",false);
  assert.deepEqual(x.probes[0].stderrTail,["worker.py:38","RuntimeError"]);
  assert(!JSON.stringify(x).includes("private"));
  x=await probe(output({ok:false,code:"rejected",message:"cuInit returned 100"})+"process.exitCode=1;","CUDA_PREFLIGHT_DEVICE_ERROR",false);
  assert.equal(x.probes[0].workerReason,"cuInit returned 100");
  await probe("console.log('{malformed');","CUDA_PREFLIGHT_BAD_REPLY",false);
  await probe("process.exit(2);","CUDA_PREFLIGHT_EXIT",false);
  await probe("setInterval(()=>{},1000);","CUDA_PREFLIGHT_WATCHDOG",false,300);
  const trace=new PreflightTrace(dir,context);trace.begin("preflight",true);
  const abort=new AbortController();
  const child=launch(process.execPath,["-e","setInterval(()=>{},1000);"],{
    encoding:"utf8",timeout:2000,signal:abort.signal,
  });
  const canceled=preflightReply(child,trace);
  abort.abort();
  await assert.rejects(canceled,/CUDA_CANCELLED/);
  assert.equal(log().probes[0].classification,"CUDA_CANCELLED");
});


test("multi-probe host-commit fallback cannot reset the preflight budget",()=>{
  assert.equal(remainingPreflightSeconds(30000,0),30);
  assert.equal(remainingPreflightSeconds(30000,27000),3);
  assert.equal(remainingPreflightSeconds(30000,29999),1);
  assert.throws(()=>remainingPreflightSeconds(30000,30000),/CUDA_PREFLIGHT_TIMEOUT/);
});
